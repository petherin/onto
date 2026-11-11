// Package exploration tracks the user's position within a universe. The
// Entity records the current location, coordinate, and travel history,
// and exposes the movement methods (MoveTo for travel, TransitionTo for every reality transition) that
// commands call after a successful route or branch transition.
package exploration

import (
	"fmt"

	"github.com/petherin/onto/internal/domain/universe"
)

// Entity is a domain entity that tracks the user's position within the universe
// across physical travel and reality transitions.
// Fields are unexported to ensure all mutations go through the movement
// methods (MoveTo for travel, TransitionTo for every reality transition), keeping history and cost consistent.
type Entity struct {
	currentLocation   string
	currentCoordinate universe.CoordinateVO
	startLocation     string
	travelHistory     []string
	cumulativeCost    float64
	contextStack      []ContextTransition

	// Game state. Energy is a regenerating pool: maxEnergy of 0 means unlimited
	// (no energy limit in force). Every successful move spends its cost and then
	// refills regenPerMove (capped at maxEnergy), rewarding patient routing.
	// targets is the ordered quest chain of objective coordinates; an empty chain
	// means no objective. Each objective is a round trip: it is only complete
	// once its waypoint has been reached AND the traveller has since returned to
	// the start location. objectiveIndex counts how many objectives have been
	// completed that way, in order, and also indexes the current objective still
	// to do. reachedCurrent records that the current objective's waypoint has
	// been reached this trip and only the return home remains. won records that
	// every objective has been completed.
	maxEnergy    float64
	energy       float64
	regenPerMove float64
	targets      []universe.CoordinateVO
	// finds names, for each objective, the artefact to recover there ("" for
	// a plain waypoint, reached by arriving). An artefact objective is only
	// reached once the artefact is taken (Take) at its waypoint; carrying it
	// home completes the objective.
	finds          []string
	objectiveIndex int
	reachedCurrent bool
	won            bool

	// Reality debt (see Debt): debtOn turns it on; debt is how much has
	// built up since you were last home.
	debtOn bool
	debt   float64
	// debtRate scales the debt each move adds (0 means 1: SetDebtRate).
	debtRate float64
	// strainOn puts the strain of hard realities in force (EnableStrain,
	// universe.StrainOf).
	strainOn bool
}

// Reality debt builds up the further you are from home: every move that
// doesn't head home adds DebtPerLevel for each level of reality you are away
// from base (NestingDepth), half as much again while carrying an artefact
// (they don't belong where you're taking them). Moves back toward home add
// nothing, and reaching home pays it all off. Past DebtUnsettled the reality
// stops giving back energy (no regen); past DebtSlipping every move costs
// SlipSurcharge more; at DebtLimit it can't hold you, and you are thrown home
// (the application layer does that, dropping what you carry).
const (
	DebtPerLevel       = 4.0
	CarryingDebtFactor = 1.5
	DebtUnsettled      = 50.0
	DebtSlipping       = 75.0
	DebtLimit          = 100.0
	SlipSurcharge      = 10.0
)

// ContextTransition records one entered contextual branch so it can be
// unwound later. There is exactly one entry per outstanding forward
// transition on a given axis, so the number of entries for a mode always
// equals that axis's current level.
type ContextTransition struct {
	Mode     universe.TravelModeVO `json:"mode"`
	OriginID string                `json:"origin"`
}

// NewEntity creates an Entity positioned at the given location and coordinate.
// The start location is recorded so a win condition can detect a return home.
// No energy limit or objective is set by default (unlimited spending, no
// objective); use SetEnergy and SetTarget/SetTargets to enable game rules.
func NewEntity(location string, coord universe.CoordinateVO) *Entity {
	return &Entity{
		currentLocation:   location,
		currentCoordinate: coord,
		startLocation:     location,
		travelHistory:     []string{},
	}
}

