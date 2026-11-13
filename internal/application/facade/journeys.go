package facade

import (
	"fmt"

	"github.com/petherin/onto/internal/application/commands"
	"github.com/petherin/onto/internal/domain/universe"
)

// JourneyKind identifies what kind of journey a JourneyOption represents.
type JourneyKind int

// Journey kind constants classify each numbered option shown to the player.
const (
	JourneyTravel           JourneyKind = iota // physical travel to an adjacent location
	JourneyShift                               // advance to the next quantum branch
	JourneyShiftBack                           // return to the previous quantum branch
	JourneyHubble                              // travel to a distant Hubble volume (Tegmark Level I)
	JourneyHubbleBack                          // return to the previous Hubble volume
	JourneyUniverse                            // shift to the next bubble universe
	JourneyUniverseBack                        // return to the previous bubble universe
	JourneyMathematical                        // shift to the next mathematical structure
	JourneyMathematicalBack                    // return to the previous mathematical structure
	JourneySimulate                            // enter the next nested simulation layer
	JourneySimulateBack                        // exit one simulation layer toward base reality
	JourneyDrift                               // enter the next consensus divergence
	JourneyAlign                               // return one level toward shared consensus
	JourneyObserveBack                         // restore the previous observer perspective
)

// JourneyOption is a single numbered journey the player can take from the
// current location.
type JourneyOption struct {
	Kind        JourneyKind
	Target      string
	Description string
	// Command is the line that makes the journey, Mode the way it goes (the
	// travel mode, or the reality axis moved along) and Cost what it costs.
	Command string
	Mode    universe.TravelModeVO
	Cost    float64
}

// levelJourney is how one level axis appears in the journey menu: the
// forward option (labelled with the next place's ID, the axis and the cost)
// and, while the axis is above base, its return.
type levelJourney struct {
	axis          *universe.AxisSpec
	forward, back JourneyKind
	label         string // the axis as named in the forward option
	command       string // the command the forward option runs
	backText      string // the return option's description
	backCommand   string // the command the return option runs
}

// levelJourneys lists the level axes cheapest-first by forward cost: drift
// (5), simulate (10), shift (20), hubble (800), universe (5,000),
// mathematical (50,000).
var levelJourneys = []levelJourney{
	{universe.ConsensusAxis, JourneyDrift, JourneyAlign, "consensus divergence", "drift", "Return toward shared consensus (align)", "align"},
	{universe.SimulationAxis, JourneySimulate, JourneySimulateBack, "simulation", "simulate", fmt.Sprintf("Exit one simulation layer (simulate back, %.0f)", universe.SimulationExitCost), "simulate back"},
	{universe.QuantumAxis, JourneyShift, JourneyShiftBack, "quantum", "shift", "Return to the previous quantum branch (shift back)", "shift back"},
	{universe.HubbleAxis, JourneyHubble, JourneyHubbleBack, "Hubble volume", "hubble", "Return to the previous Hubble volume (hubble back)", "hubble back"},
	{universe.UniverseAxis, JourneyUniverse, JourneyUniverseBack, "universe", "universe", "Return to the previous bubble universe (universe back)", "universe back"},
	{universe.MathematicsAxis, JourneyMathematical, JourneyMathematicalBack, "mathematics", "mathematical", "Return to the previous mathematical structure (mathematical back)", "mathematical back"},
}

