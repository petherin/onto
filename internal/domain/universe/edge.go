package universe

import "strings"

// TravelModeVO is a value object identifying how a traveller moves along an
// edge. Physical modes (Walk through Warp) are usable with the travel command;
// non-physical modes require dedicated commands (shift, hubble, etc.).
//
// HubbleShift is a special case: unlike Quantum/Universe/Mathematical shifts
// — which are not journeys through space at all (a branching outcome, a
// different set of physical constants, a different formal system) — another
// Hubble volume is just an ordinary, extremely distant region of the *same*
// Level I universe (see BranchHubbleVolume): same physics, different initial
// conditions and so a different history. It lies beyond our cosmic horizon, so
// no physical mode, not even Warp, can reach it: in reality it is unreachable,
// and the game grants the trip by fiat. It is grouped with the dedicated-
// command modes for that reason, not because the destination is a different
// kind of reality.
type TravelModeVO string

// Travel mode constants ordered from most mundane to most exotic.
// Walk through Warp are physical modes usable with the travel command.
// The remaining modes require dedicated commands (shift, hubble, etc.).
const (
	Walk              TravelModeVO = "walk"       // on foot
	Cycle             TravelModeVO = "cycle"      // by bicycle
	Drive             TravelModeVO = "drive"      // by road vehicle
	Rail              TravelModeVO = "rail"       // by train or metro
	Flight            TravelModeVO = "flight"     // by aircraft
	Orbit             TravelModeVO = "orbit"      // sub-orbital / space shuttle
	Warp              TravelModeVO = "warp"       // faster-than-light
	QuantumShift      TravelModeVO = "quantum"    // cross to an adjacent quantum branch (not travel — a different outcome, same place)
	HubbleShift       TravelModeVO = "hubble"     // travel to a distant Hubble volume with a different history (Tegmark Level I)
	UniverseShift     TravelModeVO = "universe"   // cross to a parallel universe (not travel — different physical constants)
	SimulationEntry   TravelModeVO = "simulation" // enter or exit a simulation layer
	ObserverShift     TravelModeVO = "observer"   // change observer perspective
	ConsensusShift    TravelModeVO = "consensus"  // enter or exit a consensus divergence
	TimeShift         TravelModeVO = "time"       // move to another point in time
	MathematicalShift TravelModeVO = "math"       // traverse a mathematical abstraction (not travel — a different formal system)
)

// QuantumShiftCost is the cost of a single quantum branch shift.
const QuantumShiftCost = 20.0

// HubbleShiftCost is the cost of a single move to the next Hubble volume of the
// same Level I universe. It is ordinary travel in kind, just travel far beyond
// the reach of any implemented physical mode, so it is priced well above every
// physical journey.
const HubbleShiftCost = 800.0

// UniverseShiftCost is the cost of a single bubble-universe shift (Tegmark
// Level II). It is deliberately higher than HubbleShiftCost — crossing into
// a parallel universe with different physical constants is more fundamental
// than reaching another region of our own, but still below the mathematical layer.
const UniverseShiftCost = 5000.0

// MathematicalShiftCost is the cost of a single mathematical-structure shift
// (Tegmark Level IV). It is the most expensive implemented transition —
// leaving one formal system for another is more extreme than changing
// physical constants within the same mathematics.
const MathematicalShiftCost = 50000.0

// ConsensusShiftCost is the cost of entering or exiting a consensus divergence.
const ConsensusShiftCost = 5.0

// ObserverShiftCost is the cost of changing observer perspective.
const ObserverShiftCost = 2.0

// TimeShiftCost is the cost of changing the temporal coordinate.
const TimeShiftCost = 100.0

// SimulationEntryCost is the cost of entering one simulation layer deeper.
// The boundary is intentionally cheap to cross inward.
const SimulationEntryCost = 10.0

// SimulationExitCost is the cost of leaving one simulation layer.
// Exiting is harder than entering — you must find or construct a way out.
const SimulationExitCost = 50.0

// IsPhysical reports whether a TravelModeVO can be used with the travel command.
// Non-physical modes (quantum, Hubble volume, etc.) require dedicated commands.
// HubbleShift is conceptually still physical travel (see the TravelModeVO
// doc comment); it is excluded here only because no modeled physical mode can
// cover the distance, not because it changes anything other than location.
func (m TravelModeVO) IsPhysical() bool {
	switch m {
	case Walk, Cycle, Drive, Rail, Flight, Orbit, Warp:
		return true
	}
	return false
}

// IsKnown reports whether m is a supported travel mode.
func (m TravelModeVO) IsKnown() bool {
	switch m {
	case Walk, Cycle, Drive, Rail, Flight, Orbit, Warp,
		QuantumShift, HubbleShift, UniverseShift, SimulationEntry,
		ObserverShift, ConsensusShift, TimeShift, MathematicalShift:
		return true
	}
	return false
}

// EdgeVO is a value object representing a directional connection between two
// locations. Cost is used by the pathfinder; Distance is informational only.
type EdgeVO struct {
	From        string
	To          string
	Mode        TravelModeVO
	Distance    float64
	Cost        float64
	Description string
}

// IsObserverReturn reports whether edge returns to the previous observer
// perspective rather than entering a new one.
func (e EdgeVO) IsObserverReturn() bool {
	return e.Mode == ObserverShift && strings.HasPrefix(e.Description, "Observer shift back to ")
}