// EnableDebt turns reality debt on or off (off clears it).
func (s *Entity) EnableDebt(on bool) {
	s.debtOn = on
	if !on {
		s.debt = 0
	}
}

// Debt returns the reality debt built up since you were last home (0 when
// debt is off).
func (s *Entity) Debt() float64 { return s.debt }

// DebtOn reports whether reality debt is in force.
func (s *Entity) DebtOn() bool { return s.debtOn }

// accrue adds a move's reality debt (see DebtPerLevel): nothing for a move
// toward home, all of it paid off on reaching home.
func (s *Entity) accrue(towardHome bool) {
	if !s.debtOn {
		return
	}
	if s.currentLocation == s.startLocation {
		s.debt = 0
		return
	}
	if towardHome {
		return
	}
	d := float64(s.currentCoordinate.NestingDepth()) * DebtPerLevel
	if s.Carrying() != "" {
		d *= CarryingDebtFactor
	}
	if s.debtRate > 0 {
		d *= s.debtRate
	}
	d *= s.strain(s.currentCoordinate).DebtFactor
	s.debt += d
}

// EnableStrain puts the strain of hard realities (universe.StrainOf) in
// force, or takes it off: moves made in them cost more, energy may not come
// back, and reality debt may build faster.
func (s *Entity) EnableStrain(on bool) { s.strainOn = on }

// StrainOn reports whether the strain of hard realities is in force.
func (s *Entity) StrainOn() bool { return s.strainOn }

// strain is the strain of the reality at coord, while in force.
func (s *Entity) strain(coord universe.CoordinateVO) universe.StrainVO {
	if !s.strainOn {
		return universe.StrainVO{DebtFactor: 1}
	}
	return universe.StrainOf(coord)
}

// SetDebtRate scales the reality debt each move adds (1, or 0, for the
// usual rate; less for a steadier traveller).
func (s *Entity) SetDebtRate(rate float64) { s.debtRate = rate }

// DebtRate is the scale on the reality debt each move adds (1 as usual).
func (s *Entity) DebtRate() float64 {
	if s.debtRate <= 0 {
		return 1
	}
	return s.debtRate
}

// AddDebt adds reality debt not owed to a move (a snare's; nothing when
// debt is off).
func (s *Entity) AddDebt(d float64) {
	if s.debtOn {
		s.debt += d
		if s.debt < 0 {
			s.debt = 0
		}
	}
}

// Restore gives back energy (a gift), up to the pool's cap; nothing with no
// pool in force.
func (s *Entity) Restore(amount float64) {
	if !s.HasEnergy() {
		return
	}
	s.energy += amount
	if s.energy > s.maxEnergy {
		s.energy = s.maxEnergy
	}
}

// Drop lets go of the artefact being carried (it is back where it lay, to be
// found again), and forgets a plain waypoint reached this trip: what the
// reality takes back when it throws you home. It returns what was dropped
// ("" for nothing, or a waypoint).
func (s *Entity) Drop() string {
	dropped := s.Carrying()
	s.reachedCurrent = false
	return dropped
}

// SetEnergy installs a regenerating energy pool. A max of 0 (the default) means
// spending is unlimited and CanAfford always succeeds. The pool starts full.
func (s *Entity) SetEnergy(maxEnergy, regenPerMove float64) {
	s.maxEnergy = maxEnergy
	s.energy = maxEnergy
	s.regenPerMove = regenPerMove
}

// RaiseMaxEnergy raises the pool's cap to maxEnergy, adding the difference
// to the energy left (nothing with no pool in force, or a lower cap).
func (s *Entity) RaiseMaxEnergy(maxEnergy float64) {
	if !s.HasEnergy() || maxEnergy <= s.maxEnergy {
		return
	}
	s.energy += maxEnergy - s.maxEnergy
	s.maxEnergy = maxEnergy
}

// SetTarget installs a single-objective quest (a chain of length one) and
// re-evaluates progress against the current position. It is preserved for
// callers with one objective; SetTargets installs a multi-objective chain.
func (s *Entity) SetTarget(target universe.CoordinateVO) {
	s.SetTargets([]universe.CoordinateVO{target})
}

