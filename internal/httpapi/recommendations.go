package httpapi

import (
	"encoding/json"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/ShelMakar/SvoyGorod/internal/recommendation"
	"github.com/ShelMakar/SvoyGorod/internal/storage"
)

func recommendationOrigin(query url.Values) (*recommendation.Point, string) {
	hasCoordinates := query.Has("latitude") || query.Has("longitude")
	switch query.Get("origin") {
	case "", "voykovskaya", "device":
	default:
		return nil, "origin"
	}
	if query.Get("origin") == "voykovskaya" && hasCoordinates {
		return nil, "origin"
	}
	if !hasCoordinates {
		if query.Get("origin") == "device" {
			return nil, ""
		}
		return &recommendation.Point{Latitude: 55.817893, Longitude: 37.498209}, ""
	}
	lat, err := strconv.ParseFloat(query.Get("latitude"), 64)
	if err != nil || math.IsNaN(lat) || lat < -90 || lat > 90 {
		return nil, "latitude"
	}
	lon, err := strconv.ParseFloat(query.Get("longitude"), 64)
	if err != nil || math.IsNaN(lon) || lon < -180 || lon > 180 {
		return nil, "longitude"
	}
	return &recommendation.Point{Latitude: lat, Longitude: lon}, ""
}

type recommendationResult struct {
	Place storage.PlaceDetail `json:"place"`
	recommendation.Match
}

func validateRecommendation(p *recommendation.Parameters) string {
	if p.Source == "" {
		p.Source = "all"
	}
	switch p.Source {
	case "all", "mine", "new":
	default:
		return "source"
	}
	if p.Budget != nil && *p.Budget < 0 {
		return "budget"
	}
	if p.Minutes != nil && (*p.Minutes < 1 || *p.Minutes > 720) {
		return "minutes"
	}
	if p.RadiusM != nil && (*p.RadiusM < 1 || *p.RadiusM > recommendation.MaxRadiusM) {
		return "radiusM"
	}
	if len(p.Interests) > 20 {
		return "interests"
	}
	interests := make([]string, 0, len(p.Interests))
	seen := make(map[string]bool, len(p.Interests))
	for _, interest := range p.Interests {
		trimmed := strings.TrimSpace(interest)
		if trimmed == "" || !validText(trimmed, 80) {
			return "interests"
		}
		key := strings.ToLower(trimmed)
		if !seen[key] {
			interests = append(interests, trimmed)
			seen[key] = true
		}
	}
	p.Interests = interests
	return ""
}

func (a *api) recommendations(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, false)
	if !ok {
		return
	}
	query := r.URL.Query()
	p := recommendation.Parameters{Source: query.Get("source"), Interests: query["interest"]}
	for field, dest := range map[string]**int32{"budget": &p.Budget, "minutes": &p.Minutes, "radiusM": &p.RadiusM} {
		raw := query.Get(field)
		if raw == "" {
			continue
		}
		value, err := strconv.ParseInt(raw, 10, 32)
		if err != nil {
			fieldError(w, field, "invalid_number")
			return
		}
		parsed := int32(value)
		*dest = &parsed
	}
	if field := validateRecommendation(&p); field != "" {
		fieldError(w, field, "invalid_parameter")
		return
	}
	if p.Source == "mine" && user.ID == 0 {
		problem(w, http.StatusUnauthorized, "sign_in_required", nil)
		return
	}
	origin, invalidField := recommendationOrigin(query)
	if invalidField != "" {
		fieldError(w, invalidField, "invalid_coordinates")
		return
	}
	if p.RadiusM != nil && origin == nil {
		fieldError(w, "radiusM", "location_required")
		return
	}

	items, err := storage.RecommendationPlaces(r.Context(), a.pool, user.ID, p.Source)
	if err != nil {
		storeError(w, err)
		return
	}
	candidates := make([]recommendation.Candidate, len(items))
	for index, item := range items {
		place := item.Place
		tags := item.Tags
		if category := strings.TrimSpace(place.Category); category != "" {
			tags = append(tags, category)
		}
		candidate := recommendation.Candidate{
			ID: place.ID, Price: place.FilterPrice(), Minimum: place.MinMinutes, Recommended: place.Recommended,
			Tags: tags, Known: item.Known, PublicRating: place.PublicRating,
		}
		if place.Visit != nil {
			candidate.PersonalRating = place.Visit.Rating
		}
		if place.Latitude != nil && place.Longitude != nil {
			candidate.Location = &recommendation.Point{Latitude: *place.Latitude, Longitude: *place.Longitude}
		}
		candidates[index] = candidate
	}
	confirmed, incomplete := recommendation.Evaluate(p, origin, candidates)
	result := struct {
		Confirmed      []recommendationResult `json:"confirmed"`
		Incomplete     []recommendationResult `json:"incomplete"`
		BestID         *int64                 `json:"bestId"`
		CandidateCount int                    `json:"candidateCount"`
	}{
		Confirmed: make([]recommendationResult, 0, len(confirmed)), Incomplete: make([]recommendationResult, 0, len(incomplete)),
		CandidateCount: len(candidates),
	}
	for _, match := range confirmed {
		result.Confirmed = append(result.Confirmed, recommendationResult{Place: items[match.Index].Place, Match: match})
	}
	for _, match := range incomplete {
		result.Incomplete = append(result.Incomplete, recommendationResult{Place: items[match.Index].Place, Match: match})
	}
	if len(result.Confirmed) > 0 {
		result.BestID = &result.Confirmed[0].Place.ID
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *api) recommendationInterests(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, false)
	if !ok {
		return
	}
	items, err := storage.RecommendationInterests(r.Context(), a.pool, user.ID)
	if err != nil {
		storeError(w, err)
		return
	}
	if items == nil {
		items = []string{}
	}
	writeJSON(w, http.StatusOK, struct {
		Interests []string `json:"interests"`
	}{items})
}

func (a *api) recommendationPreferences(w http.ResponseWriter, r *http.Request) {
	user, ok := a.currentUser(w, r, true)
	if !ok {
		return
	}
	switch r.Method {
	case http.MethodGet:
		data, err := storage.RecommendationPreferences(r.Context(), a.pool, user.ID)
		if err != nil {
			storeError(w, err)
			return
		}
		if data == nil {
			writeJSON(w, http.StatusOK, nil)
			return
		}
		writeJSON(w, http.StatusOK, json.RawMessage(data))
	case http.MethodPut:
		var p recommendation.Parameters
		if !decode(w, r, &p) {
			return
		}
		if field := validateRecommendation(&p); field != "" {
			fieldError(w, field, "invalid_parameter")
			return
		}
		data, err := json.Marshal(p)
		if err == nil {
			err = storage.SaveRecommendationPreferences(r.Context(), a.pool, user.ID, data)
		}
		if err != nil {
			storeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, p)
	}
}
