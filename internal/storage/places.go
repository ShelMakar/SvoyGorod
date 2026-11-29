package storage

import (
	"bytes"
	"context"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrRequestConflict = errors.New("creation key already used for another request")

type PlaceDetail struct {
	Place
	DemoPriceRUB  *int32         `json:"demoPriceRub,omitempty"`
	Description   string         `json:"description"`
	URL           string         `json:"url"`
	Latitude      *float64       `json:"latitude"`
	Longitude     *float64       `json:"longitude"`
	MinMinutes    *int32         `json:"minMinutes"`
	Recommended   *int32         `json:"recommendedMinutes"`
	Owned         bool           `json:"owned"`
	Bookmarked    bool           `json:"bookmarked"`
	Favorite      bool           `json:"favorite"`
	Note          string         `json:"note"`
	Visit         *Visit         `json:"visit"`
	PublicRating  *float64       `json:"publicRating"`
	RatingCount   int64          `json:"ratingCount"`
	Photo         *PlacePhoto    `json:"photo"`
	QualityRating *QualityRating `json:"qualityRating"`
}

func (p PlaceDetail) FilterPrice() *int32 {
	if p.PriceRUB != nil {
		return p.PriceRUB
	}
	return p.DemoPriceRUB
}

type Visit struct {
	ID        int64     `json:"id"`
	Rating    *int16    `json:"rating"`
	Note      string    `json:"note"`
	VisitedAt time.Time `json:"visitedAt"`
}

const placeColumns = `
	p.id, p.name, coalesce(p.category, ''), coalesce(p.address, ''), p.price_rub,
	coalesce(p.source_url, ''), coalesce(to_char(p.verified_on, 'YYYY-MM-DD'), ''),
	coalesce(p.description, ''), coalesce(p.url, ''), p.latitude, p.longitude,
	p.min_minutes, p.recommended_minutes, p.owner_id IS NOT NULL,
	coalesce(up.bookmark, false), coalesce(up.favorite, false), coalesce(up.note, ''),
	own_visit.id, own_visit.rating, coalesce(own_visit.note, ''), own_visit.visited_at,
	ratings.average, coalesce(ratings.count, 0), p.photo, p.quality_rating, p.seed_key`

const placeJoins = `
	FROM places p
	LEFT JOIN user_places up ON up.place_id = p.id AND up.user_id = $1
	LEFT JOIN visits own_visit ON own_visit.user_id = up.user_id AND own_visit.place_id = up.place_id
	LEFT JOIN LATERAL (
		SELECT avg(v.rating)::double precision AS average, count(*) AS count
		FROM visits v WHERE p.owner_id IS NULL AND v.place_id = p.id AND v.rating IS NOT NULL
	) ratings ON true`

func scanPlace(row pgx.Row, extra ...any) (PlaceDetail, error) {
	var p PlaceDetail
	var visit Visit
	var visitID *int64
	var visitedAt *time.Time
	var seedKey *string
	fields := []any{&p.ID, &p.Name, &p.Category, &p.Address, &p.PriceRUB, &p.SourceURL, &p.VerifiedOn,
		&p.Description, &p.URL, &p.Latitude, &p.Longitude, &p.MinMinutes, &p.Recommended, &p.Owned,
		&p.Bookmarked, &p.Favorite, &p.Note, &visitID, &visit.Rating, &visit.Note, &visitedAt,
		&p.PublicRating, &p.RatingCount, &p.Photo, &p.QualityRating, &seedKey}
	err := row.Scan(append(fields, extra...)...)
	if err == nil && !p.Owned && p.PriceRUB == nil && seedKey != nil {
		if price, ok := catalogDemoPrices[*seedKey]; ok {
			p.DemoPriceRUB = &price
		}
	}
	if err == nil && visitID != nil {
		visit.ID, visit.VisitedAt = *visitID, *visitedAt
		p.Visit = &visit
	}
	return p, err
}

func SearchPlaces(ctx context.Context, pool *pgxpool.Pool, userID int64, search, category string, maxPrice *int32) ([]PlaceDetail, error) {
	rows, err := pool.Query(ctx, "SELECT "+placeColumns+placeJoins+`
		WHERE p.owner_id IS NULL
		  AND strpos(lower(p.name), lower($2)) > 0
		  AND ($3 = '' OR p.category = $3)
		  AND ($4::integer IS NULL OR p.price_rub IS NULL OR p.price_rub <= $4)
		ORDER BY p.name COLLATE "C", p.id`, userID, search, category, maxPrice)
	items, err := collectPlaces(rows, err)
	if err != nil || maxPrice == nil {
		return items, err
	}
	return slices.DeleteFunc(items, func(place PlaceDetail) bool {
		price := place.FilterPrice()
		return price == nil || *price > *maxPrice
	}), nil
}

func FindPlace(ctx context.Context, pool *pgxpool.Pool, userID, placeID int64, ownedOnly bool) (PlaceDetail, error) {
	return scanPlace(pool.QueryRow(ctx, "SELECT "+placeColumns+placeJoins+`
		WHERE p.id = $2 AND (p.owner_id = $1 OR (p.owner_id IS NULL AND NOT $3::boolean))`,
		userID, placeID, ownedOnly))
}

func ListCollection(ctx context.Context, pool *pgxpool.Pool, userID int64) ([]PlaceDetail, error) {
	rows, err := pool.Query(ctx, "SELECT "+placeColumns+placeJoins+`
		WHERE (up.bookmark OR up.favorite OR own_visit.id IS NOT NULL)
		  AND (p.owner_id IS NULL OR p.owner_id = $1)
		ORDER BY up.updated_at DESC, p.id`, userID)
	return collectPlaces(rows, err)
}

func collectPlaces(rows pgx.Rows, err error) ([]PlaceDetail, error) {
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]PlaceDetail, 0)
	for rows.Next() {
		p, err := scanPlace(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, p)
	}
	return items, rows.Err()
}

