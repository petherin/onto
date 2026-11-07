package commands

import (
	"errors"
	"fmt"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// Sentinel errors for HubbleCommand. Callers may use errors.Is for precise handling.
var (
	ErrAlreadyAtBaseHubbleVolume = errors.New("already in our local Hubble volume — cannot go back further")
	ErrNoHubblePathBack          = errors.New("no path back to the previous Hubble volume from here")
)

// HubbleResult is the value returned by a successful HubbleCommand execution.
type HubbleResult struct {
	NextHubbleVolume string
	Location         universe.LocationEntity
	Edges            []universe.EdgeVO
	History          []string
	Reversed         bool // true when returning to a nearer Hubble volume
}

// HubbleCommand moves the session to the next (or previous) Hubble volume of
// the current location, creating the branch if it does not yet exist.
type HubbleCommand struct {
	Universe *universe.Aggregate
	Session  *exploration.Entity
	Back     bool // if true, traverse the reverse Hubble-volume edge instead of creating a new branch
}

// Execute runs the command. It delegates to hubbleForward or hubbleBack depending
// on the Back flag.
func (c *HubbleCommand) Execute() (*HubbleResult, error) {
	if c.Back {
		return c.hubbleBack()
	}
	return c.hubbleForward()
}

func (c *HubbleCommand) hubbleForward() (*HubbleResult, error) {
	nextH := fmt.Sprintf("H%d", c.Session.HubbleVolumeLevel()+1)
	destID := c.Session.NextHubbleVolumeID()
	currentName := locationName(c.Universe, c.Session.Location())
	if err := universe.BranchHubbleVolume(c.Universe, c.Session.Location(), c.Session.Coordinate(), currentName, destID, nextH); err != nil {
		return nil, err
	}
	return c.completeHubble(destID, nextH, false)
}

func (c *HubbleCommand) hubbleBack() (*HubbleResult, error) {
	if c.Session.HubbleVolumeLevel() == 0 {
		return nil, ErrAlreadyAtBaseHubbleVolume
	}

	destID, err := universe.EnsureLowerContext(c.Universe, c.Session.Location(), universe.HubbleShift)
	if err != nil {
		return nil, ErrNoHubblePathBack
	}
	dest, ok := c.Universe.GetLocation(destID)
	if !ok {
		return nil, ErrNoHubblePathBack
	}
	return c.completeHubble(dest.ID, dest.Coordinate.HubbleVolume, true)
}

func (c *HubbleCommand) completeHubble(destID, hubble string, reversed bool) (*HubbleResult, error) {
	loc, _ := c.Universe.GetLocation(destID)
	c.Session.TransitionTo(loc, universe.HubbleShiftCost, universe.HubbleShift, reversed)

	result := &HubbleResult{
		NextHubbleVolume: hubble,
		Location:         loc,
		Edges:            c.Universe.EdgesFrom(destID),
		History:          c.Session.History(),
		Reversed:         reversed,
	}
	return result, nil
}
