package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/ShelMakar/SvoyGorod/internal/planner"
	"github.com/ShelMakar/SvoyGorod/internal/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPlansWithPostgres(t *testing.T) {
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
	defer pool.Close()
	if err := storage.Initialize(ctx, pool); err != nil {
		t.Fatal(err)
	}
	handler := New(pool, http.NotFoundHandler())
	send := func(cookie *http.Cookie, method, path, payload, key string, want int, target any) *httptest.ResponseRecorder {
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
			t.Fatalf("%s %s: got %d, want %d, body %s", method, path, w.Code, want, w.Body)
		}
		if target != nil {
			if err := json.Unmarshal(w.Body.Bytes(), target); err != nil {
				t.Fatal(err)
			}
		}
		return w
	}
	register := func(suffix string) (*http.Cookie, int64) {
		t.Helper()
		name := fmt.Sprintf("p%d%s", time.Now().UnixNano(), suffix)
		var user storage.User
		w := send(nil, "POST", "/auth/register", fmt.Sprintf(`{"username":%q,"email":%q,"password":"PlannerTest8"}`, name, name+"@example.test"), "", 201, &user)
		return w.Result().Cookies()[0], user.ID
	}
	a, owner := register("a")
	b, other := register("b")
	var publicIDs []int64
	defer func() {
		cleanup, done := context.WithTimeout(context.Background(), 5*time.Second)
		defer done()
		if _, err := pool.Exec(cleanup, `DELETE FROM users WHERE id IN ($1,$2)`, owner, other); err != nil {
			t.Error(err)
		}
		if _, err := pool.Exec(cleanup, `DELETE FROM places WHERE id = ANY($1::bigint[])`, publicIDs); err != nil {
			t.Error(err)
		}
	}()
	fixture := func(userID *int64, name string, price, minimum, recommended any) int64 {
		t.Helper()
		var id int64
		if err := pool.QueryRow(ctx, `INSERT INTO places (owner_id,name,price_rub,min_minutes,recommended_minutes) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
			userID, name, price, minimum, recommended).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if userID == nil {
			publicIDs = append(publicIDs, id)
		}
		return id
	}
	park := fixture(nil, "Тестовый сквер", 0, 25, 40)
	museum := fixture(nil, "Тестовый музей", 1050, 65, 90)
	library := fixture(nil, "Тестовая библиотека", 0, 30, 45)
	exhibition := fixture(nil, "Тестовая выставка", 600, 35, nil)
	unknown := fixture(&owner, "Тестовое место по ссылке", nil, nil, 30)
	private := fixture(&other, "Чужое место", 1, 1, 1)

	const list = "/me/plans"
	createBody := fmt.Sprintf(`{"budgetRub":1000,"availableMinutes":75,"stops":[{"placeId":%d},{"placeId":%d}]}`, park, museum)
	send(nil, "GET", list, "", "", 401, nil)
	send(nil, "POST", list, createBody, "create", 401, nil)
	var created, replayed storage.Plan
	send(a, "POST", list, createBody, "create", 201, &created)
	send(a, "POST", list, createBody, "create", 200, &replayed)
	if replayed.ID != created.ID || created.Summary.Price.Over != 50 || created.Summary.Minimum.Over != 15 || created.Summary.Recommended.Known != 130 {
		t.Fatalf("PL-04/06: %+v, replayed id %d", created, replayed.ID)
	}
	send(a, "POST", list, strings.Replace(createBody, `1000`, `1001`, 1), "create", 409, nil)
	for _, invalid := range []string{
		fmt.Sprintf(`{"budgetRub":0,"availableMinutes":75,"stops":[{"placeId":%d}]}`, park),
		fmt.Sprintf(`{"budgetRub":0,"availableMinutes":75,"stops":[{"placeId":%d},{"placeId":%d}]}`, park, park),
		fmt.Sprintf(`{"budgetRub":0,"availableMinutes":75,"stops":[{"placeId":%d},{"placeId":%d},{"placeId":%d},{"placeId":%d}]}`, park, library, exhibition, museum),
	} {
		send(a, "POST", list, invalid, "invalid", 400, nil)
	}
	send(a, "POST", list, fmt.Sprintf(`{"budgetRub":0,"availableMinutes":75,"stops":[{"placeId":%d},{"placeId":%d}]}`, park, private), "foreign", 404, nil)

	path := fmt.Sprintf("%s/%d", list, created.ID)
	var listed struct{ Items []storage.Plan }
	send(b, "GET", list, "", "", 200, &listed)
	if len(listed.Items) != 0 {
		t.Fatal("PL-07: foreign plan leaked in list")
	}
	foreign := send(b, "GET", path, "", "", 404, nil).Body.String()
	missing := send(a, "GET", list+"/9223372036854775807", "", "", 404, nil).Body.String()
	if foreign != missing {
		t.Fatal("PL-07: foreign and absent responses differ")
	}
	send(nil, "GET", path, "", "", 401, nil)
	update := fmt.Sprintf(`{"budgetRub":1000,"availableMinutes":75,"version":1,"stops":[{"placeId":%d},{"stopId":%d}]}`, library, created.Stops[0].ID)
	send(b, "PUT", path, update, "", 404, nil)
	var updated storage.Plan
	send(a, "PUT", path, update, "", 200, &updated)
	if updated.Version != 2 || updated.Summary.Price.Known != 0 || updated.Summary.Minimum.Known != 55 || updated.Summary.Recommended.Over != 10 || *updated.Stops[0].PlaceID != library || updated.Stops[1].ID != created.Stops[0].ID {
		t.Fatalf("PL-05: %+v", updated)
	}
	send(a, "PUT", path, update, "", 409, nil)
	var reordered storage.Plan
	addThird := fmt.Sprintf(`{"budgetRub":1000,"availableMinutes":90,"version":2,"stops":[{"stopId":%d},{"placeId":%d},{"stopId":%d}]}`, updated.Stops[0].ID, exhibition, updated.Stops[1].ID)
	send(a, "PUT", path, addThird, "", 200, &reordered)
	if reordered.Summary.Price.Known != 600 || reordered.Summary.Minimum != (planner.Total{Known: 90}) || reordered.Summary.Recommended != (planner.Total{Known: 85, Missing: 1}) {
		t.Fatalf("PL-02: %+v", reordered.Summary)
	}
	// A new pool and handler exercise reopening without any in-process state.
	reopened, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	if err := storage.Initialize(ctx, reopened); err != nil {
		t.Fatal(err)
	}
	handler = New(reopened, http.NotFoundHandler())
	var reopenedPlan storage.Plan
	send(a, "GET", path, "", "", 200, &reopenedPlan)
	if reopenedPlan.Version != 3 || *reopenedPlan.Stops[0].PlaceID != library || *reopenedPlan.Stops[1].PlaceID != exhibition || *reopenedPlan.Stops[2].PlaceID != park {
		t.Fatalf("PL-02/06: %+v", reopenedPlan)
	}

	bookmarkPath := fmt.Sprintf("/me/collection/%d/bookmark", park)
	collectionPlace := fmt.Sprintf("/me/collection/%d", park)
	send(a, "PUT", collectionPlace+"/favorite", `{"favorite":true}`, "", 200, nil)
	send(a, "PUT", collectionPlace+"/note", `{"note":"Личная заметка"}`, "", 200, nil)
	send(a, "POST", collectionPlace+"/visits", `{"rating":4,"note":"Заметка визита"}`, "planner-visit-1", 201, nil)
	send(a, "PUT", bookmarkPath, `{"bookmark":true}`, "", 200, nil)
	collectionBefore := send(a, "GET", "/me/collection", "", "", 200, nil).Body.String()
	recommendationsBefore := send(a, "GET", "/recommendations?source=mine", "", "", 200, nil).Body.String()
	var incomplete storage.Plan
	partial := fmt.Sprintf(`{"budgetRub":0,"availableMinutes":60,"stops":[{"placeId":%d},{"placeId":%d}]}`, park, unknown)
	send(a, "POST", list, partial, "partial", 201, &incomplete)
	if incomplete.Summary.Price != (planner.Total{Missing: 1}) || incomplete.Summary.Minimum != (planner.Total{Known: 25, Missing: 1}) || incomplete.Summary.Recommended.Known != 70 {
		t.Fatalf("PL-03: %+v", incomplete.Summary)
	}
	if after := send(a, "GET", "/me/collection", "", "", 200, nil).Body.String(); after != collectionBefore {
		t.Fatal("PL-08: saving a plan changed the collection")
	}
	if after := send(a, "GET", "/recommendations?source=mine", "", "", 200, nil).Body.String(); after != recommendationsBefore {
		t.Fatal("PL-08: saving a plan changed recommendation sources or ratings")
	}
	send(a, "PUT", bookmarkPath, `{"bookmark":false}`, "", 200, nil)
	send(a, "PATCH", fmt.Sprintf("/me/places/%d", unknown), `{"priceRub":1,"minMinutes":20}`, "", 200, nil)
	partialPath := fmt.Sprintf("%s/%d", list, incomplete.ID)
	var refreshed storage.Plan
	send(a, "GET", partialPath, "", "", 200, &refreshed)
	if refreshed.Summary.Price.Over != 1 || refreshed.Summary.Minimum.Known != 45 || len(refreshed.Stops) != 2 {
		t.Fatalf("PL-03/08: %+v", refreshed)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM places WHERE id=$1 AND owner_id=$2`, unknown, owner); err != nil {
		t.Fatal(err)
	}
	send(a, "GET", partialPath, "", "", 200, &refreshed)
	if refreshed.Stops[1].PlaceID != nil || refreshed.Stops[1].Name != "Тестовое место по ссылке" || refreshed.Summary.Recommended.Missing != 1 {
		t.Fatalf("PL-08: unavailable stop %+v", refreshed)
	}
	retain := fmt.Sprintf(`{"budgetRub":0,"availableMinutes":60,"version":1,"stops":[{"stopId":%d},{"stopId":%d}]}`, refreshed.Stops[1].ID, refreshed.Stops[0].ID)
	send(a, "PUT", partialPath, retain, "", 200, &refreshed)
	if refreshed.Stops[0].PlaceID != nil || refreshed.Stops[0].FallbackName == "" {
		t.Fatalf("PL-08: unavailable stop lost on reorder %+v", refreshed)
	}
	// The retained reference and the new place ID still count as the same stop.
	duplicate := fmt.Sprintf(`{"budgetRub":0,"availableMinutes":60,"version":2,"stops":[{"stopId":%d},{"placeId":%d}]}`, refreshed.Stops[1].ID, park)
	send(a, "PUT", partialPath, duplicate, "", 400, nil)
	send(a, "GET", partialPath, "", "", 200, &refreshed)
	if refreshed.Version != 2 || refreshed.Stops[0].PlaceID != nil || *refreshed.Stops[1].PlaceID != park {
		t.Fatal("PL-08: failed write changed saved plan")
	}
}
