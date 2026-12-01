package httpapi

import (
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/ShelMakar/SvoyGorod/internal/storage"
)

func (a *api) favorite(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	var in struct {
		Favorite *bool `json:"favorite"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Favorite == nil {
		fieldError(w, "favorite", "required")
		return
	}
	a.writeUpdatedPlace(w, r, user.ID, id, storage.SetFavorite(r.Context(), a.pool, user.ID, id, *in.Favorite))
}

func validVisitInput(w http.ResponseWriter, in storage.VisitInput) bool {
	if in.Rating != nil && (*in.Rating < 1 || *in.Rating > 5) {
		fieldError(w, "rating", "invalid_number")
		return false
	}
	if !validText(in.Note, 3000) {
		fieldError(w, "note", "invalid_text")
		return false
	}
	return true
}

func (a *api) createVisit(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	key := r.Header.Get("Idempotency-Key")
	if !requestKey.MatchString(key) {
		fieldError(w, "idempotencyKey", "invalid_key")
		return
	}
	var in struct {
		storage.VisitInput
		Favorite *bool `json:"favorite"`
	}
	if !decode(w, r, &in) || !validVisitInput(w, in.VisitInput) {
		return
	}
	payload, _ := json.Marshal(in)
	hash := sha256.Sum256(payload)
	created, err := storage.CreateVisit(r.Context(), a.pool, user.ID, id, in.VisitInput, in.Favorite, key, hash[:])
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	a.writePlace(w, r, user.ID, id, status, err)
}

func validVisitID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("visitId"), 10, 64)
	if err != nil || id <= 0 {
		problem(w, http.StatusNotFound, "not_found", nil)
		return 0, false
	}
	return id, true
}

func (a *api) updateVisit(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	visitID, ok := validVisitID(w, r)
	if !ok {
		return
	}
	var in storage.VisitInput
	if !decode(w, r, &in) || !validVisitInput(w, in) {
		return
	}
	a.writeUpdatedPlace(w, r, user.ID, id, storage.UpdateVisit(r.Context(), a.pool, user.ID, id, visitID, in))
}

func (a *api) deleteVisit(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	visitID, ok := validVisitID(w, r)
	if !ok {
		return
	}
	a.writeUpdatedPlace(w, r, user.ID, id, storage.DeleteVisit(r.Context(), a.pool, user.ID, id, visitID))
}