// SetTargets installs an ordered quest chain of objective coordinates and
// re-evaluates progress against the current position (so an objective that
// coincides with the start location is not counted as already reached unless the
// traveller is genuinely there). Objectives are done in order and each is a
// round trip: reach its waypoint, then return to the start location before the
// next objective begins. The game is won once every objective is completed.
func (s *Entity) SetTargets(targets []universe.CoordinateVO) {
	s.SetQuest(targets, nil)
}

// SetQuest installs a quest chain whose objectives may each name an artefact
// to recover at their waypoint (finds[i]; "" or a missing entry for a plain
// waypoint). Progress is reset and re-evaluated as SetTargets does.
func (s *Entity) SetQuest(targets []universe.CoordinateVO, finds []string) {
	s.targets = append([]universe.CoordinateVO(nil), targets...)
	s.finds = make([]string, len(targets))
	copy(s.finds, finds)
	s.objectiveIndex = 0
	s.reachedCurrent = false
	s.won = false
	s.evaluateGoal()
}

// Clone returns a deep copy of the entity so callers can branch exploration
// from a given position without mutating the original session's location,
// history, or context stack. The travel history and context stack slices are
// copied rather than shared so later moves on either copy stay independent.
func (s *Entity) Clone() *Entity {
	cp := *s
	cp.travelHistory = append([]string(nil), s.travelHistory...)
	cp.contextStack = append([]ContextTransition(nil), s.contextStack...)
	cp.finds = append([]string(nil), s.finds...)
	return &cp
}

// Location returns the ID of the current location.
func (s *Entity) Location() string { return s.currentLocation }

// Coordinate returns the coordinate of the current position.
func (s *Entity) Coordinate() universe.CoordinateVO { return s.currentCoordinate }

// History returns a snapshot of the travel history slice.
func (s *Entity) History() []string {
	out := make([]string, len(s.travelHistory))
	copy(out, s.travelHistory)
	return out
}

// CumulativeCost returns the total cost accumulated across all movements.
func (s *Entity) CumulativeCost() float64 { return s.cumulativeCost }

// StartLocation returns the ID of the location the session began at (home).
func (s *Entity) StartLocation() string { return s.startLocation }

// MaxEnergy returns the energy pool cap (0 means unlimited).
func (s *Entity) MaxEnergy() float64 { return s.maxEnergy }

// Energy returns the current energy level.
func (s *Entity) Energy() float64 { return s.energy }

// RegenPerMove returns the flat energy refund applied after each successful move.
func (s *Entity) RegenPerMove() float64 { return s.regenPerMove }

// HasEnergy reports whether a finite energy pool is in force.
func (s *Entity) HasEnergy() bool { return s.maxEnergy > 0 }

// RemainingEnergy returns the current energy level, clamped at zero.
// With no energy pool in force it returns 0; callers should gate on HasEnergy.
// Returning home is always permitted even when it costs more than the energy
// covers (see ReturnHomeCommand), so energy can hit zero; it is reported as
// empty (0) rather than a negative value.
func (s *Entity) RemainingEnergy() float64 {
	if !s.HasEnergy() {
		return 0
	}
	if s.energy > 0 {
		return s.energy
	}
	return 0
}

// CanAfford reports whether a move of the given cost fits the current energy.
// With no energy pool in force every move is affordable.
func (s *Entity) CanAfford(cost float64) bool {
	if !s.HasEnergy() {
		return true
	}
	return s.energy >= cost+s.strain(s.currentCoordinate).Surcharge
}

// spend applies the energy cost of a successful move, then refunds the flat
// per-move regen capped at the pool max. Cumulative cost (used for par/stars)
// is tracked separately and never refills.
func (s *Entity) spend(cost float64) { s.spendFrom(cost, s.currentCoordinate) }

