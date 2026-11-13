package facade

import (
	"github.com/petherin/onto/internal/domain/universe"
)

// WaySnapshot is one move a view can offer from where the traveller stands:
// a gate to a neighbouring place, a rift into another reality, or a step
// back toward home's reality. Walking into it runs Command.
type WaySnapshot struct {
	// Command is the line that makes the move ("travel park", "shift",
	// "simulate back"). For an Ask way it is the start of one: the view asks
	// for the rest ("observe" + a creature).
	Command string
	// Kind is "travel", "reality" (a step into another reality) or "back"
	// (a step back toward home's).
	Kind string
	// Mode is the travel mode ("walk", "train") or the reality axis moved
	// along ("quantum", "simulation", "observer"...).
	Mode string
	// Label names it: the place it leads to, or the reality move.
	Label string
	// To is the place a travel way leads to ("" for the others).
	To   string
	Cost float64
	// Ask is a way that needs more said before it can be taken (which
	// observer to see as).
	Ask bool
	// Barred says why it can't be taken yet (a move not learned, a snare
	// holding you): "" when it can.
	Barred string
}

// wayLabels names the reality moves, forward and back.
var wayLabels = map[JourneyKind]string{
	JourneyShift: "Quantum branch", JourneyShiftBack: "Back a quantum branch",
	JourneyHubble: "Hubble volume", JourneyHubbleBack: "Back a Hubble volume",
	JourneyUniverse: "Bubble universe", JourneyUniverseBack: "Back a universe",
	JourneyMathematical: "Other mathematics", JourneyMathematicalBack: "Back to simpler mathematics",
	JourneySimulate: "Into a simulation", JourneySimulateBack: "Out of a simulation",
	JourneyDrift: "Consensus drift", JourneyAlign: "Toward consensus",
	JourneyObserveBack: "Previous observer",
}

// waysSnapshot lists every way on from here, in the journey menu's order
// (JourneyOptions), with seeing as another observer after the reality moves.
func (a *App) waysSnapshot() []WaySnapshot {
	options, _ := a.JourneyOptions(a.univ.EdgesFrom(a.session.Location()))
	ways := make([]WaySnapshot, 0, len(options)+1)
	for _, o := range options {
		w := WaySnapshot{Command: o.Command, Mode: string(o.Mode), Cost: o.Cost, Barred: a.journeyHeld(o.Kind)}
		switch {
		case o.Kind == JourneyTravel:
			w.Kind, w.Label, w.To = "travel", a.locationName(o.Target), o.Target
		case journeyMoves[o.Kind] != "":
			w.Kind, w.Label = "reality", wayLabels[o.Kind]
		default:
			w.Kind, w.Label = "back", wayLabels[o.Kind]
		}
		ways = append(ways, w)
	}
	return append(ways, WaySnapshot{
		Command: "observe", Kind: "reality", Mode: string(universe.ObserverShift), Label: "Another observer",
		Cost: universe.ObserverShiftCost, Ask: true, Barred: a.snareHold("observe", "dog"),
	})
}
