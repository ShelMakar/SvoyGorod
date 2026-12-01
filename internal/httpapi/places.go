package httpapi

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/ShelMakar/SvoyGorod/internal/storage"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var requestKey = regexp.MustCompile(`^[A-Za-z0-9_-]{8,100}$`)

func (a *api) places(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, false)
	if !ok {
		return
	}
	params := r.URL.Query()
	query := strings.TrimSpace(params.Get("q"))
	category := strings.TrimSpace(params.Get("category"))
	if utf8.RuneCountInString(query) > 200 || strings.ContainsRune(query, 0) {
		fieldError(w, "q", "invalid_text")
		return
	}
	if utf8.RuneCountInString(category) > 80 || strings.ContainsRune(category, 0) {
		fieldError(w, "category", "invalid_text")
		return
	}
	var max *int32
	if raw := params.Get("maxPrice"); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 32)
		if err != nil || n < 0 {
			fieldError(w, "maxPrice", "invalid_number")
			return
		}
		value := int32(n)
		max = &value
	}
	items, err := storage.SearchPlaces(r.Context(), a.pool, user.ID, query, category, max)
	writePlaces(w, items, err)
}

func writePlaces(w http.ResponseWriter, items []storage.PlaceDetail, err error) {
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Items []storage.PlaceDetail `json:"items"`
	}{items})
}

func (a *api) place(w http.ResponseWriter, r *http.Request) {
	a.detail(w, r, false)
}

func (a *api) ownedPlace(w http.ResponseWriter, r *http.Request) {
	a.detail(w, r, true)
}

func (a *api) detail(w http.ResponseWriter, r *http.Request, owned bool) {
	user, ok := a.currentUser(w, r, owned)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	place, err := storage.FindPlace(r.Context(), a.pool, user.ID, id, owned)
	if err != nil || !owned && place.Owned {
		if err == nil {
			err = pgx.ErrNoRows
		}
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, place)
}

func (a *api) collection(w http.ResponseWriter, r *http.Request) {
	if user, ok := a.currentUser(w, r, true); ok {
		items, err := storage.ListCollection(r.Context(), a.pool, user.ID)
		if err != nil {
			storeError(w, err)
			return
		}
		counts := struct {
			Total     int `json:"total"`
			Want      int `json:"want"`
			Visited   int `json:"visited"`
			Favorites int `json:"favorites"`
		}{Total: len(items)}
		for _, place := range items {
			if place.Bookmarked {
				counts.Want++
			}
			if place.Visit != nil {
				counts.Visited++
			}
			if place.Favorite {
				counts.Favorites++
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items, "counts": counts})
	}
}

func linkValid(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Hostname() != "" && len(raw) <= 2048
}

func validText(value string, maximum int) bool {
	return !strings.ContainsRune(value, 0) && utf8.RuneCountInString(value) <= maximum
}

func (a *api) placeCategories(w http.ResponseWriter, r *http.Request) {
	if user, ok := a.currentUser(w, r, true); ok {
		items, err := storage.PlaceCategories(r.Context(), a.pool, user.ID)
		if err != nil {
			storeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})
	}
}

