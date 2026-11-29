package recommendation

import "testing"

func ptr[T any](value T) *T { return &value }

func TestBudgetAndMissingData(t *testing.T) {
	candidates := []Candidate{
		{ID: 1, Price: ptr(int32(1000))},
		{ID: 2, Price: ptr(int32(1050))},
		{ID: 3, Price: ptr(int32(1100))},
		{ID: 4, Price: ptr(int32(1101))},
		{ID: 5, Price: ptr(int32(0))},
		{ID: 6, Price: ptr(int32(1))},
		{ID: 7},
	}
	confirmed, incomplete := Evaluate(Parameters{Budget: ptr(int32(1000))}, nil, candidates)
	if len(confirmed) != 5 || len(incomplete) != 1 || confirmed[2].Reasons[0].Amount != 100 {
		t.Fatalf("budget groups: confirmed=%+v incomplete=%+v", confirmed, incomplete)
	}
	confirmed, incomplete = Evaluate(Parameters{Budget: ptr(int32(0))}, nil, candidates)
	if len(confirmed) != 1 || confirmed[0].Index != 4 || len(incomplete) != 1 || incomplete[0].Index != 6 {
		t.Fatalf("free groups: confirmed=%+v incomplete=%+v", confirmed, incomplete)
	}
	candidates = []Candidate{{Minimum: ptr(int32(30))}}
	confirmed, incomplete = Evaluate(Parameters{Budget: ptr(int32(1000)), Minutes: ptr(int32(20))}, nil, candidates)
	if len(confirmed)+len(incomplete) != 0 {
		t.Fatalf("known mismatch survived: confirmed=%+v incomplete=%+v", confirmed, incomplete)
	}
}

func TestDurationAndInterests(t *testing.T) {
	candidate := Candidate{Minimum: ptr(int32(30)), Recommended: ptr(int32(60)), Tags: []string{"Культура"}}
	for _, tc := range []struct {
		minutes int32
		reason  string
	}{
		{20, ""}, {30, "short_visit"}, {45, "short_visit"}, {60, "time_within"},
	} {
		confirmed, incomplete := Evaluate(Parameters{Minutes: &tc.minutes, Interests: []string{"Еда", "культура"}}, nil, []Candidate{candidate})
		if tc.reason == "" {
			if len(confirmed)+len(incomplete) != 0 {
				t.Fatalf("%d minutes should exclude the place", tc.minutes)
			}
		} else if len(confirmed) != 1 || confirmed[0].Reasons[0].Code != tc.reason || confirmed[0].Reasons[1].Code != "interests_match" {
			t.Fatalf("%d minutes: %+v", tc.minutes, confirmed)
		}
	}
}

func TestDistanceBeforeRounding(t *testing.T) {
	origin := Point{}
	for _, tc := range []struct {
		distance float64
		included bool
	}{
		{49999, true}, {49999.8, true}, {50000, true}, {50000.2, false}, {50001, false},
	} {
		point := Point{Latitude: tc.distance / earthRadiusM * 180 / 3.141592653589793}
		confirmed, incomplete := Evaluate(Parameters{RadiusM: ptr(int32(MaxRadiusM))}, &origin, []Candidate{{Location: &point}})
		if (len(confirmed) == 1) != tc.included || len(incomplete) != 0 {
			t.Fatalf("distance %v (calculated %v): confirmed=%+v incomplete=%+v", tc.distance, distanceMeters(origin, point), confirmed, incomplete)
		}
	}
}

func TestRankingWithMissingRatings(t *testing.T) {
	candidates := []Candidate{
		{ID: 1},
		{ID: 8, PublicRating: ptr(4.75)},
		{ID: 4, PersonalRating: ptr(int16(3))},
		{ID: 5, PublicRating: ptr(4.75)},
		{ID: 6, PublicRating: ptr(4.5)},
	}
	want := []int{2, 3, 1, 4, 0}
	confirmed, _ := Evaluate(Parameters{}, nil, candidates)
	for rank, index := range want {
		if confirmed[rank].Index != index {
			t.Fatalf("rank %d: got %d want %d", rank, confirmed[rank].Index, index)
		}
	}
}

func TestOriginChangesDistanceAndRanking(t *testing.T) {
	first := Point{Latitude: 55.75, Longitude: 37.62}
	second := Point{Latitude: 55.81, Longitude: 37.50}
	candidates := []Candidate{{ID: 1}, {ID: 2, Location: &first}, {ID: 3, Location: &second}}
	for _, tc := range []struct {
		origin *Point
		index  int
	}{{&first, 1}, {&second, 2}} {
		ranked, _ := Evaluate(Parameters{}, tc.origin, candidates)
		if len(ranked) != 3 || ranked[0].Index != tc.index || *ranked[0].DistanceM != 0 || ranked[2].Index != 0 {
			t.Fatalf("ranking from %v: %+v", tc.origin, ranked)
		}
		confirmed, incomplete := Evaluate(Parameters{RadiusM: ptr(int32(300))}, tc.origin, candidates)
		if len(confirmed) != 1 || confirmed[0].Index != tc.index || len(incomplete) != 1 || incomplete[0].Index != 0 {
			t.Fatalf("radius from %v: confirmed=%+v incomplete=%+v", tc.origin, confirmed, incomplete)
		}
	}
	ranked, _ := Evaluate(Parameters{}, nil, candidates)
	for _, match := range ranked {
		if match.DistanceM != nil {
			t.Fatalf("distance without origin: %v", *match.DistanceM)
		}
	}
}
