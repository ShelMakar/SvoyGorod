package storage

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	"github.com/ShelMakar/SvoyGorod/internal/storage/db"
	"github.com/ShelMakar/SvoyGorod/internal/storage/dbsql"
)

type Place struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	Category   string `json:"category"`
	Address    string `json:"address"`
	PriceRUB   *int32 `json:"priceRub"`
	SourceURL  string `json:"sourceUrl"`
	VerifiedOn string `json:"verifiedOn"`
}

type PlacePhoto struct {
	URL        string `json:"url"`
	SourceURL  string `json:"sourceUrl"`
	Author     string `json:"author"`
	License    string `json:"license"`
	LicenseURL string `json:"licenseUrl"`
}

type QualityRating struct {
	Score     float64 `json:"score"`
	Year      int     `json:"year"`
	SourceURL string  `json:"sourceUrl"`
}

type catalogSeedPlace struct {
	Key           string
	Name          string
	Category      string
	Address       string
	SourceURL     string
	VerifiedOn    string
	Latitude      *float64
	Longitude     *float64
	Photo         json.RawMessage
	QualityRating json.RawMessage
}

func Initialize(ctx context.Context, pool *pgxpool.Pool) error {
	migrations, err := fs.Sub(db.Files, "migrations")
	if err != nil {
		return fmt.Errorf("open migrations: %w", err)
	}

	conn := stdlib.OpenDBFromPool(pool)
	defer conn.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, conn, migrations)
	if err != nil {
		return fmt.Errorf("initialize migrations: %w", err)
	}
	if _, err := provider.Up(ctx); err != nil {
		return fmt.Errorf("apply migrations: %w", err)
	}

	return seedCatalog(ctx, pool)
}

func loadCatalog() ([]catalogSeedPlace, error) {
	var places []catalogSeedPlace
	for _, path := range []string{"seed/voykovskaya.json", "seed/moscow.json", "seed/moscow-osm.json"} {
		raw, err := db.Files.ReadFile(path)
		if err != nil {
			return nil, fmt.Errorf("open catalog seed: %w", err)
		}
		var rows []catalogSeedPlace
		if err := json.Unmarshal(raw, &rows); err != nil {
			return nil, fmt.Errorf("decode %s: %w", path, err)
		}
		places = append(places, rows...)
	}
	return places, nil
}

func seedCatalog(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := loadCatalog()
	if err != nil {
		return err
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin catalog seed: %w", err)
	}
	defer tx.Rollback(ctx)

	queries := dbsql.New(tx)
	for _, row := range rows {
		verifiedOn, err := time.Parse(time.DateOnly, row.VerifiedOn)
		if err != nil {
			return fmt.Errorf("parse seed date for %s: %w", row.Key, err)
		}
		err = queries.UpsertSeedPlace(ctx, dbsql.UpsertSeedPlaceParams{
			SeedKey:       pgtype.Text{String: row.Key, Valid: true},
			Name:          row.Name,
			Category:      pgtype.Text{String: row.Category, Valid: true},
			Address:       pgtype.Text{String: row.Address, Valid: true},
			SourceUrl:     pgtype.Text{String: row.SourceURL, Valid: true},
			VerifiedOn:    pgtype.Date{Time: verifiedOn, Valid: true},
			Latitude:      seedCoordinate(row.Latitude),
			Longitude:     seedCoordinate(row.Longitude),
			Photo:         row.Photo,
			QualityRating: row.QualityRating,
		})
		if err != nil {
			return fmt.Errorf("seed place %s: %w", row.Key, err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit catalog seed: %w", err)
	}
	return nil
}

func seedCoordinate(value *float64) pgtype.Float8 {
	if value == nil {
		return pgtype.Float8{}
	}
	return pgtype.Float8{Float64: *value, Valid: true}
}

func ListPlaces(ctx context.Context, pool *pgxpool.Pool) ([]Place, error) {
	rows, err := dbsql.New(pool).ListPublicPlaces(ctx)
	if err != nil {
		return nil, err
	}

	items := make([]Place, 0, len(rows))
	for _, row := range rows {
		place := Place{
			ID: row.ID, Name: row.Name, Category: row.Category, Address: row.Address,
			SourceURL: row.SourceUrl, VerifiedOn: row.VerifiedOn,
		}
		if row.PriceRub.Valid {
			place.PriceRUB = &row.PriceRub.Int32
		}
		items = append(items, place)
	}
	return items, nil
}
