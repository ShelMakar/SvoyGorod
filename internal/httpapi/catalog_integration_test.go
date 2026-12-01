package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/ShelMakar/SvoyGorod/internal/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCatalogAndVisitsWithPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to a separate PostgreSQL test database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := storage.Initialize(ctx, pool); err != nil {
		t.Fatal(err)
	}
	handler := New(pool, http.NotFoundHandler())
	var cookie *http.Cookie
	send := func(method, path, payload, key string, want int, target any) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(payload)).WithContext(ctx)
		if payload != "" {
			r.Header.Set("Content-Type", "application/json")
		}
		if key != "" {
			r.Header.Set("Idempotency-Key", key)
		}
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, w.Code, want, w.Body)
		}
		if target != nil {
			if err := json.Unmarshal(w.Body.Bytes(), target); err != nil {
				t.Fatalf("%s %s: %v", method, path, err)
			}
		}
		return w
	}

	var catalog struct{ Items []storage.PlaceDetail }
	send("GET", "/places", "", "", 200, &catalog)
	var rated storage.PlaceDetail
	for _, place := range catalog.Items {
		if place.Photo != nil && place.QualityRating != nil && place.Latitude != nil {
			rated = place
			break
		}
	}
	if len(catalog.Items) < 58 || rated.ID == 0 {
		t.Fatalf("catalog has %d items and rated place ID %d", len(catalog.Items), rated.ID)
	}
	if err := storage.Initialize(ctx, pool); err != nil {
		t.Fatal(err)
	}
	previousCount := len(catalog.Items)
	send("GET", "/places", "", "", 200, &catalog)
	if len(catalog.Items) != previousCount {
		t.Fatalf("catalog changed size at restart: %d to %d", previousCount, len(catalog.Items))
	}
	placePath := fmt.Sprintf("/places/%d", rated.ID)
	var place storage.PlaceDetail
	send("GET", placePath, "", "", 200, &place)
	if place.Name != rated.Name || place.Photo == nil || place.QualityRating == nil {
		t.Fatalf("seed metadata or ID changed: %+v", place)
	}

	var recommendations struct{ Confirmed []recommendationResult }
	send("GET", "/recommendations?radiusM=500", "", "", 200, &recommendations)
	nearStation := len(recommendations.Confirmed)
	send("GET", "/recommendations?radiusM=5000", "", "", 200, &recommendations)
	if nearStation == 0 || len(recommendations.Confirmed) <= nearStation {
		t.Fatalf("radius does not expand results: %d to %d", nearStation, len(recommendations.Confirmed))
	}
	send("GET", "/recommendations?radiusM=500&origin=device", "", "", 400, nil)
	nearDevice := fmt.Sprintf("/recommendations?origin=device&radiusM=1&latitude=%f&longitude=%f", *rated.Latitude, *rated.Longitude)
	send("GET", nearDevice, "", "", 200, &recommendations)
	if len(recommendations.Confirmed) == 0 || recommendations.Confirmed[0].Place.ID != rated.ID ||
		recommendations.Confirmed[0].DistanceM == nil || *recommendations.Confirmed[0].DistanceM > 1 {
		t.Fatalf("wrong results at device location: %+v", recommendations.Confirmed)
	}

	suffix := strconv.FormatInt(time.Now().UnixNano(), 36)
	account := fmt.Sprintf(`{"username":"Тестер_%s","email":"test-%s@example.com","password":"TestPassword123"}`, suffix, suffix)
	var user storage.User
	registration := send("POST", "/auth/register", account, "", 201, &user)
	t.Cleanup(func() {
		cleanup, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		if _, err := pool.Exec(cleanup, "DELETE FROM users WHERE id = $1", user.ID); err != nil {
			t.Error(err)
		}
	})
	for _, candidate := range registration.Result().Cookies() {
		if candidate.Name == "svoy_session" {
			cookie = candidate
		}
	}
	if cookie == nil {
		t.Fatal("registration did not issue a session")
	}
	var linked storage.PlaceDetail
	send("POST", "/me/places", `{"url":"https://www.instagram.com/reel/example/?igsh=123"}`, "link-retry-1", 201, &linked)
	if linked.Name != "" || linked.URL == "" || !linked.Bookmarked {
		t.Fatalf("invalid untitled linked place: %+v", linked)
	}
	send("PATCH", fmt.Sprintf("/me/places/%d", linked.ID), `{"url":""}`, "", 400, nil)

	visits := fmt.Sprintf("/me/collection/%d/visits", rated.ID)
	send("POST", visits, `{"rating":4}`, "visit-retry-1", 201, &place)
	if place.Visit == nil || place.RatingCount != rated.RatingCount+1 || place.QualityRating.Score != rated.QualityRating.Score {
		t.Fatalf("rating was not recorded separately: %+v", place)
	}
	visit := fmt.Sprintf("%s/%d", visits, place.Visit.ID)
	send("PATCH", visit, `{"rating":5}`, "", 200, &place)
	if place.Visit.Rating == nil || *place.Visit.Rating != 5 || place.RatingCount != rated.RatingCount+1 {
		t.Fatalf("rating update created a duplicate or lost the value: %+v", place)
	}
	send("DELETE", visit, "", "", 200, &place)
	if place.Visit != nil || place.RatingCount != rated.RatingCount || place.QualityRating.Score != rated.QualityRating.Score {
		t.Fatalf("rating deletion changed the external score or left a vote: %+v", place)
	}
}
