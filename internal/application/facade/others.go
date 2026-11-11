package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/universe"
)

// Other selves: in some far realities (universe.OtherSelfOf) stands another
// you, who has been where you're going. 'talk' (the walk view says it when
// you walk up to them) and they help, once a game: telling you which way
// the reality you're after lies, giving you energy, steadying you against
// reality debt, or warning you off a rift that leads into a snare or a
// collapse.

// Other selves' gifts.
const (
	SelfGiftEnergy = 150.0 // the energy another you gives
	SelfAnchorDebt = 30.0  // the debt another you steadies you against
)

// WithOtherSelfRule decides which other you each reality holds instead of
// universe.OtherSelfOf (for tests).
func WithOtherSelfRule(rule func(universe.CoordinateVO) universe.OtherSelf) Option {
	return func(a *App) { a.rules.snares, a.rules.selfRule = true, rule }
}

// selfHere is the other you standing where the traveller is (NoOtherSelf
// for none: none outside a game).
func (a *App) selfHere() universe.OtherSelf {
	if !a.rules.snares || a.play.gameOff {
		return universe.NoOtherSelf
	}
	c := a.session.Coordinate()
	if a.rules.selfRule != nil {
		return a.rules.selfRule(c)
	}
	return universe.OtherSelfOf(c)
}

// Talk is what the other you here has to say: help, once a game.
func (a *App) Talk() string {
	kind := a.selfHere()
	if kind == universe.NoOtherSelf {
		return "There's no one here to talk to but you. (Your other selves wait in the far realities.)"
	}
	reality := realityOf(a.session.Coordinate())
	if a.play.spoken[reality] {
		return "Your other self smiles, and says nothing more: they've told you all they can."
	}
	if a.play.spoken == nil {
		a.play.spoken = map[string]bool{}
	}
	a.play.spoken[reality] = true
	say := "Another you looks up, unsurprised. "
	switch kind {
	case universe.SelfHint:
		say += a.selfHint()
	case universe.SelfGift:
		before := a.session.RemainingEnergy()
		a.session.Restore(SelfGiftEnergy)
		say += fmt.Sprintf("\"Here — take this. I won't be needing it.\" (+%.0f energy)", a.session.RemainingEnergy()-before)
	case universe.SelfAnchor:
		before := a.session.Debt()
		a.session.AddDebt(-SelfAnchorDebt)
		say += fmt.Sprintf("\"Hold still.\" They take your hands, and the world steadies round you. (Debt %.0f → %.0f)", before, a.session.Debt())
	case universe.SelfWarning:
		say += a.selfWarning()
	}
	return say + a.award("met-yourself")
}

// selfHint tells the traveller which way the reality they're after lies:
// the moves that reach it, without how far.
func (a *App) selfHint() string {
	s := a.session
	home, _ := a.univ.GetLocation(a.homeID)
	var what string
	var target universe.CoordinateVO
	switch {
	case s.Find() != "" && s.Carrying() == "" && !a.solved(s.ObjectiveIndex()):
		what, target = s.Find(), s.Target()
	default:
		next, ok := a.nextShard()
		if !ok {
			return "\"Nothing I can tell you that you don't know. Go carefully.\""
		}
		what, target = "the shard of the "+string(next.Mode)+" rift", next.Where
	}
	h := home.Coordinate
	var ways []string
	if target.QuantumLevel() != h.QuantumLevel() {
		ways = append(ways, "quantum shifts")
	}
	if target.Simulation != h.Simulation {
		ways = append(ways, "simulations")
	}
	if target.Consensus != h.Consensus {
		ways = append(ways, "drifts from consensus")
	}
	if target.Observer != h.Observer {
		ways = append(ways, "another creature's senses")
	}
	if len(ways) == 0 {
		return fmt.Sprintf("\"%s? It's in home's own reality — at %s.\"", capitalise(what), target.Location)
	}
	return fmt.Sprintf("\"%s? I passed it. From home it's %s away, at %s.\"", capitalise(what), strings.Join(ways, " and "), target.Location)
}

// selfWarning warns the traveller off a rift from here that leads into a
// snare or a collapse.
func (a *App) selfWarning() string {
	c := a.session.Coordinate()
	for _, step := range []struct {
		cmd  string
		next func(universe.CoordinateVO) universe.CoordinateVO
	}{
		{"shift", func(c universe.CoordinateVO) universe.CoordinateVO {
			return universe.QuantumAxis.WithLevel(c, c.QuantumLevel()+1)
		}},
		{"drift", func(c universe.CoordinateVO) universe.CoordinateVO { c.Consensus++; return c }},
		{"simulate", func(c universe.CoordinateVO) universe.CoordinateVO { c.Simulation++; return c }},
	} {
		n := step.next(c)
		if universe.IsUnstable(n) {
			return fmt.Sprintf("\"Don't take the %s rift from here. That reality is coming apart — I barely got out.\"", step.cmd)
		}
		if t := universe.RealityTrapOf(n); t != universe.NoRealityTrap && !a.play.sprung[realityOf(n)] {
			return fmt.Sprintf("\"Don't take the %s rift from here: there's a %s on the other side.\"", step.cmd, t.Label())
		}
	}
	return "\"I've walked every rift from here. They're safe — for now.\""
}

// SelfSnapshot is the other you where the traveller is: how they can help,
// whether they already have, and a seed of their own for a view to place
// them the same way each time.
type SelfSnapshot struct {
	Kind   string
	Spoken bool
	Seed   uint32
}

func (a *App) selfSnapshot() *SelfSnapshot {
	kind := a.selfHere()
	if kind == universe.NoOtherSelf {
		return nil
	}
	reality := realityOf(a.session.Coordinate())
	h := uint32(2166136261)
	for _, c := range []byte("self " + reality) {
		h = (h ^ uint32(c)) * 16777619
	}
	return &SelfSnapshot{Kind: string(kind), Spoken: a.play.spoken[reality], Seed: h}
}
