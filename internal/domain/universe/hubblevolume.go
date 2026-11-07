package universe

import "fmt"

// BranchHubbleVolume creates the same place in a new, more distant Hubble
// volume (Tegmark Level I) from the given location, including a
// coordinate-matched physical subgraph.
//
// Unlike BranchQuantum, BranchUniverse, and BranchMathematics, this is not a
// different kind of reality: another Hubble volume is an ordinary, unfathomably
// distant region of our own universe, with the same physics but different
// initial conditions, so its matter is arranged differently and its history
// has run differently. Far enough away there are regions with this location's
// geography. It lies beyond our cosmic horizon, so no speed closes the gap
// (and in reality nothing can); the game grants the trip as a dedicated move
// rather than an extension of travel.
func BranchHubbleVolume(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID, nextH string) error {
	destCoord := fromCoord
	destCoord.HubbleVolume = nextH
	return BranchContextual(u, fromID, destCoord, fromName, destID,
		fmt.Sprintf("A distant Hubble volume where a place like %s exists too: the same physics, but different initial conditions gave it a different history — the differences may be subtle or catastrophic.", fromName),
		ContextualTransitionSpec{
			Mode:               HubbleShift,
			Cost:               HubbleShiftCost,
			Label:              nextH,
			ForwardDescription: fmt.Sprintf("Hubble volume shift to %s", nextH),
			ReverseDescription: fmt.Sprintf("Hubble volume shift back to %s", fromCoord.HubbleVolume),
		},
	)
}
