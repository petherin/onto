// Package game holds the rules of game mode: how a quest is drawn from the
// objective pool, what par a quest chain has, and how a finished run is rated
// against it. The session (exploration.Entity) tracks progress through the
// chain and the win; this package decides what the chain is and how good a run
// was. Wording shown to the player stays in the application layer.
package game

import (
	"math/rand"

	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
)

// QuestSizeMin and QuestSizeMax bound how many objectives a drawn quest takes
// from the objective pool. Fewer are used when the pool itself is smaller.
const (
	QuestSizeMin = 2
	QuestSizeMax = 4
)

// QuestBuildAttempts bounds how many random quests DrawQuest tries while
// looking for one that fits the energy available. If none of these attempts
// fits, it gives up rather than looping forever.
const QuestBuildAttempts = 50

// MaxStars is the top efficiency rating awarded on a win: three stars for a run
// played at or under par.
const MaxStars = 3

// Par returns the optimal cost of a quest chain played from homeID. Each
// objective is an independent round trip, so par is the sum, over every
// waypoint, of the cost to travel out to it from home and back. Each leg costs
// its reality-axis transitions (universe.TransitionCost) plus the physical
// travel between the two places (physicalLegCost); the two are orthogonal and
// additive. It is 0 for an empty chain or an unknown home.
func Par(u *universe.Aggregate, pf navigation.PathfinderService, homeID string, chain []universe.CoordinateVO) float64 {
	if len(chain) == 0 {
		return 0
	}
	home, ok := u.GetLocation(homeID)
	if !ok {
		return 0
	}
	base := home.Coordinate
	var total float64
	for _, t := range chain {
		total += universe.TransitionCost(base, t) + physicalLegCost(u, pf, base, base.Location, t.Location)
		total += universe.TransitionCost(t, base) + physicalLegCost(u, pf, base, t.Location, base.Location)
	}
	return total
}

// physicalLegCost returns the optimal physical-travel cost between two places
// (named by their Location field) within the base reality slice, using the
// same pathfinder the travel command uses. Physical travel and reality
// transitions are orthogonal — reality shifts preserve physical location and
// physical edges never cross a reality boundary — and every reality slice
// mirrors the base physical graph, so measuring a leg in the base slice gives
// its cost in any slice. It is 0 when the endpoints resolve to the same node,
// either cannot be resolved to a graph node, or no route connects them.
func physicalLegCost(u *universe.Aggregate, pf navigation.PathfinderService, base universe.CoordinateVO, fromName, toName string) float64 {
	from, okFrom := u.FindInReality(base, fromName)
	to, okTo := u.FindInReality(base, toName)
	if !okFrom || !okTo || from.ID == to.ID {
		return 0
	}
	path, ok := pf.FindRoute(u, from.ID, to.ID)
	if !ok {
		return 0
	}
	return navigation.PathCost(path)
}

// Stars rates a completed run against par: three stars for playing at or
// under par (optimal), two for finishing within twice par, and one for any
// slower win. A non-positive par (no meaningful objective) yields 0.
func Stars(cost, par float64) int {
	switch {
	case par <= 0:
		return 0
	case cost <= par:
		return MaxStars
	case cost <= par*2:
		return 2
	default:
		return 1
	}
}

// DrawQuest draws a quest chain from the objective pool that can be completed:
// it samples up to QuestBuildAttempts chains (SampleQuest) and returns the
// first one fits accepts. Callers decide affordability — par
// within the energy cap for a fresh session, within the remaining energy for a
// mid-game re-roll, or always when no energy limit is in force. It returns
// ok=false when the pool is empty or no attempt fits, so the caller can report
// that no affordable quest exists rather than install an impossible one.
func DrawQuest(pool []universe.CoordinateVO, fits func(chain []universe.CoordinateVO) bool) ([]universe.CoordinateVO, bool) {
	if len(pool) == 0 {
		return nil, false
	}
	for attempt := 0; attempt < QuestBuildAttempts; attempt++ {
		chain := SampleQuest(pool)
		if fits(chain) {
			return chain, true
		}
	}
	return nil, false
}

// SampleQuest draws one random quest chain from the pool: between QuestSizeMin
// and QuestSizeMax distinct objectives (fewer when the pool is smaller), in
// random order. Sampling is without replacement, so no objective repeats
// within a chain.
func SampleQuest(pool []universe.CoordinateVO) []universe.CoordinateVO {
	n := len(pool)
	if n == 0 {
		return nil
	}
	shuffled := append([]universe.CoordinateVO(nil), pool...)
	rand.Shuffle(n, func(i, j int) { shuffled[i], shuffled[j] = shuffled[j], shuffled[i] })
	size := QuestSizeMin + rand.Intn(QuestSizeMax-QuestSizeMin+1)
	if size > n {
		size = n
	}
	return shuffled[:size]
}
