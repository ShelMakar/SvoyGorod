package planner

type Values struct {
	Price       *int32 `json:"priceRub"`
	Minimum     *int32 `json:"minMinutes"`
	Recommended *int32 `json:"recommendedMinutes"`
}

type Total struct {
	Known   int64 `json:"known"`
	Missing int   `json:"missing"`
	Over    int64 `json:"over"`
}

type Summary struct {
	Price       Total `json:"price"`
	Minimum     Total `json:"minimum"`
	Recommended Total `json:"recommended"`
}

func Calculate(budget, minutes int32, stops []Values) Summary {
	var result Summary
	for _, stop := range stops {
		result.Price.add(stop.Price)
		result.Minimum.add(stop.Minimum)
		result.Recommended.add(stop.Recommended)
	}
	result.Price.Over = max(0, result.Price.Known-int64(budget))
	result.Minimum.Over = max(0, result.Minimum.Known-int64(minutes))
	result.Recommended.Over = max(0, result.Recommended.Known-int64(minutes))
	return result
}

func (t *Total) add(value *int32) {
	if value == nil {
		t.Missing++
		return
	}
	t.Known += int64(*value)
}
