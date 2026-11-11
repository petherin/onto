package facade

import (
	"fmt"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// Snares: some realities hold a trap with a character of its own
// (universe.RealityTrapOf), sprung the first time you arrive in one. Never
// in a reality on the way to an objective or the next shard, so a direct
// route is never snared: they catch the wrong turns made while working out
// a clue.
// 'home' always gets you out.

// Snare tuning.
const (
	EddyJourneys  = 3    // journeys that walk a time eddy's circle round
	LeakJolt      = 15.0 // the debt a σ leak costs as you arrive
	LeakDebtExtra = 2.0  // how many times the usual debt a move there adds on top
)

// snare is the trap holding the traveller, in the reality it holds.
type snare struct {
	kind     universe.RealityTrap
	reality  string // the reality it holds (realityOf)
	caughtAt string // where an observer lock caught you
	creature string // whose senses
	walked   int    // journeys made since it sprang
}

// WithRealityTraps lets realities hold snares while a game is played.
func WithRealityTraps() Option {
	return func(a *App) { a.rules.snares = true }
}

// WithSnareRule decides which snare each reality holds instead of
// universe.RealityTrapOf (for tests).
func WithSnareRule(rule func(universe.CoordinateVO) universe.RealityTrap) Option {
	return func(a *App) { a.rules.snares, a.rules.snareRule = true, rule }
}

// realityOf names the reality c is in, whatever the place.
func realityOf(c universe.CoordinateVO) string {
	c.Location = ""
	return c.OntoAddress()
}

// snareFor is the snare that springs on arriving in c's reality: none outside
// a game, in a reality already sprung, or where an objective or the next
// shard lies.
func (a *App) snareFor(c universe.CoordinateVO) universe.RealityTrap {
	if !a.rules.snares || a.play.gameOff || a.play.sprung[realityOf(c)] || c.NestingDepth() == 0 {
		return universe.NoRealityTrap
	}
	home, _ := a.univ.GetLocation(a.homeID)
	for _, t := range a.session.Targets() {
		if onTheWay(c, home.Coordinate, t) {
			return universe.NoRealityTrap
		}
	}
	if next, ok := a.nextShard(); ok && onTheWay(c, home.Coordinate, next.Where) {
		return universe.NoRealityTrap
	}
	if a.rules.snareRule != nil {
		return a.rules.snareRule(c)
	}
	return universe.RealityTrapOf(c)
}

// onTheWay reports whether the reality c is in lies on a direct route from
// home's reality to t's: each level no further than t's, each other axis
// home's or t's.
func onTheWay(c, home, t universe.CoordinateVO) bool {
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

// isRealityMove reports whether cmd is a reality move (not ordinary travel).
func isRealityMove(cmd string) bool {
	switch cmd {
	case "shift", "hubble", "universe", "mathematical", "simulate", "drift", "align", "observe", "time":
		return true
	}
	return false
}

// liveSnare is the snare holding the traveller: nil once they are out of
// its reality, however they left (thrown home, or home confirmed).
func (a *App) liveSnare() *snare {
	if a.play.snare != nil && realityOf(a.session.Coordinate()) != a.play.snare.reality {
		a.play.snare, a.play.freed = nil, true
	}
	return a.play.snare
}

// snareHold refuses what the snare holding you won't let you do ("" when it
// lets you).
func (a *App) snareHold(cmd, args string) string {
	sn := a.liveSnare()
	if sn == nil || !isRealityMove(cmd) {
		return ""
	}
	switch sn.kind {
	case universe.ObserverLock:
		if cmd == "observe" && args == "back" {
			if a.session.Location() == sn.caughtAt {
				return fmt.Sprintf("The %s's habits hold you to this place: walk somewhere else, then observe back. (Or 'home'.)", sn.creature)
			}
			return ""
		}
		return fmt.Sprintf("You're caught in a %s's senses: no rift will take you. Walk somewhere else, then 'observe back' to break free. (Or 'home'.)", sn.creature)
	case universe.TimeEddy:
		if left := EddyJourneys - sn.walked; left > 0 {
			return fmt.Sprintf("Time is turning in circles here: no rift will open until you've walked the circle round (%d more %s from place to place). (Or 'home'.)", left, plural(left, "journey", "journeys"))
		}
	}
	return ""
}

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

// snareNews springs, tightens and lets go of snares after a command, given
// the reality and place before it.
func (a *App) snareNews(realityBefore, placeBefore string) string {
	s := a.session
	now := realityOf(s.Coordinate())
	var msg string
	if sn := a.play.snare; sn != nil {
		if now == sn.reality {
			if s.Location() != placeBefore {
				sn.walked++
				if sn.kind == universe.TimeEddy && sn.walked == EddyJourneys {
					msg += "\n\nThe circle closes: time runs straight again, and the rifts here open."
				}
				if sn.kind == universe.SigmaLeak {
					s.AddDebt(LeakDebtExtra * float64(s.Coordinate().NestingDepth()) * exploration.DebtPerLevel)
				}
			}
			return msg
		}
		a.play.snare, a.play.freed = nil, true
		msg += fmt.Sprintf("\n\nYou're free of the %s.", sn.kind.Label())
		if sn.kind == universe.ConsensusCollapse && s.Coordinate().NestingDepth() > 0 && s.Location() != a.homeID {
			msg += "\n\nBut nobody agreed where that rift went: it leaves you a level further from consensus too."
			a.play.sprung[now] = true
			msg += "\n" + a.Drift()
			now = realityOf(s.Coordinate())
		}
	}
	if now == realityBefore || s.Location() == a.homeID {
		return msg
	}
	if a.play.sprung == nil {
		a.play.sprung = map[string]bool{}
	}
	kind := a.snareFor(s.Coordinate())
	a.play.sprung[now] = true
	return msg + a.spring(kind, now)
}

// spring springs a snare of kind on the traveller, just arrived in the
// reality now, saying what it does and how to get free.
func (a *App) spring(kind universe.RealityTrap, now string) string {
	s := a.session
	switch kind {
	case universe.ObserverLock:
		if s.Coordinate().Observer != universe.DefaultCoordinateVO().Observer {
			return ""
		}
		creature := universe.LockCreature(s.Coordinate())
		msg := fmt.Sprintf("\n\nA snare — an observer lock! As you arrive, a %s's senses close round yours.", creature)
		msg += "\n" + a.Observe(creature)
		a.play.snare = &snare{kind: kind, reality: realityOf(s.Coordinate()), caughtAt: s.Location(), creature: creature}
		a.play.sprung[a.play.snare.reality] = true
		return msg + "\nNo rift will take you now. Walk somewhere else, then 'observe back' to break free. (Or 'home'.)"
	case universe.TimeEddy:
		a.play.snare = &snare{kind: kind, reality: now}
		return fmt.Sprintf("\n\nA snare — a time eddy! Time turns in circles here: no rift will open until you've walked the circle round (%d journeys from place to place). (Or 'home'.)", EddyJourneys)
	case universe.ConsensusCollapse:
		a.play.snare = &snare{kind: kind, reality: now}
		return "\n\nA snare — consensus collapse! Nobody here agrees where the rifts go: whichever you take will leave you a level further from consensus too. (Going home is safe.)"
	case universe.SigmaLeak:
		a.play.snare = &snare{kind: kind, reality: now}
		s.AddDebt(LeakJolt)
		return fmt.Sprintf("\n\nA snare — a σ leak! Reality is leaking away round you: your debt jumps by %.0f, and builds three times as fast while you stay.", LeakJolt)
	}
	return ""
}

// SnareSnapshot is the snare holding the traveller: its kind and name, how
// to get free, and (for an observer lock) whose senses.
type SnareSnapshot struct {
	Kind     string
	Label    string
	Escape   string
	Creature string
}

// snareSnapshot is the snare holding the traveller, or nil.
func (a *App) snareSnapshot() *SnareSnapshot {
	sn := a.liveSnare()
	if sn == nil {
		return nil
	}
	out := &SnareSnapshot{Kind: string(sn.kind), Label: sn.kind.Label(), Creature: sn.creature}
	switch sn.kind {
	case universe.ObserverLock:
		out.Escape = "walk somewhere else, then observe back"
		if a.session.Location() != sn.caughtAt {
			out.Escape = "observe back to break free"
		}
	case universe.TimeEddy:
		if left := EddyJourneys - sn.walked; left > 0 {
			out.Escape = fmt.Sprintf("walk the circle round: %d more %s", left, plural(left, "journey", "journeys"))
		} else {
			out.Escape = "the rifts are open again"
		}
	case universe.ConsensusCollapse:
		out.Escape = "any rift you take drifts you further; home is safe"
	case universe.SigmaLeak:
		out.Escape = "leave soon: debt builds three times as fast"
	}
	return out
}
