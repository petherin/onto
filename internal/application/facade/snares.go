package facade

import (
	"fmt"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Snares: some realities hold a trap with a character of its own
// (universe.RealityTrapOf), sprung the first time you arrive in one. Never
// in a reality on the way to an objective or the next shard, so a direct
// route is never snared: they catch the wrong turns made while working out
// a clue.
// 'home' always gets you out.

// LeakJolt is the debt a σ leak costs as you arrive (game.LeakJolt), for tests.
const LeakJolt = game.LeakJolt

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
		if game.OnTheWay(c, home.Coordinate, t) {
			return universe.NoRealityTrap
		}
	}
	if next, ok := a.nextShard(); ok && game.OnTheWay(c, home.Coordinate, next.Where) {
		return universe.NoRealityTrap
	}
	if a.rules.snareRule != nil {
		return a.rules.snareRule(c)
	}
	return universe.RealityTrapOf(c)
}

// liveSnare is the snare holding the traveller: nil once they are out of
// its reality, however they left (thrown home, or home confirmed).
func (a *App) liveSnare() *game.Snare {
	if a.play.snare != nil && realityOf(a.session.Coordinate()) != a.play.snare.Reality {
		a.play.snare, a.play.freed = nil, true
	}
	return a.play.snare
}

// holdingSnare is the snare holding the traveller, if they are still in its
// reality. Unlike liveSnare it changes nothing, so a snapshot can ask it.
func (a *App) holdingSnare() *game.Snare {
	if a.play.snare != nil && realityOf(a.session.Coordinate()) == a.play.snare.Reality {
		return a.play.snare
	}
	return nil
}

// snareHold refuses what the snare holding you won't let you do ("" when it
// lets you). It changes nothing (liveSnare and snareNews let a snare go).
func (a *App) snareHold(cmd, args string) string {
	sn := a.holdingSnare()
	if sn == nil || !sn.Holds(cmd, args, a.session.Location()) {
		return ""
	}
	switch sn.Kind {
	case universe.ObserverLock:
		if cmd == "observe" && args == "back" {
			return fmt.Sprintf("The %s's habits hold you to this place: walk somewhere else, then observe back. (Or 'home'.)", sn.Creature)
		}
		return fmt.Sprintf("You're caught in a %s's senses: no rift will take you. Walk somewhere else, then 'observe back' to break free. (Or 'home'.)", sn.Creature)
	case universe.TimeEddy:
		left := sn.EddyLeft()
		return fmt.Sprintf("Time is turning in circles here: no rift will open until you've walked the circle round (%d more %s from place to place). (Or 'home'.)", left, plural(left, "journey", "journeys"))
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
		if now == sn.Reality {
			if s.Location() != placeBefore {
				if sn.Walk() {
					msg += "\n\nThe circle closes: time runs straight again, and the rifts here open."
				}
				if sn.Kind == universe.SigmaLeak {
					s.AddDebt(game.LeakDebtExtra * float64(s.Coordinate().NestingDepth()) * exploration.DebtPerLevel)
				}
			}
			return msg
		}
		a.play.snare, a.play.freed = nil, true
		msg += fmt.Sprintf("\n\nYou're free of the %s.", sn.Kind.Label())
		if sn.Kind == universe.ConsensusCollapse && s.Coordinate().NestingDepth() > 0 && s.Location() != a.homeID {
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
		a.play.snare = &game.Snare{Kind: kind, Reality: realityOf(s.Coordinate()), CaughtAt: s.Location(), Creature: creature}
		a.play.sprung[a.play.snare.Reality] = true
		return msg + "\nNo rift will take you now. Walk somewhere else, then 'observe back' to break free. (Or 'home'.)"
	case universe.TimeEddy:
		a.play.snare = &game.Snare{Kind: kind, Reality: now}
		return fmt.Sprintf("\n\nA snare — a time eddy! Time turns in circles here: no rift will open until you've walked the circle round (%d journeys from place to place). (Or 'home'.)", game.EddyJourneys)
	case universe.ConsensusCollapse:
		a.play.snare = &game.Snare{Kind: kind, Reality: now}
		return "\n\nA snare — consensus collapse! Nobody here agrees where the rifts go: whichever you take will leave you a level further from consensus too. (Going home is safe.)"
	case universe.SigmaLeak:
		a.play.snare = &game.Snare{Kind: kind, Reality: now}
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
	out := &SnareSnapshot{Kind: string(sn.Kind), Label: sn.Kind.Label(), Creature: sn.Creature}
	switch sn.Kind {
	case universe.ObserverLock:
		out.Escape = "walk somewhere else, then observe back"
		if a.session.Location() != sn.CaughtAt {
			out.Escape = "observe back to break free"
		}
	case universe.TimeEddy:
		if left := sn.EddyLeft(); left > 0 {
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
