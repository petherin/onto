package facade

import (
	"github.com/petherin/onto/internal/domain/universe"
)

// DefaultEnergyMax is the starting energy pool cap used by the standard game.
// It comfortably covers reaching the default objective and returning home while
// keeping the most expensive transitions (universe, mathematical structure)
// out of immediate reach, so energy is felt. Regen (below) lets cheap moves
// recover over time.
const DefaultEnergyMax = 1000.0

// DefaultRegenPerMove is the flat energy refund applied after each successful
// move. At 5, walking (1-2), observer (2), drift (5) and simulation entry (10,
// net -5) are sustainable, shift (20) needs a few cheap moves to recover, and
// hubble/universe/mathematical require real saving — the patient-routing payoff.
const DefaultRegenPerMove = 5.0

// EnergyExhaustedMarker labels a finite energy pool that has been spent down to
// nothing. It distinguishes exhausted energy (a limit is in force but no energy
// is left) from unlimited play (no limit in force at all), which is simply not
// shown.
const EnergyExhaustedMarker = "exhausted"

// DefaultTarget derives the standard single-objective coordinate from the start
// coordinate: the second quantum branch (Q2) of home. Reaching it requires two
// quantum shifts, and winning requires shifting back home again.
func DefaultTarget(start universe.CoordinateVO) universe.CoordinateVO {
	target := start
	target.Quantum = "Q2"
	return target
}

// DefaultQuestChain derives the standard multi-objective quest from the start
// coordinate: first the second quantum branch (Q2), then one simulation layer
// deep (sim:1) back on the prime branch. The two waypoints sit on different
// reality axes, so completing the chain exercises more than one kind of
// transition, and the optimal round trip stays within DefaultEnergyMax.
func DefaultQuestChain(start universe.CoordinateVO) []universe.CoordinateVO {
	first := start
	first.Quantum = "Q2"
	second := start
	second.Simulation = 1
	return []universe.CoordinateVO{first, second}
}

// Option configures optional App behaviour (currently the game rules) at
// construction. Options are applied before the session is built so energy and
// objectives take effect immediately.
type Option func(*App)

// WithResetMap sets the map Reset returns to. Without it Reset restores the
// universe as loaded at startup, which is the saved map once there is one; the
// entry points pass the built-in base map so "reset map" always means a fresh
// start. A nil map leaves the default in place.
func WithResetMap(u *universe.Aggregate) Option {
	return func(a *App) {
		if u == nil {
			return
		}
		a.initialLocations = u.AllLocations()
		a.initialEdges = u.AllEdgesFlat()
	}
}

// WithEnergy installs a regenerating energy pool that blocks unaffordable
// moves. Regen is the flat refund per successful move, capped at max.
func WithEnergy(maxEnergy, regenPerMove float64) Option {
	return func(a *App) { a.energyMax, a.energyRegen = maxEnergy, regenPerMove }
}

// WithTarget installs a single objective coordinate for the win condition. It is
// shorthand for a quest chain of length one.
func WithTarget(target universe.CoordinateVO) Option {
	return WithTargets(target)
}

// QuestSizeMin and QuestSizeMax bound how many objectives a randomly-built quest
// draws from the objective pool (see WithObjectivePool). Fewer are used when the
// pool itself is smaller than QuestSizeMin.
const (
	QuestSizeMin = 2
	QuestSizeMax = 4
)

// WithTargets installs an ordered quest chain of objective coordinates. The
// waypoints must be reached in order before returning home wins.
func WithTargets(targets ...universe.CoordinateVO) Option {
	return func(a *App) {
		a.targets = append([]universe.CoordinateVO(nil), targets...)
	}
}

// WithObjectivePool installs a pool of candidate objectives from which a random
// quest chain is built on session start (and re-rolled by NewQuest). It only has
// an effect when no explicit chain is set via WithTargets, which takes
// precedence. An empty pool is ignored.
func WithObjectivePool(pool ...universe.CoordinateVO) Option {
	return func(a *App) {
		a.objectivePool = append([]universe.CoordinateVO(nil), pool...)
	}
}
