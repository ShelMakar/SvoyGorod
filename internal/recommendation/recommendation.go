package recommendation

import (
	"cmp"
	"math"
	"slices"
	"strings"
)

const MaxRadiusM = 50000
const earthRadiusM = 6371000

type Point struct {
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

type Parameters struct {
	Source    string   `json:"source"`
	Budget    *int32   `json:"budget"`
	Minutes   *int32   `json:"minutes"`
	RadiusM   *int32   `json:"radiusM"`
	Interests []string `json:"interests"`
}

type Candidate struct {
	ID             int64
	Price          *int32
	Minimum        *int32
	Recommended    *int32
	Location       *Point
	Tags           []string
	Known          bool
	PersonalRating *int16
	PublicRating   *float64
}

type Reason struct {
	Code   string   `json:"code"`
	Amount int32    `json:"amount,omitempty"`
	Tags   []string `json:"tags,omitempty"`
}

type Match struct {
	Index     int      `json:"-"`
	DistanceM *float64 `json:"distanceM"`
	Reasons   []Reason `json:"reasons"`
	Missing   []string `json:"missing"`
}

func Evaluate(parameters Parameters, origin *Point, candidates []Candidate) (confirmed, incomplete []Match) {
	for index, candidate := range candidates {
		match, ok := evaluate(parameters, origin, candidate)
		if !ok {
			continue
		}
		match.Index = index
		if len(match.Missing) == 0 {
			confirmed = append(confirmed, match)
		} else {
			incomplete = append(incomplete, match)
		}
	}
	slices.SortFunc(confirmed, func(left, right Match) int {
		a, b := candidates[left.Index], candidates[right.Index]
		if delta := descending(a.PersonalRating, b.PersonalRating); delta != 0 {
			return delta
		}
		if delta := descending(a.PublicRating, b.PublicRating); delta != 0 {
			return delta
		}
		if left.DistanceM != nil && right.DistanceM != nil {
			if delta := cmp.Compare(*left.DistanceM, *right.DistanceM); delta != 0 {
				return delta
			}
		} else if left.DistanceM != nil {
			return -1
		} else if right.DistanceM != nil {
			return 1
		}
		return cmp.Compare(a.ID, b.ID)
	})
	slices.SortFunc(incomplete, func(a, b Match) int {
		return cmp.Compare(candidates[a.Index].ID, candidates[b.Index].ID)
	})
	return confirmed, incomplete
}

func descending[T cmp.Ordered](a, b *T) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return 1
	case b == nil:
		return -1
	default:
		return cmp.Compare(*b, *a)
	}
}

func evaluate(p Parameters, origin *Point, c Candidate) (Match, bool) {
	m := Match{Reasons: []Reason{}, Missing: []string{}}
	if p.Budget != nil {
		switch {
		case c.Price == nil:
			m.Missing = append(m.Missing, "price")
		case int64(*c.Price)*100 > int64(*p.Budget)*110:
			return m, false
		case *c.Price == 0:
			m.Reasons = append(m.Reasons, Reason{Code: "free"})
		case *c.Price > *p.Budget:
			m.Reasons = append(m.Reasons, Reason{Code: "budget_over", Amount: *c.Price - *p.Budget})
		default:
			m.Reasons = append(m.Reasons, Reason{Code: "budget_within"})
		}
	}
	if p.Minutes != nil {
		switch {
		case c.Minimum == nil:
			m.Missing = append(m.Missing, "duration")
		case *p.Minutes < *c.Minimum:
			return m, false
		case c.Recommended != nil && *p.Minutes < *c.Recommended:
			m.Reasons = append(m.Reasons, Reason{Code: "short_visit", Amount: *c.Recommended})
		default:
			m.Reasons = append(m.Reasons, Reason{Code: "time_within"})
		}
	}
	if origin != nil && c.Location != nil {
		distance := distanceMeters(*origin, *c.Location)
		m.DistanceM = &distance
	}
	if p.RadiusM != nil {
		switch {
		case m.DistanceM == nil:
			m.Missing = append(m.Missing, "distance")
		case *m.DistanceM > float64(*p.RadiusM):
			return m, false
		default:
			m.Reasons = append(m.Reasons, Reason{Code: "distance_within"})
		}
	}
	if len(p.Interests) != 0 {
		var matched []string
		for _, interest := range p.Interests {
			if slices.ContainsFunc(c.Tags, func(tag string) bool { return strings.EqualFold(tag, interest) }) {
				matched = append(matched, interest)
			}
		}
		switch {
		case len(c.Tags) == 0:
			m.Missing = append(m.Missing, "interests")
		case len(matched) == 0:
			return m, false
		default:
			m.Reasons = append(m.Reasons, Reason{Code: "interests_match", Tags: matched})
		}
	}
	if c.Known {
		m.Reasons = append(m.Reasons, Reason{Code: "in_collection"})
	}
	return m, true
}

func distanceMeters(from, to Point) float64 {
	const toRad = math.Pi / 180
	lat := (to.Latitude - from.Latitude) * toRad
	lon := (to.Longitude - from.Longitude) * toRad
	sinLat, sinLon := math.Sin(lat/2), math.Sin(lon/2)
	h := sinLat*sinLat + math.Cos(from.Latitude*toRad)*math.Cos(to.Latitude*toRad)*sinLon*sinLon
	return 2 * earthRadiusM * math.Asin(math.Sqrt(min(1, h)))
}
