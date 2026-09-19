package universe

import (
	"fmt"
	"time"
)

// BranchTime materializes the temporal location at target, including a
// coordinate-matched physical subgraph. Time is a location, not a branch:
// moves re-anchor to the new timestamp and do not stack, so the destination
// ID overwrites (rather than appends) the time axis.
func BranchTime(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID string, target time.Time) error {
	destCoord := fromCoord
	destCoord.Time = target.UTC()
	return BranchContextual(u, fromID, destCoord, fromName, destID,
		fmt.Sprintf("The same reality at %s.", target.UTC().Format(time.RFC3339)),
		ContextualTransitionSpec{
			Mode:               TimeShift,
			Cost:               TimeShiftCost,
			Label:              target.UTC().Format(time.RFC3339),
			ForwardDescription: fmt.Sprintf("Time shift to %s", target.UTC().Format(time.RFC3339)),
			ReverseDescription: fmt.Sprintf("Time shift back to %s", fromCoord.Time.UTC().Format(time.RFC3339)),
		},
	)
}