// spendFrom spends as spend does for a move made from the reality at from,
// whose strain (universe.StrainOf) drains its surcharge from the pool and may
// hold back the regen. The strain wears on the traveller, not the route: it
// is not counted in the cost a run is scored on.
func (s *Entity) spendFrom(cost float64, from universe.CoordinateVO) {
	strain := s.strain(from)
	if s.debtOn && s.debt >= DebtSlipping {
		cost += SlipSurcharge
	}
	s.cumulativeCost += cost
	if !s.HasEnergy() {
		return
	}
	s.energy -= cost + strain.Surcharge
	if (!s.debtOn || s.debt < DebtUnsettled) && !strain.NoRegen {
		s.energy += s.regenPerMove
	}
	if s.energy > s.maxEnergy {
		s.energy = s.maxEnergy
	}
	if s.energy < 0 {
		s.energy = 0
	}
}

// Target returns the current objective coordinate: the next waypoint still to
// reach, or the final waypoint once the whole chain has been reached. It returns
// the zero coordinate when no chain is set.
func (s *Entity) Target() universe.CoordinateVO {
	if len(s.targets) == 0 {
		return universe.CoordinateVO{}
	}
	if s.objectiveIndex >= len(s.targets) {
		return s.targets[len(s.targets)-1]
	}
	return s.targets[s.objectiveIndex]
}

// Targets returns a snapshot of the ordered objective chain.
func (s *Entity) Targets() []universe.CoordinateVO {
	out := make([]universe.CoordinateVO, len(s.targets))
	copy(out, s.targets)
	return out
}

// ObjectiveCount returns the number of objectives in the quest chain.
func (s *Entity) ObjectiveCount() int { return len(s.targets) }

// ObjectiveIndex returns how many objectives have been completed so far (each
// reached and then returned home from), which also indexes the current objective
// still to do.
func (s *Entity) ObjectiveIndex() int { return s.objectiveIndex }

// HasTarget reports whether an objective (a quest chain of one or more
// waypoints) is set.
func (s *Entity) HasTarget() bool { return len(s.targets) > 0 }

// ReachedTarget reports whether the current objective's waypoint has been
// reached this trip, so the only remaining step to complete it is returning to
// the start location. It is false once the objective is banked (on return home)
// and false again while heading out to the next one.
func (s *Entity) ReachedTarget() bool {
	return s.reachedCurrent
}

// Won reports whether every objective is complete: each waypoint reached and
// returned home from, in order.
func (s *Entity) Won() bool { return s.won }

// Finds returns, for each objective, the artefact it asks for ("" for a plain
// waypoint).
func (s *Entity) Finds() []string { return append([]string(nil), s.finds...) }

// Find returns the artefact the current objective asks for, or "" when it is
// a plain waypoint (or there is no objective left).
func (s *Entity) Find() string {
	if s.objectiveIndex >= len(s.finds) {
		return ""
	}
	return s.finds[s.objectiveIndex]
}

// AtFind reports whether the current objective's artefact lies here, still to
// be taken: the objective names one, it has not been taken, and this is its
// waypoint.
func (s *Entity) AtFind() bool {
	return s.Find() != "" && !s.reachedCurrent &&
		s.currentCoordinate.OntoAddress() == s.targets[s.objectiveIndex].OntoAddress()
}

// Carrying returns the artefact being carried home (taken, its objective not
// yet banked), or "".
func (s *Entity) Carrying() string {
	if s.reachedCurrent {
		return s.Find()
	}
	return ""
}

// Take picks up the current objective's artefact when it lies here (AtFind),
// marking the objective's waypoint reached: carrying it home completes it. It
// reports whether there was anything to take.
func (s *Entity) Take() bool {
	if !s.AtFind() {
		return false
	}
	s.reachedCurrent = true
	s.travelHistory = append(s.travelHistory, fmt.Sprintf("took %s at %s", s.Find(), s.currentLocation))
	s.evaluateGoal()
	return true
}

