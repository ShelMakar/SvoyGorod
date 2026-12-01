package httpapi

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/ShelMakar/SvoyGorod/internal/storage"
)

type planBody struct {
	BudgetRub        *int32                  `json:"budgetRub"`
	AvailableMinutes *int32                  `json:"availableMinutes"`
	Version          *int64                  `json:"version,omitempty"`
	Stops            []storage.PlanStopInput `json:"stops"`
}

func (a *api) plans(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	items, err := storage.ListPlans(r.Context(), a.pool, user.ID)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Items []storage.Plan `json:"items"`
	}{items})
}

func (a *api) plan(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	plan, err := storage.FindPlan(r.Context(), a.pool, user.ID, id)
	writePlan(w, http.StatusOK, plan, err)
}

func (a *api) createPlan(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	key := r.Header.Get("Idempotency-Key")
	if strings.TrimSpace(key) == "" || len(key) > 128 {
		fieldError(w, "idempotencyKey", "invalid_key")
		return
	}
	input, ok := decodePlan(w, r, false)
	if !ok {
		return
	}
	payload, _ := json.Marshal(input)
	hash := sha256.Sum256(payload)
	plan, created, err := storage.CreatePlan(r.Context(), a.pool, user.ID, input, key, hash[:])
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writePlan(w, status, plan, err)
}

func (a *api) updatePlan(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	input, ok := decodePlan(w, r, true)
	if !ok {
		return
	}
	plan, err := storage.UpdatePlan(r.Context(), a.pool, user.ID, id, input)
	writePlan(w, http.StatusOK, plan, err)
}

func decodePlan(w http.ResponseWriter, r *http.Request, update bool) (storage.PlanInput, bool) {
	var body planBody
	var input storage.PlanInput
	if !decode(w, r, &body) {
		return input, false
	}
	if body.BudgetRub == nil || *body.BudgetRub < 0 {
		fieldError(w, "budgetRub", "invalid_budget")
		return input, false
	}
	if body.AvailableMinutes == nil || *body.AvailableMinutes < 1 || *body.AvailableMinutes > 720 {
		fieldError(w, "availableMinutes", "invalid_minutes")
		return input, false
	}
	if update && (body.Version == nil || *body.Version < 1) || !update && body.Version != nil {
		fieldError(w, "version", "invalid_version")
		return input, false
	}
	if !validPlanStops(body.Stops, update) {
		fieldError(w, "stops", "invalid_stops")
		return input, false
	}
	input.BudgetRub, input.AvailableMinutes, input.Stops = *body.BudgetRub, *body.AvailableMinutes, body.Stops
	if update {
		input.Version = *body.Version
	}
	return input, true
}

func validPlanStops(stops []storage.PlanStopInput, update bool) bool {
	if len(stops) < 2 || len(stops) > 3 {
		return false
	}
	places := make(map[int64]bool, len(stops))
	existing := make(map[int64]bool, len(stops))
	for _, stop := range stops {
		switch {
		case stop.PlaceID != nil && stop.StopID == nil && *stop.PlaceID > 0 && !places[*stop.PlaceID]:
			places[*stop.PlaceID] = true
		case update && stop.StopID != nil && stop.PlaceID == nil && *stop.StopID > 0 && !existing[*stop.StopID]:
			existing[*stop.StopID] = true
		default:
			return false
		}
	}
	return true
}

func writePlan(w http.ResponseWriter, status int, plan storage.Plan, err error) {
	switch {
	case err == nil:
		writeJSON(w, status, plan)
	case errors.Is(err, storage.ErrPlanVersion):
		problem(w, http.StatusConflict, "plan_version_conflict", nil)
	case errors.Is(err, storage.ErrPlanStops):
		fieldError(w, "stops", "invalid_stops")
	default:
		storeError(w, err)
	}
}
