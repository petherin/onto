package universe

// TransitionCost returns the minimal reality-axis transition cost to move from
// one coordinate to another: the sum of each axis's StepCost. On a level axis
// that is the number of steps times the axis's per-step cost (the entry cost
// when descending deeper into a simulation, the exit cost when leaving); the
// observer and time axes are not numeric ladders, so a change of either costs a
// single flat shift. It covers every reality axis a quest objective can vary
// and be reached (quantum, Hubble volume, universe, mathematics, simulation,
// consensus, observer, time), so par is exact for objectives that differ only on
// those axes — the default quest, the ONTO_OBJECTIVES pool, and any custom
// reality objective. It does not itself account for physical travel between
// locations (that cost depends on the location graph and is added separately by
// the facade's par calculation), and the Meta axis has no transition command so
// an objective differing on it cannot be reached at all.
func TransitionCost(from, to CoordinateVO) float64 {
	total := 0.0
	for _, a := range idAxes {
		total += a.StepCost(from, to)
	}
	return total
}