// Pay spends cost on something that isn't a move (a hint), noting what.
func (s *Entity) Pay(cost float64, what string) {
	s.spend(cost)
	s.travelHistory = append(s.travelHistory, fmt.Sprintf("paid %.0f for a %s", cost, what))
}

// Search finds the current objective's artefact without looking for it,
// spending cost (as a move does), and takes it. It reports whether there was
// anything here to find; nothing is spent when there was not.
func (s *Entity) Search(cost float64) bool {
	if !s.AtFind() {
		return false
	}
	s.spend(cost)
	s.travelHistory = append(s.travelHistory, fmt.Sprintf("searched %s", s.currentLocation))
	s.accrue(false)
	return s.Take()
}

// evaluateGoal advances the quest against the current position after every
// movement. Each objective is a round trip completed in order: the current
// objective's waypoint must be reached first (marking reachedCurrent), and only
// once the traveller is back at the start location does that objective count as
// done — advancing objectiveIndex to the next one, or winning after the last.
// Only the current objective's waypoint is checked, so reaching a later one
// early does not count. Coordinates are compared by canonical Onto Address so a
// position reached via any route counts as the same waypoint.
func (s *Entity) evaluateGoal() {
	if len(s.targets) == 0 || s.objectiveIndex >= len(s.targets) {
		return
	}
	if !s.reachedCurrent && s.Find() == "" &&
		s.currentCoordinate.OntoAddress() == s.targets[s.objectiveIndex].OntoAddress() {
		s.reachedCurrent = true
	}
	if s.reachedCurrent && s.currentLocation == s.startLocation {
		s.objectiveIndex++
		s.reachedCurrent = false
		if s.objectiveIndex >= len(s.targets) {
			s.won = true
		}
	}
}

// ContextTransitions returns a snapshot of entered contextual branches.
func (s *Entity) ContextTransitions() []ContextTransition {
	out := make([]ContextTransition, len(s.contextStack))
	copy(out, s.contextStack)
	return out
}

// MoveTo updates position, spends energy (with regen), and records the move in travel history.
func (s *Entity) MoveTo(loc universe.LocationEntity, cost float64) {
	prev, from := s.currentLocation, s.currentCoordinate
	s.currentLocation = loc.ID
	s.currentCoordinate = loc.Coordinate
	s.spendFrom(cost, from)
	s.travelHistory = append(s.travelHistory, fmt.Sprintf("%s -> %s", prev, loc.ID))
	s.evaluateGoal()
	s.accrue(false)
}

// TransitionTo applies a contextual movement and records or removes its
// ancestry entry. A reversed transition removes the most recent entry for the
// same mode, regardless of its position in the stack, so unwinding axes in a
// different order than they were entered (e.g. 'universe back' before
// 'shift back') keeps the stack consistent with the coordinate.
func (s *Entity) TransitionTo(loc universe.LocationEntity, cost float64, mode universe.TravelModeVO, reversed bool) {
	prev, from := s.currentLocation, s.currentCoordinate
	s.currentLocation = loc.ID
	s.currentCoordinate = loc.Coordinate
	s.spendFrom(cost, from)
	s.evaluateGoal()
	s.accrue(reversed)
	label := string(mode) + " shift"
	switch mode {
	case universe.HubbleShift:
		label = "Hubble volume shift"
	case universe.ConsensusShift:
		label = "consensus drift"
	case universe.MathematicalShift:
		label = "mathematical structure shift"
	case universe.SimulationEntry:
		if reversed {
			label = "simulation exit"
		} else {
			label = "simulation entry"
		}
	}
	s.travelHistory = append(s.travelHistory, fmt.Sprintf("%s -> %s (%s)", prev, loc.ID, label))
	if reversed {
		for i := len(s.contextStack) - 1; i >= 0; i-- {
			if s.contextStack[i].Mode == mode {
				s.contextStack = append(s.contextStack[:i], s.contextStack[i+1:]...)
				break
			}
		}
		return
	}
	s.contextStack = append(s.contextStack, ContextTransition{Mode: mode, OriginID: prev})
}

