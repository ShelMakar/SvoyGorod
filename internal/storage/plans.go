package storage

import (
	"bytes"
	"context"
	"errors"
	"net/url"
	"strings"
	"time"

	"github.com/ShelMakar/SvoyGorod/internal/planner"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrPlanVersion = errors.New("plan version changed")
	ErrPlanStops   = errors.New("invalid or duplicate plan stops")
)

type PlanStopInput struct {
	PlaceID *int64 `json:"placeId,omitempty"`
	StopID  *int64 `json:"stopId,omitempty"`
}

type PlanStop struct {
	ID           int64  `json:"stopId"`
	PlaceID      *int64 `json:"placeId"`
	Name         string `json:"name"`
	FallbackName string `json:"fallbackName"`
	Owned        bool   `json:"owned"`
	planner.Values
}

type Plan struct {
	ID               int64           `json:"id"`
	BudgetRub        int32           `json:"budgetRub"`
	AvailableMinutes int32           `json:"availableMinutes"`
	Version          int64           `json:"version"`
	CreatedAt        time.Time       `json:"createdAt"`
	UpdatedAt        time.Time       `json:"updatedAt"`
	Stops            []PlanStop      `json:"stops"`
	Summary          planner.Summary `json:"summary"`
}

type PlanInput struct {
	BudgetRub        int32
	AvailableMinutes int32
	Version          int64
	Stops            []PlanStopInput
}

const readPlansSQL = `
SELECT plan.id, plan.budget_rub, plan.available_minutes, plan.version, plan.created_at, plan.updated_at,
       stop.id, stop.fallback_name, place.id, coalesce(place.name, ''), coalesce(place.url, ''),
       coalesce(place.owner_id = plan.user_id, false), place.price_rub, place.min_minutes, place.recommended_minutes
FROM plans plan
JOIN plan_stops stop ON stop.plan_id = plan.id
LEFT JOIN places place ON place.id = stop.place_id AND (place.owner_id IS NULL OR place.owner_id = plan.user_id)
WHERE plan.user_id = $1 AND ($2::bigint = 0 OR plan.id = $2)
ORDER BY plan.updated_at DESC, plan.id DESC, stop.position`

type planReader interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}

func ListPlans(ctx context.Context, pool *pgxpool.Pool, userID int64) ([]Plan, error) {
	return readPlans(ctx, pool, userID, 0)
}

func FindPlan(ctx context.Context, pool *pgxpool.Pool, userID, planID int64) (Plan, error) {
	return findPlan(ctx, pool, userID, planID)
}

func findPlan(ctx context.Context, db planReader, userID, planID int64) (Plan, error) {
	plans, err := readPlans(ctx, db, userID, planID)
	if err != nil {
		return Plan{}, err
	}
	if len(plans) == 0 {
		return Plan{}, pgx.ErrNoRows
	}
	return plans[0], nil
}

