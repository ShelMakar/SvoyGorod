package storage

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"
)

func TestCatalogSeed(t *testing.T) {
	places, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	if added := len(places) - 8; added < 50 || added > 100 {
		t.Fatalf("want 50–100 additional places, got %d", added)
	}
	keys := make(map[string]bool, len(places))
	categories := make(map[string]int)
	photos, ratings := 0, 0
	for i, place := range places {
		if place.Key == "" || keys[place.Key] || place.Name == "" || !isHTTPS(place.SourceURL) {
			t.Fatalf("invalid or duplicate place: %+v", place)
		}
		keys[place.Key] = true
		categories[place.Category]++
		if i >= 8 && (place.Latitude == nil || place.Longitude == nil ||
			*place.Latitude < 55.42 || *place.Latitude > 56.04 || *place.Longitude < 37.14 || *place.Longitude > 37.98) {
			t.Fatalf("invalid Moscow coordinates for %s", place.Key)
		}
		if place.Photo != nil {
			var photo PlacePhoto
			if err := json.Unmarshal(place.Photo, &photo); err != nil || !strings.HasPrefix(photo.URL, "/places/") ||
				!isHTTPS(photo.SourceURL) || !isHTTPS(photo.LicenseURL) || photo.Author == "" || photo.License == "" {
				t.Fatalf("invalid photo attribution for %s: %+v (%v)", place.Key, photo, err)
			}
			photos++
		}
		if place.QualityRating != nil {
			var rating QualityRating
			if err := json.Unmarshal(place.QualityRating, &rating); err != nil || !isHTTPS(rating.SourceURL) ||
				rating.Score <= 0 || rating.Score > 100 || rating.Year < 2000 {
				t.Fatalf("invalid published score for %s: %+v (%v)", place.Key, rating, err)
			}
			ratings++
		}
	}
	for _, category := range []string{"Еда", "Культура", "Прогулки"} {
		if categories[category] < 5 {
			t.Errorf("%s has only %d places", category, categories[category])
		}
	}
	if photos < 10 || ratings == 0 {
		t.Fatalf("found %d photos and %d published scores", photos, ratings)
	}
}

func isHTTPS(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && parsed.Scheme == "https" && parsed.Host != ""
}
