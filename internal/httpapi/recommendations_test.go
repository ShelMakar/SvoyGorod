package httpapi

import (
	"net/url"
	"testing"
)

func TestRecommendationOrigin(t *testing.T) {
	for _, tc := range []struct {
		query string
		field string
	}{
		{"latitude=55.75", "longitude"},
		{"longitude=37.62", "latitude"},
		{"latitude=&longitude=", "latitude"},
		{"latitude=NaN&longitude=37.62", "latitude"},
		{"latitude=91&longitude=37.62", "latitude"},
		{"latitude=55.75&longitude=-181", "longitude"},
		{"latitude=55.75&longitude=Inf", "longitude"},
		{"origin=unknown", "origin"},
		{"origin=voykovskaya&latitude=55.75&longitude=37.62", "origin"},
	} {
		t.Run(tc.query, func(t *testing.T) {
			query, err := url.ParseQuery(tc.query)
			if err != nil {
				t.Fatal(err)
			}
			if point, field := recommendationOrigin(query); field != tc.field || point != nil {
				t.Fatalf("point=%v invalid field=%q, want %q", point, field, tc.field)
			}
		})
	}
	if point, field := recommendationOrigin(nil); point == nil || point.Latitude != 55.817893 || point.Longitude != 37.498209 || field != "" {
		t.Fatalf("unexpected default point=%v field=%q", point, field)
	}
	if point, field := recommendationOrigin(url.Values{"origin": {"device"}}); point != nil || field != "" {
		t.Fatalf("device without permission: point=%v field=%q", point, field)
	}
	query := url.Values{"latitude": {"0"}, "longitude": {"180"}}
	if point, field := recommendationOrigin(query); point == nil || point.Latitude != 0 || point.Longitude != 180 || field != "" {
		t.Fatalf("valid boundary: point=%v field=%q", point, field)
	}
}