func readPlans(ctx context.Context, db planReader, userID, planID int64) ([]Plan, error) {
	rows, err := db.Query(ctx, readPlansSQL, userID, planID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	plans := make([]Plan, 0)
	for rows.Next() {
		var plan Plan
		var stop PlanStop
		var link string
		if err := rows.Scan(&plan.ID, &plan.BudgetRub, &plan.AvailableMinutes, &plan.Version, &plan.CreatedAt, &plan.UpdatedAt,
			&stop.ID, &stop.FallbackName, &stop.PlaceID, &stop.Name, &link, &stop.Owned,
			&stop.Price, &stop.Minimum, &stop.Recommended); err != nil {
			return nil, err
		}
		stop.Name = planPlaceName(stop.Name, link, stop.FallbackName)
		if len(plans) == 0 || plans[len(plans)-1].ID != plan.ID {
			plans = append(plans, plan)
		}
		current := &plans[len(plans)-1]
		current.Stops = append(current.Stops, stop)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range plans {
		plan := &plans[i]
		values := make([]planner.Values, len(plan.Stops))
		for j, stop := range plan.Stops {
			values[j] = stop.Values
		}
		plan.Summary = planner.Calculate(plan.BudgetRub, plan.AvailableMinutes, values)
	}
	return plans, nil
}

func planPlaceName(name, link, fallback string) string {
	if strings.TrimSpace(name) != "" {
		return name
	}
	if parsed, err := url.Parse(link); err == nil && parsed.Hostname() != "" {
		return strings.TrimPrefix(parsed.Hostname(), "www.")
	}
	return fallback
}

func CreatePlan(ctx context.Context, pool *pgxpool.Pool, userID int64, input PlanInput, key string, hash []byte) (plan Plan, created bool, err error) {
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Serialize creation for one owner so concurrent retries see the original result.
		var owner int64
		if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE`, userID).Scan(&owner); err != nil {
			return err
		}
		var id int64
		var existingHash []byte
		err := tx.QueryRow(ctx, `SELECT plan_id, payload_hash FROM plan_creation_requests WHERE user_id=$1 AND request_key=$2`, userID, key).Scan(&id, &existingHash)
		if err == nil {
			if !bytes.Equal(existingHash, hash) {
				return ErrRequestConflict
			}
			plan, err = findPlan(ctx, tx, userID, id)
			return err
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO plans (user_id,budget_rub,available_minutes) VALUES ($1,$2,$3) RETURNING id`,
			userID, input.BudgetRub, input.AvailableMinutes).Scan(&id); err != nil {
			return err
		}
		if err := writePlanStops(ctx, tx, userID, id, input.Stops); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO plan_creation_requests VALUES ($1,$2,$3,$4)`, userID, key, hash, id); err != nil {
			return err
		}
		created = true
		plan, err = findPlan(ctx, tx, userID, id)
		return err
	})
	return plan, created, err
}

func UpdatePlan(ctx context.Context, pool *pgxpool.Pool, userID, id int64, input PlanInput) (plan Plan, err error) {
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var version int64
		if err := tx.QueryRow(ctx, `SELECT version FROM plans WHERE user_id=$1 AND id=$2 FOR UPDATE`, userID, id).Scan(&version); err != nil {
			return err
		}
		if version != input.Version {
			return ErrPlanVersion
		}
		if err := writePlanStops(ctx, tx, userID, id, input.Stops); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE plans SET budget_rub=$2, available_minutes=$3, version=version+1, updated_at=now() WHERE id=$1`,
			id, input.BudgetRub, input.AvailableMinutes); err != nil {
			return err
		}
		var err error
		plan, err = findPlan(ctx, tx, userID, id)
		return err
	})
	return plan, err
}

func writePlanStops(ctx context.Context, tx pgx.Tx, userID, planID int64, inputs []PlanStopInput) error {
	if len(inputs) < 2 || len(inputs) > 3 {
		return ErrPlanStops
	}
	keep := make([]int64, 0, len(inputs))
	for _, input := range inputs {
		if input.StopID != nil {
			keep = append(keep, *input.StopID)
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM plan_stops WHERE plan_id=$1 AND NOT (id = ANY($2::bigint[]))`, planID, keep); err != nil {
		return err
	}
	seenPlaces := make(map[int64]bool, len(inputs))
	for index, input := range inputs {
		position := int16(index + 1)
		if input.StopID == nil {
			continue
		}
		var placeID *int64
		err := tx.QueryRow(ctx, `
UPDATE plan_stops AS stop SET position=$3,
    fallback_name=coalesce((SELECT nullif(btrim(place.name), '') FROM places place
        WHERE place.id=stop.place_id AND (place.owner_id IS NULL OR place.owner_id=$4)), stop.fallback_name)
WHERE stop.plan_id=$1 AND stop.id=$2 RETURNING stop.place_id`, planID, *input.StopID, position, userID).Scan(&placeID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrPlanStops
		}
		if err != nil {
			return err
		}
		if placeID != nil {
			seenPlaces[*placeID] = true
		}
	}
	for index, input := range inputs {
		if input.PlaceID == nil {
			continue
		}
		id := *input.PlaceID
		if seenPlaces[id] {
			return ErrPlanStops
		}
		seenPlaces[id] = true
		var name, link string
		if err := tx.QueryRow(ctx, `SELECT name, coalesce(url, '') FROM places WHERE id=$1 AND (owner_id IS NULL OR owner_id=$2) FOR SHARE`,
			id, userID).Scan(&name, &link); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO plan_stops (plan_id, position, place_id, fallback_name) VALUES ($1,$2,$3,$4)`,
			planID, int16(index+1), id, planPlaceName(name, link, "Место")); err != nil {
			return err
		}
	}
	return nil
}
