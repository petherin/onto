package game

import "github.com/petherin/onto/internal/domain/universe"

// Snares: some realities hold a trap with a character of its own
// (universe.RealityTrapOf), sprung the first time you arrive in one. Never
// in a reality on the way to an objective or the next shard (OnTheWay), so a
// direct route is never snared: they catch the wrong turns made while
// working out a clue. Home always gets you out.

// Snare tuning.
const (
	EddyJourneys  = 3    // journeys that walk a time eddy's circle round
	LeakJolt      = 15.0 // the debt a σ leak costs as you arrive
	LeakDebtExtra = 2.0  // how many times the usual debt a move there adds on top
)

// Snare is a trap holding the traveller, in the reality it holds: its kind,
// where an observer lock caught them and whose senses, and how many
// journeys they have made since it sprang.
type Snare struct {
	Kind     universe.RealityTrap
	Reality  string
	CaughtAt string
	Creature string
	Walked   int
}

// EddyLeft is how many more journeys a time eddy wants before its rifts
// open (0 once walked round, or for any other snare).
func (s Snare) EddyLeft() int {
	if s.Kind != universe.TimeEddy || s.Walked >= EddyJourneys {
		return 0
	}
	return EddyJourneys - s.Walked
}

// Holds reports whether the snare stops a reality move (cmd, args) made at
// the place here: an observer lock stops every rift but stepping back out
// of the creature's senses, and that only once you have walked somewhere
// else; a time eddy stops every rift until walked round.
func (s Snare) Holds(cmd, args, here string) bool {
	if !IsRealityMove(cmd) {
		return false
	}
	switch s.Kind {
	case universe.ObserverLock:
		return !(cmd == "observe" && args == "back") || here == s.CaughtAt
	case universe.TimeEddy:
		return s.EddyLeft() > 0
	}
	return false
}

// Walk counts a journey made in the snare's reality, reporting whether it
// walked a time eddy's circle round.
func (s *Snare) Walk() bool {
	s.Walked++
	return s.Kind == universe.TimeEddy && s.Walked == EddyJourneys
}

// OnTheWay reports whether the reality c is in lies on a direct route from
// home's reality to t's: each level no further than t's, each other axis
// home's or t's.
func OnTheWay(c, home, t universe.CoordinateVO) bool {
	between := func(x, from, to int) bool {
		if from > to {
			from, to = to, from
		}
		return x >= from && x <= to
	}
	either := func(x, a, b string) bool { return x == a || x == b }
	return between(c.QuantumLevel(), home.QuantumLevel(), t.QuantumLevel()) &&
		between(c.Simulation, home.Simulation, t.Simulation) &&
		between(c.Consensus, home.Consensus, t.Consensus) &&
		either(c.Observer, home.Observer, t.Observer) &&
		either(c.HubbleVolume, home.HubbleVolume, t.HubbleVolume) &&
		either(c.Universe, home.Universe, t.Universe) &&
		either(c.Mathematics, home.Mathematics, t.Mathematics) &&
		(c.Time.Equal(home.Time) || c.Time.Equal(t.Time))
}
