package commands

import (
	"errors"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// Sentinel errors for SimulateCommand. Callers may use errors.Is for precise handling.
var (
	ErrAlreadyAtBaseReality = errors.New("already in base reality (simulation depth 0) — cannot exit further")
	ErrNoSimulationPathBack = errors.New("no simulation exit path from here")
)

// SimulateResult is the value returned by a successful SimulateCommand execution.
type SimulateResult struct {
	Simulation int
	Location   universe.LocationEntity
	Edges      []universe.EdgeVO
	History    []string
	Reversed   bool // true when exiting to a shallower simulation depth
}

// SimulateCommand moves the session one simulation layer deeper, or back out
// when Back is true, creating the branch if it does not yet exist.
type SimulateCommand struct {
	Universe *universe.Aggregate
	Session  *exploration.Entity
	Back     bool
}

// Execute runs the command: one level deeper, or one level back when Back is
// set (see moveAlongLevel).
func (c *SimulateCommand) Execute() (*SimulateResult, error) {
	m, err := moveAlongLevel(c.Universe, c.Session, universe.SimulationAxis, c.Back, ErrAlreadyAtBaseReality, ErrNoSimulationPathBack)
	if err != nil {
		return nil, err
	}
	return &SimulateResult{
		Simulation: m.Coord.Simulation,
		Location:   m.Location,
		Edges:      m.Edges,
		History:    m.History,
		Reversed:   m.Reversed,
	}, nil
}
