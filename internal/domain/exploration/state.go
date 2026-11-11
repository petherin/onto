package exploration

import "github.com/petherin/onto/internal/domain/universe"

// State is everything an Entity holds, in a form that can be kept (as JSON)
// and restored: a saved game. Its fields mirror Entity's, which stay
// unexported so that play only changes them through the movement methods.
type State struct {
	Location       string                  `json:"location"`
	Coordinate     universe.CoordinateVO   `json:"coordinate"`
	Start          string                  `json:"start"`
	History        []string                `json:"history,omitempty"`
	Cost           float64                 `json:"cost"`
	Context        []ContextTransition     `json:"context,omitempty"`
	MaxEnergy      float64                 `json:"maxEnergy"`
	Energy         float64                 `json:"energy"`
	Regen          float64                 `json:"regen"`
	Targets        []universe.CoordinateVO `json:"targets,omitempty"`
	Finds          []string                `json:"finds,omitempty"`
	ObjectiveIndex int                     `json:"objectiveIndex"`
	ReachedCurrent bool                    `json:"reachedCurrent"`
	Won            bool                    `json:"won"`
	DebtOn         bool                    `json:"debtOn"`
	Debt           float64                 `json:"debt"`
	DebtRate       float64                 `json:"debtRate,omitempty"`
	StrainOn       bool                    `json:"strainOn,omitempty"`
}

// State returns everything the entity holds, to keep.
func (s *Entity) State() State {
	cp := s.Clone()
	return State{
		Location: cp.currentLocation, Coordinate: cp.currentCoordinate, Start: cp.startLocation,
		History: cp.travelHistory, Cost: cp.cumulativeCost, Context: cp.contextStack,
		MaxEnergy: cp.maxEnergy, Energy: cp.energy, Regen: cp.regenPerMove,
		Targets: append([]universe.CoordinateVO(nil), cp.targets...), Finds: cp.finds,
		ObjectiveIndex: cp.objectiveIndex, ReachedCurrent: cp.reachedCurrent, Won: cp.won,
		DebtOn: cp.debtOn, Debt: cp.debt, DebtRate: cp.debtRate, StrainOn: cp.strainOn,
	}
}

// FromState rebuilds an entity from what was kept.
func FromState(st State) *Entity {
	e := &Entity{
		currentLocation: st.Location, currentCoordinate: st.Coordinate, startLocation: st.Start,
		travelHistory: append([]string{}, st.History...), cumulativeCost: st.Cost,
		contextStack: append([]ContextTransition(nil), st.Context...),
		maxEnergy:    st.MaxEnergy, energy: st.Energy, regenPerMove: st.Regen,
		targets: append([]universe.CoordinateVO(nil), st.Targets...), finds: append([]string(nil), st.Finds...),
		objectiveIndex: st.ObjectiveIndex, reachedCurrent: st.ReachedCurrent, won: st.Won,
		debtOn: st.DebtOn, debt: st.Debt, debtRate: st.DebtRate, strainOn: st.StrainOn,
	}
	if len(e.finds) < len(e.targets) {
		e.finds = append(e.finds, make([]string, len(e.targets)-len(e.finds))...)
	}
	return e
}
