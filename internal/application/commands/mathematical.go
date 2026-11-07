package commands

import (
	"errors"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// Sentinel errors for MathematicalCommand. Callers may use errors.Is for precise handling.
var (
	ErrAlreadyAtBaseMathematics = errors.New("already at base mathematical structure (Classical) — cannot go back further")
	ErrNoMathematicsPathBack    = errors.New("no mathematical-structure path back from here")
)

// MathematicalResult is the value returned by a successful MathematicalCommand execution.
type MathematicalResult struct {
	NextMathematics string
	Location        universe.LocationEntity
	Edges           []universe.EdgeVO
	History         []string
	Reversed        bool // true when shifting back to a lower mathematical level
}

// MathematicalCommand moves the session to the next (or previous) mathematical
// structure of the current location, creating the branch if it does not yet exist.
type MathematicalCommand struct {
	Universe *universe.Aggregate
	Session  *exploration.Entity
	Back     bool // if true, traverse the reverse math edge instead of creating a new branch
}

// Execute runs the command: one level deeper, or one level back when Back is
// set (see moveAlongLevel).
func (c *MathematicalCommand) Execute() (*MathematicalResult, error) {
	m, err := moveAlongLevel(c.Universe, c.Session, universe.MathematicsAxis, c.Back, ErrAlreadyAtBaseMathematics, ErrNoMathematicsPathBack)
	if err != nil {
		return nil, err
	}
	return &MathematicalResult{
		NextMathematics: m.Coord.Mathematics,
		Location:        m.Location,
		Edges:           m.Edges,
		History:         m.History,
		Reversed:        m.Reversed,
	}, nil
}
