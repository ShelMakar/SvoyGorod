package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"time"

	"github.com/ShelMakar/SvoyGorod/internal/storage"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type api struct {
	pool    *pgxpool.Pool
	limiter loginLimiter
}

func New(pool *pgxpool.Pool, web http.Handler) http.Handler {
	a := &api{pool: pool}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", a.health)
	mux.HandleFunc("GET /api/v1/recommendations", a.recommendations)
	mux.HandleFunc("GET /api/v1/recommendation-interests", a.recommendationInterests)
	mux.HandleFunc("GET /api/v1/me/recommendation-preferences", a.recommendationPreferences)
	mux.HandleFunc("PUT /api/v1/me/recommendation-preferences", a.recommendationPreferences)
	mux.HandleFunc("GET /api/v1/places", a.places)
	mux.HandleFunc("GET /api/v1/places/{id}", a.place)
	mux.HandleFunc("POST /api/v1/auth/register", a.register)
	mux.HandleFunc("POST /api/v1/auth/login", a.login)
	mux.HandleFunc("POST /api/v1/auth/logout", a.logout)
	mux.HandleFunc("GET /api/v1/me", a.me)
	mux.HandleFunc("GET /api/v1/me/plans", a.plans)
	mux.HandleFunc("POST /api/v1/me/plans", a.createPlan)
	mux.HandleFunc("GET /api/v1/me/plans/{id}", a.plan)
	mux.HandleFunc("PUT /api/v1/me/plans/{id}", a.updatePlan)
	mux.HandleFunc("GET /api/v1/me/place-categories", a.placeCategories)
	mux.HandleFunc("GET /api/v1/me/places/{id}", a.ownedPlace)
	mux.HandleFunc("POST /api/v1/me/places", a.addPlace)
	mux.HandleFunc("PATCH /api/v1/me/places/{id}", a.editPlace)
	mux.HandleFunc("GET /api/v1/me/collection", a.collection)
	mux.HandleFunc("PUT /api/v1/me/collection/{id}/bookmark", a.bookmark)
	mux.HandleFunc("PUT /api/v1/me/collection/{id}/favorite", a.favorite)
	mux.HandleFunc("PUT /api/v1/me/collection/{id}/note", a.note)
	mux.HandleFunc("POST /api/v1/me/collection/{id}/visits", a.createVisit)
	mux.HandleFunc("PATCH /api/v1/me/collection/{id}/visits/{visitId}", a.updateVisit)
	mux.HandleFunc("DELETE /api/v1/me/collection/{id}/visits/{visitId}", a.deleteVisit)
	mux.HandleFunc("GET /api/", func(w http.ResponseWriter, _ *http.Request) {
		problem(w, http.StatusNotFound, "not_found", nil)
	})
	mux.Handle("GET /", web)
	return http.NewCrossOriginProtection().Handler(mux)
}

func (a *api) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := a.pool.Ping(ctx); err != nil {
		problem(w, http.StatusServiceUnavailable, "database_unavailable", nil)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		slog.Warn("write JSON response", "error", err)
	}
}

func problem(w http.ResponseWriter, status int, code string, fields map[string]string) {
	writeJSON(w, status, struct {
		Code   string            `json:"code"`
		Fields map[string]string `json:"fields,omitempty"`
	}{code, fields})
}

func decode(w http.ResponseWriter, r *http.Request, value any) bool {
	contentType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if contentType != "application/json" {
		problem(w, http.StatusUnsupportedMediaType, "json_required", nil)
		return false
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(value); err != nil || decoder.Decode(new(any)) != io.EOF {
		problem(w, http.StatusBadRequest, "invalid_json", nil)
		return false
	}
	return true
}

func fieldError(w http.ResponseWriter, field, code string) {
	problem(w, http.StatusBadRequest, "validation_failed", map[string]string{field: code})
}

func validID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		problem(w, http.StatusNotFound, "not_found", nil)
		return 0, false
	}
	return id, true
}

func storeError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		problem(w, http.StatusNotFound, "not_found", nil)
	case errors.Is(err, storage.ErrRequestConflict):
		problem(w, http.StatusConflict, "idempotency_conflict", nil)
	case errors.Is(err, storage.ErrVisitDeleted):
		problem(w, http.StatusGone, "visit_deleted", nil)
	default:
		// Database errors may contain input values. Keep personal data out of logs.
		slog.Error("database operation failed", "type", slog.AnyValue(errType(err)))
		problem(w, http.StatusServiceUnavailable, "database_unavailable", nil)
	}
}