func (a *api) addPlace(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	var in struct {
		Mode     string `json:"mode"`
		URL      string `json:"url"`
		Name     string `json:"name"`
		Category string `json:"category"`
		Note     string `json:"note"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Mode != "" && in.Mode != "link" {
		fieldError(w, "mode", "unsupported_mode")
		return
	}
	in.URL = strings.TrimSpace(in.URL)
	if !linkValid(in.URL) {
		fieldError(w, "url", "invalid_url")
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Category = strings.TrimSpace(in.Category)
	if !validText(in.Name, 200) {
		fieldError(w, "name", "invalid_text")
		return
	}
	if !validText(in.Category, 80) {
		fieldError(w, "category", "invalid_text")
		return
	}
	if !validText(in.Note, 3000) {
		fieldError(w, "note", "invalid_text")
		return
	}
	key := r.Header.Get("Idempotency-Key")
	if key != "" && !requestKey.MatchString(key) {
		fieldError(w, "idempotencyKey", "invalid_key")
		return
	}
	body := in.URL + "\x00" + in.Note
	if in.Name != "" || in.Category != "" {
		body += "\x00" + in.Name + "\x00" + in.Category
	}
	payload := sha256.Sum256([]byte(body))
	id, err := storage.CreateLinkedPlace(r.Context(), a.pool, user.ID, in.URL, in.Name, in.Category, in.Note, key, payload[:])
	if err != nil {
		storeError(w, err)
		return
	}
	place, err := storage.FindPlace(r.Context(), a.pool, user.ID, id, true)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, place)
}

func (a *api) editPlace(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	var fields map[string]json.RawMessage
	if !decode(w, r, &fields) {
		return
	}
	if len(fields) == 0 {
		problem(w, http.StatusBadRequest, "empty_patch", nil)
		return
	}
	latitude, hasLatitude := fields["latitude"]
	longitude, hasLongitude := fields["longitude"]
	if hasLatitude || hasLongitude {
		var lat, lon *float64
		if !hasLatitude || !hasLongitude || json.Unmarshal(latitude, &lat) != nil || json.Unmarshal(longitude, &lon) != nil ||
			(lat == nil) != (lon == nil) || lat != nil && (*lat < -90 || *lat > 90 || *lon < -180 || *lon > 180) {
			fieldError(w, "latitude", "invalid_coordinates")
			return
		}
	}
	textLimits := map[string]int{"name": 200, "category": 80, "address": 300, "description": 3000, "url": 2048}
	for field, raw := range fields {
		if limit, found := textLimits[field]; found {
			var value *string
			if json.Unmarshal(raw, &value) != nil || value == nil {
				fieldError(w, field, "invalid_text")
				return
			}
			trimmed := strings.TrimSpace(*value)
			if !validText(trimmed, limit) {
				fieldError(w, field, "invalid_text")
				return
			}
			if field == "url" && trimmed != "" && !linkValid(trimmed) {
				fieldError(w, field, "invalid_url")
				return
			}
			fields[field], _ = json.Marshal(trimmed)
			continue
		}
		switch field {
		case "latitude", "longitude":
			// The coordinate pair was validated together.
		case "priceRub", "minMinutes", "recommendedMinutes":
			var value *int32
			if json.Unmarshal(raw, &value) != nil || value != nil && (*value < 0 || field != "priceRub" && *value == 0) {
				fieldError(w, field, "invalid_number")
				return
			}
		default:
			fieldError(w, field, "unknown_field")
			return
		}
	}
	data, _ := json.Marshal(fields)
	err := storage.UpdateOwnedPlace(r.Context(), a.pool, user.ID, id, data)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23514" {
		if pgErr.ConstraintName == "places_name_or_url_check" {
			fieldError(w, "name", "name_or_url_required")
			return
		}
		fieldError(w, "recommendedMinutes", "invalid_duration")
		return
	}
	a.writeUpdatedPlace(w, r, user.ID, id, err)
}

func (a *api) bookmark(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	var in struct {
		Bookmark *bool `json:"bookmark"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Bookmark == nil {
		fieldError(w, "bookmark", "required")
		return
	}
	a.writeUpdatedPlace(w, r, user.ID, id, storage.SetBookmark(r.Context(), a.pool, user.ID, id, *in.Bookmark))
}

func (a *api) note(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	id, ok := validID(w, r)
	if !ok {
		return
	}
	var in struct {
		Note *string `json:"note"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Note == nil || !validText(*in.Note, 3000) {
		fieldError(w, "note", "invalid_text")
		return
	}
	a.writeUpdatedPlace(w, r, user.ID, id, storage.SetNote(r.Context(), a.pool, user.ID, id, *in.Note))
}

func (a *api) writeUpdatedPlace(w http.ResponseWriter, r *http.Request, userID, id int64, err error) {
	a.writePlace(w, r, userID, id, http.StatusOK, err)
}

func (a *api) writePlace(w http.ResponseWriter, r *http.Request, userID, id int64, status int, err error) {
	if err != nil {
		storeError(w, err)
		return
	}
	place, err := storage.FindPlace(r.Context(), a.pool, userID, id, false)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, status, place)
}