func PlaceCategories(ctx context.Context, pool *pgxpool.Pool, userID int64) ([]string, error) {
	rows, err := pool.Query(ctx, `
		SELECT DISTINCT btrim(category) AS name FROM places
		WHERE (owner_id IS NULL OR owner_id = $1) AND nullif(btrim(category), '') IS NOT NULL
		ORDER BY name`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func CreateLinkedPlace(ctx context.Context, pool *pgxpool.Pool, userID int64, url, name, category, note, key string, payloadHash []byte) (int64, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	if key != "" {
		_, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::bigint::text || ':' || $2, 0))`, userID, key)
		if err != nil {
			return 0, err
		}
		var existingID int64
		var existingHash []byte
		err = tx.QueryRow(ctx, `
			SELECT place_id, payload_hash FROM place_creation_requests
			WHERE user_id = $1 AND request_key = $2`, userID, key).Scan(&existingID, &existingHash)
		if err == nil {
			if !bytes.Equal(existingHash, payloadHash) {
				return 0, ErrRequestConflict
			}
			return existingID, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return 0, err
		}
	}

	var id int64
	err = tx.QueryRow(ctx, `
		INSERT INTO places (owner_id, name, url, category)
		VALUES ($1, $3, $2, nullif($4, ''))
		RETURNING id`, userID, url, name, category).Scan(&id)
	if err != nil {
		return 0, err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO user_places (user_id, place_id, bookmark, note) VALUES ($1, $2, true, NULLIF($3, ''))`, userID, id, note)
	if err != nil {
		return 0, err
	}
	if key != "" {
		_, err = tx.Exec(ctx, `
			INSERT INTO place_creation_requests (user_id, request_key, payload_hash, place_id)
			VALUES ($1, $2, $3, $4)`, userID, key, payloadHash, id)
		if err != nil {
			return 0, err
		}
	}
	return id, tx.Commit(ctx)
}

func UpdateOwnedPlace(ctx context.Context, pool *pgxpool.Pool, userID, placeID int64, fields []byte) error {
	updated, err := pool.Exec(ctx, `
		UPDATE places SET
			name = coalesce($3::jsonb->>'name', name),
			description = CASE WHEN $3::jsonb ? 'description' THEN NULLIF($3::jsonb->>'description', '') ELSE description END,
			category = CASE WHEN $3::jsonb ? 'category' THEN NULLIF($3::jsonb->>'category', '') ELSE category END,
			url = CASE WHEN $3::jsonb ? 'url' THEN NULLIF($3::jsonb->>'url', '') ELSE url END,
			address = CASE WHEN $3::jsonb ? 'address' THEN NULLIF($3::jsonb->>'address', '') ELSE address END,
			price_rub = CASE WHEN $3::jsonb ? 'priceRub' THEN ($3::jsonb->>'priceRub')::integer ELSE price_rub END,
			min_minutes = CASE WHEN $3::jsonb ? 'minMinutes' THEN ($3::jsonb->>'minMinutes')::integer ELSE min_minutes END,
			recommended_minutes = CASE WHEN $3::jsonb ? 'recommendedMinutes' THEN ($3::jsonb->>'recommendedMinutes')::integer ELSE recommended_minutes END,
			latitude = CASE WHEN $3::jsonb ? 'latitude' THEN ($3::jsonb->>'latitude')::double precision ELSE latitude END,
			longitude = CASE WHEN $3::jsonb ? 'longitude' THEN ($3::jsonb->>'longitude')::double precision ELSE longitude END
		WHERE id = $2 AND owner_id = $1`, userID, placeID, fields)
	if err == nil && updated.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}

func SetBookmark(ctx context.Context, pool *pgxpool.Pool, userID, placeID int64, bookmark bool) error {
	updated, err := pool.Exec(ctx, `
		INSERT INTO user_places (user_id, place_id, bookmark)
		SELECT $1, id, $3 FROM places WHERE id = $2 AND (owner_id IS NULL OR owner_id = $1)
		ON CONFLICT (user_id, place_id) DO UPDATE SET bookmark = EXCLUDED.bookmark, updated_at = now()`,
		userID, placeID, bookmark)
	if err == nil && updated.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}

func SetFavorite(ctx context.Context, pool *pgxpool.Pool, userID, placeID int64, favorite bool) error {
	updated, err := pool.Exec(ctx, `
		INSERT INTO user_places (user_id, place_id, favorite)
		SELECT $1, id, $3 FROM places WHERE id = $2 AND (owner_id IS NULL OR owner_id = $1)
		ON CONFLICT (user_id, place_id) DO UPDATE SET favorite = EXCLUDED.favorite, updated_at = now()`,
		userID, placeID, favorite)
	if err == nil && updated.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}

func SetNote(ctx context.Context, pool *pgxpool.Pool, userID, placeID int64, note string) error {
	updated, err := pool.Exec(ctx, `
		INSERT INTO user_places (user_id, place_id, note)
		SELECT $1, id, NULLIF($3, '') FROM places WHERE id = $2 AND (owner_id IS NULL OR owner_id = $1)
		ON CONFLICT (user_id, place_id) DO UPDATE SET note = EXCLUDED.note`, userID, placeID, note)
	if err == nil && updated.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}
