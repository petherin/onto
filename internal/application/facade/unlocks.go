package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Reality moves learned by exploring (game.Learnable), cheapest first: each
// by finding a shard of its rift, out in a reality the moves known reach.
// Until then the move is refused, its rifts sealed. Each move learned is a
// rank gained (game.Ranks), and a larger energy pool with it.

// UnlocksStore keeps the moves learned between runs of the app. Load
// returns none, not an error, when nothing has been kept yet.
type UnlocksStore interface {
	Load() ([]universe.TravelModeVO, error)
	Save([]universe.TravelModeVO) error
}

// WithUnlocks makes the moves in game.Learnable something to learn while a
// game is played, keeping those learned in store (nil keeps them for this
// run only).
func WithUnlocks(store UnlocksStore) Option {
	return func(a *App) {
		a.rules.unlocks = true
		a.progress.unlockStore = store
		a.progress.learned = map[universe.TravelModeVO]bool{}
		if store == nil {
			return
		}
		if modes, err := store.Load(); err == nil {
			for _, m := range modes {
				a.progress.learned[m] = true
			}
		}
	}
}

// WithRanks sets the energy pool by the traveller's rank (game.Ranks) while
// moves are to be learned, in place of the configured one.
func WithRanks() Option { return func(a *App) { a.rules.ranks = true } }

// knows reports whether the traveller can make move mode: always, unless
// moves are to be learned in this game and it is one not learned yet.
func (a *App) knows(mode universe.TravelModeVO) bool {
	return !a.rules.unlocks || a.play.gameOff || !game.IsLearnable(mode) || a.progress.learned[mode]
}

// learnedCount is how many of game.Learnable the traveller has learned, in
// order (the first not learned ends the count).
func (a *App) learnedCount() int {
	n := 0
	for _, m := range game.Learnable {
		if !a.knows(m) {
			break
		}
		n++
	}
	return n
}

// Rank is the traveller's rank: by the moves learned, while moves are to be
// learned in a game (ok=false otherwise).
func (a *App) Rank() (game.Rank, bool) {
	if !a.rules.unlocks || a.play.gameOff {
		return game.Rank{}, false
	}
	return game.RankOf(a.learnedCount()), true
}

// energyCap is the energy pool a game starts with: the rank's, while moves
// are to be learned, or else the configured one.
func (a *App) energyCap() float64 {
	if a.rules.unlocks && a.rules.ranks && a.rules.energyMax > 0 {
		c := game.RankOf(a.learnedCount()).EnergyCap
		if a.progress.wallet != nil {
			c *= a.progress.wallet.PoolFactor()
		}
		return c
	}
	return a.rules.energyMax
}

// Locked lists the moves still to be learned (none outside a game where
// moves are learned).
func (a *App) Locked() []universe.TravelModeVO {
	var out []universe.TravelModeVO
	for _, m := range game.Learnable {
		if !a.knows(m) {
			out = append(out, m)
		}
	}
	return out
}

// NextShard is the shard to find next (for tests and views); see nextShard.
func (a *App) NextShard() (game.Shard, bool) { return a.nextShard() }

// nextShard is the shard to find next: that of the first move not yet
// learned (ok=false when every move is known).
func (a *App) nextShard() (game.Shard, bool) {
	home, ok := a.univ.GetLocation(a.homeID)
	if !ok {
		return game.Shard{}, false
	}
	for _, m := range game.Learnable {
		if !a.knows(m) {
			return game.ShardFor(m, home.Coordinate, a.expeditionPlaces()), true
		}
	}
	return game.Shard{}, false
}

// shardHere reports whether the shard to find next lies where the traveller
// stands.
func (a *App) shardHere() (game.Shard, bool) {
	s, ok := a.nextShard()
	if !ok || s.Where.OntoAddress() != a.session.Coordinate().OntoAddress() {
		return game.Shard{}, false
	}
	return s, true
}

// moveWords names a move as the commands do.
var moveWords = map[universe.TravelModeVO][2]string{
	universe.ConsensusShift:    {"drift", "drift (and align back)"},
	universe.ObserverShift:     {"observe", "observe as another creature (and observe back)"},
	universe.SimulationEntry:   {"simulate", "simulate: enter a simulation (and simulate back)"},
	universe.QuantumShift:      {"shift", "shift: cross to the next quantum branch (and shift back)"},
	universe.TimeShift:         {"time", "time: travel to another moment (time <when>)"},
	universe.HubbleShift:       {"hubble", "hubble: cross to a distant Hubble volume (and hubble back)"},
	universe.UniverseShift:     {"universe", "universe: cross to another bubble universe (and universe back)"},
	universe.MathematicalShift: {"mathematical", "mathematical: cross to another mathematical structure (and mathematical back)"},
}