// QuantumLevel returns the numeric quantum level of the current position (Q0 → 0, Q1 → 1, …).
func (s *Entity) QuantumLevel() int {
	return s.currentCoordinate.QuantumLevel()
}

// UniverseLevel returns the numeric bubble-universe level of the current
// position (Origin → 0, U1 → 1, U2 → 2, …).
func (s *Entity) UniverseLevel() int {
	return s.currentCoordinate.UniverseLevel()
}

// NextUniverseID returns the location ID that 'universe' would move to from
// the current position, canonicalized (see NextQuantumID).
func (s *Entity) NextUniverseID() string {
	return universe.UniverseAxis.NextLevelID(s.currentLocation, s.currentCoordinate)
}

// MathematicsLevel returns the numeric mathematical-structure level of the
// current position (Classical → 0, M1 → 1, M2 → 2, …).
func (s *Entity) MathematicsLevel() int {
	return s.currentCoordinate.MathematicsLevel()
}

// NextMathematicsID returns the location ID that 'mathematical' would move to
// from the current position, canonicalized (see NextQuantumID).
func (s *Entity) NextMathematicsID() string {
	return universe.MathematicsAxis.NextLevelID(s.currentLocation, s.currentCoordinate)
}

// NextQuantumID returns the location ID that 'shift' would move to from the
// current position. IDs are canonicalized so reaching the same coordinate via
// a different order of shifts (e.g. shift-then-drift vs. drift-then-shift)
// always produces the same location ID.
func (s *Entity) NextQuantumID() string {
	return universe.QuantumAxis.NextLevelID(s.currentLocation, s.currentCoordinate)
}

// HubbleVolumeLevel returns the numeric Hubble-volume level of the current position ("Local" → 0, "H1" → 1, …).
func (s *Entity) HubbleVolumeLevel() int {
	return s.currentCoordinate.HubbleVolumeLevel()
}

// NextHubbleVolumeID returns the location ID that 'hubble' would move to from the
// current position, canonicalized (see NextQuantumID).
func (s *Entity) NextHubbleVolumeID() string {
	return universe.HubbleAxis.NextLevelID(s.currentLocation, s.currentCoordinate)
}

// ConsensusLevel returns the current depth of divergence from shared consensus.
func (s *Entity) ConsensusLevel() int {
	return s.currentCoordinate.Consensus
}

// NextConsensusID returns the location ID that 'drift' would move to from the
// current position, canonicalized (see NextQuantumID).
func (s *Entity) NextConsensusID() string {
	return universe.ConsensusAxis.NextLevelID(s.currentLocation, s.currentCoordinate)
}

// SimulationLevel returns the current nested-simulation depth (0 = base reality).
func (s *Entity) SimulationLevel() int {
	return s.currentCoordinate.Simulation
}

// NextSimulationID returns the location ID that 'simulate' would move to from
// the current position, canonicalized (see NextQuantumID).
func (s *Entity) NextSimulationID() string {
	return universe.SimulationAxis.NextLevelID(s.currentLocation, s.currentCoordinate)
}

// NextObserverID returns the location ID that 'observe' would move to from
// the current position for the given observer, canonicalized (see
// NextQuantumID). Unlike the numeric axes, observer suffixes are always
// appended outermost/sequentially since perspective-nesting order is
// semantically meaningful.
func (s *Entity) NextObserverID(observerToken string) string {
	return universe.CanonicalIDWithObserver(s.currentLocation, observerToken)
}

// NextTimeID returns the location ID that 'time' would move to from the
// current position for the given timestamp token, canonicalized (see
// NextQuantumID).
func (s *Entity) NextTimeID(timeToken string) string {
	return universe.CanonicalIDWithTime(s.currentLocation, timeToken)
}
