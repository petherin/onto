package game

import (
	"hash/fnv"
	"time"

	"github.com/petherin/onto/internal/domain/universe"
)

// Each rank brings a challenge and advantages. The challenge is the rank's
// trial: a fixed expedition into the realities the rank's newest move opens
// (the same for every traveller of that rank), which once passed proves the
// rank, a title of its own. The advantages build with every rank: more energy
// back on every move, and a steadier footing, so reality debt builds slower.

// RegenPerRank is the energy back on every move each rank adds.
const RegenPerRank = 1.0

// SteadierPerRank is how much slower reality debt builds with each rank.
const SteadierPerRank = 0.08

// CollapsePerRank is how much longer a collapsing reality takes to come
// apart round a traveller of each rank: they know the signs, and move sooner.
const CollapsePerRank = 10 * time.Second

// CollapseBonus is how much longer a collapse takes at rank n.
func CollapseBonus(n int) time.Duration { return CollapsePerRank * time.Duration(clampRank(n)) }

// RegenBonus is the extra energy back per move at rank n.
func RegenBonus(n int) float64 { return RegenPerRank * float64(clampRank(n)) }

// DebtFactor is how fast reality debt builds at rank n, as a fraction of the
// rate a new traveller's builds at.
func DebtFactor(n int) float64 { return 1 - SteadierPerRank*float64(clampRank(n)) }

func clampRank(n int) int {
	if n < 0 {
		return 0
	}
	if n >= len(Ranks) {
		return len(Ranks) - 1
	}
	return n
}

func timeAt(year int, month time.Month, day int) twist {
	at := time.Date(year, month, day, 12, 0, 0, 0, time.UTC)
	return twist{func(c *universe.CoordinateVO) { c.Time = at }, []universe.TravelModeVO{universe.TimeShift}}
}

// trialTwists are the realities each rank's trial goes to: those its newest
// move reaches (for a new traveller, the drifted and the differently sensed).
// The dearest are a single crossing there and back.
var trialTwists = [][]twist{
	{consensus(2), observer("owl"), both(consensus(1), observer("dog"))},
	{sim(2), sim(3), both(sim(1), consensus(1))},
	{quantum("Q2"), quantum("Q3"), both(quantum("Q1"), sim(2))},
	{timeAt(1888, time.October, 14), timeAt(1969, time.July, 20), both(timeAt(1900, time.January, 1), quantum("Q1"))},
	{level(universe.HubbleAxis, 1)},
	{level(universe.UniverseAxis, 1)},
	{level(universe.MathematicsAxis, 1)},
}

// TrialKey names rank n's trial, for its personal best and its title.
func TrialKey(n int) string { return "trial-" + itoa(clampRank(n)) }

// TrialSize is how many artefacts rank n's trial asks for: two, or one for
// the crossings dear enough that a round trip is the trial.
func TrialSize(n int) int {
	if clampRank(n) >= 4 {
		return 1
	}
	return 2
}

// DrawTrial draws rank n's trial: TrialSize(n) artefacts, each at a place
// (from places) in a reality the rank's newest move reaches. fits accepts or
// refuses the chain (on its par). The same rank, home and places always give
// the same trial.
func DrawTrial(n int, home universe.CoordinateVO, places []string, fits func([]universe.CoordinateVO) bool) ([]Objective, bool) {
	n = clampRank(n)
	ts := trialTwists[n]
	if len(places) == 0 {
		return nil, false
	}
	h := fnv.New64a()
	_, _ = h.Write([]byte("onto trial " + Ranks[n].Title))
	seed := h.Sum64()
	for attempt := uint64(0); attempt < QuestBuildAttempts; attempt++ {
		size := TrialSize(n)
		objectives := make([]Objective, 0, size)
		where := make([]universe.CoordinateVO, 0, size)
		for i := 0; i < size; i++ {
			k := seed + attempt*7919 + uint64(i)*104729
			c := home
			c.Location = places[k%uint64(len(places))]
			ts[(seed/3+attempt+uint64(i))%uint64(len(ts))].apply(&c)
			objectives = append(objectives, Objective{Where: c, Artefact: Artefacts[(seed/5+attempt+uint64(i))%uint64(len(Artefacts))]})
			where = append(where, c)
		}
		if size > 1 && where[0].OntoAddress() == where[1].OntoAddress() {
			continue
		}
		if fits(where) {
			return objectives, true
		}
	}
	return nil, false
}

// TrialAchievement is the title passing rank n's trial earns.
func TrialAchievement(n int) Achievement {
	r := RankOf(n)
	return Achievement{TrialKey(n), r.Title + " proven", "Passed the trial of the " + r.Title}
}