// notYet refuses a move not yet learned, saying where to learn it.
func (a *App) notYet(mode universe.TravelModeVO) string {
	word := moveWords[mode][0]
	next, _ := a.nextShard()
	if next.Mode == mode {
		return fmt.Sprintf("You don't know how to %s yet. A shard of its rift lies at %s — find it to learn.", word, clueFor(next.Where, a.homeLocation()))
	}
	return fmt.Sprintf("You don't know how to %s yet: learn to %s first ('moves').", word, moveWords[next.Mode][0])
}

// takeShard learns the move whose shard lies here, if one does.
func (a *App) takeShard() (string, bool) {
	s, ok := a.shardHere()
	if !ok {
		return "", false
	}
	a.progress.learned[s.Mode] = true
	if a.progress.unlockStore != nil {
		var modes []universe.TravelModeVO
		for _, m := range game.Learnable {
			if a.progress.learned[m] {
				modes = append(modes, m)
			}
		}
		_ = a.progress.unlockStore.Save(modes)
	}
	msg := fmt.Sprintf("You take a shard of the %s rift, and it teaches you to %s.", s.Mode, moveWords[s.Mode][1])
	msg += a.rankUp()
	msg += a.earn(game.CreditPerShard, "the move learned")
	if next, ok := a.nextShard(); ok {
		msg += fmt.Sprintf(" Another shard calls, from %s", clueFor(next.Where, a.homeLocation()))
	} else {
		msg += " You know every move a traveller can learn."
	}
	return msg, true
}

// rankUp marks the rank a move learned has brought: its title, and, while
// energy is in force, its larger pool, filled.
func (a *App) rankUp() string {
	r, ok := a.Rank()
	if !ok {
		return ""
	}
	msg := fmt.Sprintf(" You are a %s now.", r.Title)
	if a.rules.ranks && a.energyInForce() && a.session.HasEnergy() {
		a.session.SetEnergy(a.energyCap(), a.regen())
		a.session.SetDebtRate(a.debtRate())
		msg += fmt.Sprintf(" Your energy pool grows to %.0f, and fills.", a.energyCap())
	}
	if adv := rankAdvantages(a.learnedCount()); adv != "" {
		msg += " Your rank gives " + adv + "."
	}
	msg += fmt.Sprintf(" The trial of the %s awaits ('trial').", r.Title)
	return msg
}

// Moves lists the reality moves known and to learn, and where the next
// shard lies.
func (a *App) Moves() string {
	var b strings.Builder
	if r, ok := a.Rank(); ok {
		n := a.learnedCount()
		fmt.Fprintf(&b, "You are a %s (energy pool %.0f).", r.Title, a.energyCap())
		if adv := rankAdvantages(n); adv != "" {
			fmt.Fprintf(&b, " Your rank gives %s.", adv)
		}
		if a.journalEarned(game.TrialKey(n)) {
			fmt.Fprintf(&b, " You are %s proven.\n", r.Title)
		} else {
			fmt.Fprintf(&b, " Your trial awaits ('trial').\n")
		}
	}
	b.WriteString("Reality moves you know: travel, home, observe, drift")
	for _, m := range game.Learnable {
		if a.knows(m) {
			b.WriteString(", " + moveWords[m][0])
		}
	}
	b.WriteString(".")
	if locked := a.Locked(); len(locked) > 0 {
		names := make([]string, len(locked))
		for i, m := range locked {
			names[i] = moveWords[m][0]
		}
		fmt.Fprintf(&b, "\nStill to learn: %s.", strings.Join(names, ", "))
		if next, ok := a.nextShard(); ok {
			fmt.Fprintf(&b, "\nFind the shard of the %s rift to learn to %s. It lies at %s", next.Mode, moveWords[next.Mode][0], clueFor(next.Where, a.homeLocation()))
			if r, ok := a.Rank(); ok {
				up := game.RankOf(a.learnedCount() + 1)
				fmt.Fprintf(&b, "\nLearning it makes you a %s, with an energy pool of %.0f (now %.0f).", up.Title, up.EnergyCap, r.EnergyCap)
			}
		}
	}
	return b.String()
}

// lockFor is the move a command makes if it is one still to learn (forward
// only: stepping back is always allowed).
func lockFor(cmd, args string) (universe.TravelModeVO, bool) {
	if args == "back" {
		return "", false
	}
	switch cmd {
	case "drift":
		return universe.ConsensusShift, true
	case "observe":
		return universe.ObserverShift, args != ""
	case "simulate":
		return universe.SimulationEntry, true
	case "shift":
		return universe.QuantumShift, true
	case "time":
		return universe.TimeShift, args != ""
	case "hubble":
		return universe.HubbleShift, true
	case "universe":
		return universe.UniverseShift, true
	case "mathematical":
		return universe.MathematicalShift, true
	}
	return "", false
}
