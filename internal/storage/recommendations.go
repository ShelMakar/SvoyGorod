package storage

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type RecommendationPlace struct {
	Place PlaceDetail
	Known bool
	Tags  []string
}

func RecommendationPlaces(ctx context.Context, pool *pgxpool.Pool, userID int64, source string) ([]RecommendationPlace, error) {
	rows, err := pool.Query(ctx, "SELECT "+placeColumns+`,
		collection.known,
		ARRAY(SELECT t.name FROM place_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.place_id = p.id ORDER BY t.name)
		`+placeJoins+`
		CROSS JOIN LATERAL (SELECT p.owner_id IS NOT NULL OR coalesce(up.bookmark OR up.favorite, false)
			OR own_visit.id IS NOT NULL AS known) collection
		WHERE (p.owner_id IS NULL OR p.owner_id = $1)
		  AND ($2 = 'all' OR ($2 = 'mine' AND collection.known) OR ($2 = 'new' AND NOT collection.known))
	`, userID, source)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []RecommendationPlace
	for rows.Next() {
		var item RecommendationPlace
		place, err := scanPlace(rows, &item.Known, &item.Tags)
		if err != nil {
			return nil, err
		}
		item.Place = place
		items = append(items, item)
	}
	return items, rows.Err()
}

func RecommendationInterests(ctx context.Context, pool *pgxpool.Pool, userID int64) ([]string, error) {
	rows, err := pool.Query(ctx, `
		SELECT name FROM (
			SELECT name FROM tags
			UNION
			SELECT btrim(category) FROM places
			WHERE (owner_id IS NULL OR owner_id = $1) AND nullif(btrim(category), '') IS NOT NULL
		) options ORDER BY name
	`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func RecommendationPreferences(ctx context.Context, pool *pgxpool.Pool, userID int64) ([]byte, error) {
	var data []byte
	err := pool.QueryRow(ctx, "SELECT parameters FROM recommendation_preferences WHERE user_id = $1", userID).Scan(&data)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return data, err
}

func SaveRecommendationPreferences(ctx context.Context, pool *pgxpool.Pool, userID int64, data []byte) error {
	_, err := pool.Exec(ctx, `
		INSERT INTO recommendation_preferences (user_id, parameters) VALUES ($1, $2)
		ON CONFLICT (user_id) DO UPDATE SET parameters = EXCLUDED.parameters
	`, userID, data)
	return err
}
