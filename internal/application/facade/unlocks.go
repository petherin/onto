package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Reality moves learned by exploring (game.Learnable): each by finding a
// shard of its rift, out in a reality the move before it reaches. Until then
// the move is refused, its rifts sealed.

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
		a.unlocks = true
		a.unlockStore = store
		a.learned = map[universe.TravelModeVO]bool{}
		if store == nil {
			return
		}
		if modes, err := store.Load(); err == nil {
			for _, m := range modes {
				a.learned[m] = true
			}
		}
	}
}

// knows reports whether the traveller can make move mode: always, unless
// moves are to be learned in this game and it is one not learned yet.
func (a *App) knows(mode universe.TravelModeVO) bool {
	return !a.unlocks || a.gameOff || !game.IsLearnable(mode) || a.learned[mode]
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
	universe.ConsensusShift:  {"drift", "drift (and align back)"},
	universe.ObserverShift:   {"observe", "observe as another creature (and observe back)"},
	universe.SimulationEntry: {"simulate", "simulate: enter a simulation (and simulate back)"},
	universe.HubbleShift:     {"hubble", "hubble: cross to a distant Hubble volume (and hubble back)"},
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
	a.learned[s.Mode] = true
	if a.unlockStore != nil {
		var modes []universe.TravelModeVO
		for _, m := range game.Learnable {
			if a.learned[m] {
				modes = append(modes, m)
			}
		}
		_ = a.unlockStore.Save(modes)
	}
	msg := fmt.Sprintf("You take a shard of the %s rift, and it teaches you to %s.", s.Mode, moveWords[s.Mode][1])
	if next, ok := a.nextShard(); ok {
		msg += fmt.Sprintf(" Another shard calls, from %s", clueFor(next.Where, a.homeLocation()))
	} else {
		msg += " You know every move a traveller can learn."
	}
	return msg, true
}

// Moves lists the reality moves known and to learn, and where the next
// shard lies.
func (a *App) Moves() string {
	var b strings.Builder
	b.WriteString("Reality moves you know: travel, home, shift, time")
	for _, m := range game.Learnable {
		if a.knows(m) {
			b.WriteString(", " + moveWords[m][0])
		}
	}
	b.WriteString(" (universe and mathematical too, though no one can gather the energy for them).")
	if locked := a.Locked(); len(locked) > 0 {
		names := make([]string, len(locked))
		for i, m := range locked {
			names[i] = moveWords[m][0]
		}
		fmt.Fprintf(&b, "\nStill to learn: %s.", strings.Join(names, ", "))
		if next, ok := a.nextShard(); ok {
			fmt.Fprintf(&b, "\nFind the shard of the %s rift to learn to %s. It lies at %s", next.Mode, moveWords[next.Mode][0], clueFor(next.Where, a.homeLocation()))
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
	case "hubble":
		return universe.HubbleShift, true
	}
	return "", false
}
