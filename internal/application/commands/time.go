package commands

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

var (
	// ErrInvalidTimeTarget reports an unparsable temporal destination.
	ErrInvalidTimeTarget = errors.New("time must be an RFC3339 timestamp")
	// ErrTimeUnchanged reports a transition to the current temporal coordinate.
	ErrTimeUnchanged = errors.New("already at that time")
)

// TimeResult is returned after moving to a temporal location.
type TimeResult struct {
	Time     time.Time
	Location universe.LocationEntity
	Edges    []universe.EdgeVO
	History  []string
}

// TimeCommand moves the session's temporal coordinate to the target timestamp.
// Time is a location, not a branch: the move behaves like physical travel
// (MoveTo, no context-stack entry) and successive time moves do not stack —
// each one simply re-anchors the session at the new temporal location.
type TimeCommand struct {
	Universe *universe.Aggregate
	Session  *exploration.Entity
	Target   string
}

// Execute moves the session to the requested temporal location.
func (c *TimeCommand) Execute() (*TimeResult, error) {
	target, err := time.Parse(time.RFC3339, strings.TrimSpace(c.Target))
	if err != nil {
		return nil, fmt.Errorf("%w: %s", ErrInvalidTimeTarget, c.Target)
	}
	target = target.UTC()
	if target.Equal(c.Session.Coordinate().Time) {
		return nil, ErrTimeUnchanged
	}
	destID := c.Session.NextTimeID(target.Format("20060102t150405z"))
	if err := universe.BranchTime(c.Universe, c.Session.Location(), c.Session.Coordinate(), locationName(c.Universe, c.Session.Location()), destID, target); err != nil {
		return nil, err
	}
	loc, _ := c.Universe.GetLocation(destID)
	return c.complete(loc)
}

func (c *TimeCommand) complete(loc universe.LocationEntity) (*TimeResult, error) {
	c.Session.MoveTo(loc, universe.TimeShiftCost)
	result := &TimeResult{Time: loc.Coordinate.Time, Location: loc, Edges: c.Universe.EdgesFrom(loc.ID), History: c.Session.History()}
	return result, nil
}
