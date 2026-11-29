package storage

import (
	"bytes"
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrVisitDeleted = errors.New("visit from this request was deleted")

type VisitInput struct {
	Rating *int16 `json:"rating"`
	Note   string `json:"note"`
}

// Bookmark, favorite and place note upserts lock this same row when updating it.
// Visit operations lock it before reading or changing anything in visits.
func lockUserPlace(ctx context.Context, tx pgx.Tx, userID, placeID int64) (bool, error) {
	var bookmark bool
	err := tx.QueryRow(ctx, `
		SELECT up.bookmark FROM user_places up JOIN places p ON p.id = up.place_id
		WHERE up.user_id = $1 AND up.place_id = $2 AND (p.owner_id IS NULL OR p.owner_id = $1)
		FOR UPDATE OF up`, userID, placeID).Scan(&bookmark)
	return bookmark, err
}

func CreateVisit(ctx context.Context, pool *pgxpool.Pool, userID, placeID int64, input VisitInput, favorite *bool, key string, hash []byte) (bool, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)

	// A key belongs to the account, even if concurrent requests name different places.
	_, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('visit:' || $1::bigint::text || ':' || $2, 0))`, userID, key)
	if err != nil {
		return false, err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO user_places (user_id, place_id)
		SELECT $1, id FROM places WHERE id = $2 AND (owner_id IS NULL OR owner_id = $1)
		ON CONFLICT (user_id, place_id) DO NOTHING`, userID, placeID)
	if err != nil {
		return false, err
	}
	bookmark, err := lockUserPlace(ctx, tx, userID, placeID)
	if err != nil {
		return false, err
	}

	var requestedPlace, requestedVisit int64
	var previousHash []byte
	err = tx.QueryRow(ctx, `
		SELECT place_id, visit_id, payload_hash FROM visit_creation_requests
		WHERE user_id = $1 AND request_key = $2`, userID, key).Scan(&requestedPlace, &requestedVisit, &previousHash)
	replay := err == nil
	if replay && (requestedPlace != placeID || !bytes.Equal(previousHash, hash)) {
		return false, ErrRequestConflict
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}

	var visitID int64
	err = tx.QueryRow(ctx, `SELECT id FROM visits WHERE user_id = $1 AND place_id = $2`, userID, placeID).Scan(&visitID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}
	if replay {
		if visitID != requestedVisit {
			return false, ErrVisitDeleted
		}
		return false, nil
	}

	created := errors.Is(err, pgx.ErrNoRows)
	if created {
		err = tx.QueryRow(ctx, `
			INSERT INTO visits (user_id, place_id, rating, note, cleared_bookmark)
			VALUES ($1, $2, $3, NULLIF($4, ''), $5) RETURNING id`,
			userID, placeID, input.Rating, input.Note, bookmark).Scan(&visitID)
		if err != nil {
			return false, err
		}
		_, err = tx.Exec(ctx, `
			UPDATE user_places SET bookmark = false, favorite = coalesce($3, favorite), updated_at = now()
			WHERE user_id = $1 AND place_id = $2`, userID, placeID, favorite)
		if err != nil {
			return false, err
		}
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO visit_creation_requests (user_id, place_id, request_key, payload_hash, visit_id)
		VALUES ($1, $2, $3, $4, $5)`, userID, placeID, key, hash, visitID)
	if err != nil {
		return false, err
	}
	return created, tx.Commit(ctx)
}

func UpdateVisit(ctx context.Context, pool *pgxpool.Pool, userID, placeID, visitID int64, input VisitInput) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := lockUserPlace(ctx, tx, userID, placeID); err != nil {
			return err
		}
		updated, err := tx.Exec(ctx, `
			UPDATE visits SET rating = $4, note = NULLIF($5, '')
			WHERE user_id = $1 AND place_id = $2 AND id = $3`,
			userID, placeID, visitID, input.Rating, input.Note)
		if err == nil && updated.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return err
	})
}

func DeleteVisit(ctx context.Context, pool *pgxpool.Pool, userID, placeID, visitID int64) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := lockUserPlace(ctx, tx, userID, placeID); err != nil {
			return err
		}
		var clearedBookmark bool
		err := tx.QueryRow(ctx, `
			DELETE FROM visits WHERE user_id = $1 AND place_id = $2 AND id = $3
			RETURNING cleared_bookmark`, userID, placeID, visitID).Scan(&clearedBookmark)
		if errors.Is(err, pgx.ErrNoRows) {
			var deletedID int64
			return tx.QueryRow(ctx, `
				SELECT visit_id FROM deleted_visits WHERE user_id = $1 AND place_id = $2 AND visit_id = $3`,
				userID, placeID, visitID).Scan(&deletedID)
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO deleted_visits (user_id, place_id, visit_id) VALUES ($1, $2, $3)`,
			userID, placeID, visitID)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			UPDATE user_places SET bookmark = bookmark OR $3, updated_at = now()
			WHERE user_id = $1 AND place_id = $2`, userID, placeID, clearedBookmark)
		return err
	})
}
