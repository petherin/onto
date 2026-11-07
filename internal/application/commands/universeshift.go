package commands

import (
	"errors"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// Sentinel errors for UniverseCommand. Callers may use errors.Is for precise handling.
var (
	ErrAlreadyAtBaseUniverse = errors.New("already at base universe (Origin) — cannot go back further")
	ErrNoUniversePathBack    = errors.New("no universe path back from here")
)

// UniverseResult is the value returned by a successful UniverseCommand execution.
type UniverseResult struct {
	NextUniverse string
	Location     universe.LocationEntity
	Edges        []universe.EdgeVO
	History      []string
	Reversed     bool // true when shifting back to a lower universe level
}

// UniverseCommand moves the session to the next (or previous) bubble-universe
// branch of the current location, creating the branch if it does not yet exist.
type UniverseCommand struct {
	Universe *universe.Aggregate
	Session  *exploration.Entity
	Back     bool // if true, traverse the reverse universe edge instead of creating a new branch
}

// Execute runs the command: one level deeper, or one level back when Back is
// set (see moveAlongLevel).
func (c *UniverseCommand) Execute() (*UniverseResult, error) {
	m, err := moveAlongLevel(c.Universe, c.Session, universe.UniverseAxis, c.Back, ErrAlreadyAtBaseUniverse, ErrNoUniversePathBack)
	if err != nil {
		return nil, err
	}
	return &UniverseResult{
		NextUniverse: m.Coord.Universe,
		Location:     m.Location,
		Edges:        m.Edges,
		History:      m.History,
		Reversed:     m.Reversed,
	}, nil
}
