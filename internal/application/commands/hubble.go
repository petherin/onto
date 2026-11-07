package commands

import (
	"errors"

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

// Execute runs the command: one level deeper, or one level back when Back is
// set (see moveAlongLevel).
func (c *HubbleCommand) Execute() (*HubbleResult, error) {
	m, err := moveAlongLevel(c.Universe, c.Session, universe.HubbleAxis, c.Back, ErrAlreadyAtBaseHubbleVolume, ErrNoHubblePathBack)
	if err != nil {
		return nil, err
	}
	return &HubbleResult{
		NextHubbleVolume: m.Coord.HubbleVolume,
		Location:         m.Location,
		Edges:            m.Edges,
		History:          m.History,
		Reversed:         m.Reversed,
	}, nil
}