// JourneyOptions builds the ordered list of possible journeys from a set of
// outgoing edges. It backs the journey menu and numbered-journey dispatch, and
// is exported for test introspection. Physical travel to each adjacent place
// in the same reality comes first, then each level axis (levelJourneys), then
// observe back while an observer change is outstanding. The observer (2) and
// time (100) affordances are back-only here and trail the branch group.
func (a *App) JourneyOptions(edges []universe.EdgeVO) ([]JourneyOption, bool) {
	var options []JourneyOption
	hasReverseObserver := false
	for _, edge := range edges {
		switch {
		case edge.Mode.IsPhysical():
			dest, ok := a.univ.GetLocation(edge.To)
			if !ok || !a.session.Coordinate().SamePhysicalReality(dest.Coordinate) {
				continue
			}
			options = append(options, JourneyOption{
				Kind:        JourneyTravel,
				Target:      edge.To,
				Description: fmt.Sprintf("%s (%s, %.0f — travel %s)", a.locationName(edge.To), string(edge.Mode), edge.Cost, edge.To),
				Command:     "travel " + edge.To,
				Mode:        edge.Mode,
				Cost:        edge.Cost,
			})
		case edge.IsObserverReturn():
			hasReverseObserver = true
		}
	}
	// observe back likewise works whenever an observer change is outstanding.
	if _, ok := commands.ObserverReturnOrigin(a.session); ok {
		hasReverseObserver = true
	}

	// A level axis can always be stepped back down while it is above base: the
	// *back commands (and align) find or create the lower reality on demand
	// (EnsureLowerContext), even when no reverse edge exists here yet — e.g.
	// `shift back` after a later `hubble`. So the return is listed whenever the
	// command would work, not only when an edge already happens to exist.
	coord := a.session.Coordinate()
	for _, j := range levelJourneys {
		options = append(options, JourneyOption{
			Kind:        j.forward,
			Description: fmt.Sprintf("%s (%s, %.0f — %s)", j.axis.NextLevelID(a.session.Location(), coord), j.label, j.axis.ForwardCost, j.command),
			Command:     j.command,
			Mode:        j.axis.Mode,
			Cost:        j.axis.ForwardCost,
		})
		if j.axis.Level(coord) > 0 {
			options = append(options, JourneyOption{Kind: j.back, Description: j.backText, Command: j.backCommand, Mode: j.axis.Mode, Cost: j.axis.ReverseCost})
		}
	}
	if hasReverseObserver {
		options = append(options, JourneyOption{Kind: JourneyObserveBack, Description: "Return to the previous observer perspective (observe back)",
			Command: "observe back", Mode: universe.ObserverShift, Cost: universe.ObserverShiftCost})
	}
	return options, true
}

// journeyMoves are the reality moves the forward journeys make.
var journeyMoves = map[JourneyKind]universe.TravelModeVO{
	JourneyShift: universe.QuantumShift, JourneyHubble: universe.HubbleShift, JourneyUniverse: universe.UniverseShift,
	JourneyMathematical: universe.MathematicalShift, JourneySimulate: universe.SimulationEntry, JourneyDrift: universe.ConsensusShift,
}

// journeyHeld refuses a journey of kind that a snare holds you from, or
// whose move is not yet learned or permitted ("" when it may go ahead).
func (a *App) journeyHeld(kind JourneyKind) string {
	if kind != JourneyTravel {
		if held := a.snareHold("shift", ""); held != "" {
			return held
		}
	}
	if mode, ok := journeyMoves[kind]; ok {
		return a.barred(mode)
	}
	return ""
}

// ExecuteJourney executes the one-based journey option currently shown by ls.
func (a *App) ExecuteJourney(number int) string {
	options, _ := a.JourneyOptions(a.univ.EdgesFrom(a.session.Location()))
	if number < 1 || number > len(options) {
		return fmt.Sprintf("No possible journey numbered %d. Use 'ls' to view available journeys.", number)
	}
	option := options[number-1]
	if held := a.journeyHeld(option.Kind); held != "" {
		return held
	}
	switch option.Kind {
	case JourneyTravel:
		return a.Travel(option.Target)
	case JourneyShift:
		return a.Shift()
	case JourneyShiftBack:
		return a.ShiftBack()
	case JourneyHubble:
		return a.Hubble()
	case JourneyHubbleBack:
		return a.HubbleBack()
	case JourneyUniverse:
		return a.Universe()
	case JourneyUniverseBack:
		return a.UniverseBack()
	case JourneyMathematical:
		return a.Mathematical()
	case JourneyMathematicalBack:
		return a.MathematicalBack()
	case JourneySimulate:
		return a.Simulate()
	case JourneySimulateBack:
		return a.SimulateBack()
	case JourneyDrift:
		return a.Drift()
	case JourneyAlign:
		return a.Align()
	case JourneyObserveBack:
		return a.ObserveBack()
	default:
		return "Selected journey is unavailable."
	}
}
