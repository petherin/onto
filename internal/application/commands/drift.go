package commands

import (
	"errors"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// Sentinel errors for DriftCommand. Callers may use errors.Is for precise handling.
var (
	ErrAlreadyAtConsensus  = errors.New("already aligned with shared consensus — cannot align further")
	ErrNoConsensusPathBack = errors.New("no consensus path back from here")
)

// DriftResult is the value returned by a successful DriftCommand execution.
type DriftResult struct {
	Consensus int
	Location  universe.LocationEntity
	Edges     []universe.EdgeVO
	History   []string
	Reversed  bool
}

// DriftCommand moves the session into the next consensus divergence, or back
// one level when Back is true.
type DriftCommand struct {
	Universe *universe.Aggregate
	Session  *exploration.Entity
	Back     bool
}

// Execute runs the command: one level deeper, or one level back when Back is
// set (see moveAlongLevel).
func (c *DriftCommand) Execute() (*DriftResult, error) {
	m, err := moveAlongLevel(c.Universe, c.Session, universe.ConsensusAxis, c.Back, ErrAlreadyAtConsensus, ErrNoConsensusPathBack)
	if err != nil {
		return nil, err
	}
	return &DriftResult{
		Consensus: m.Coord.Consensus,
		Location:  m.Location,
		Edges:     m.Edges,
		History:   m.History,
		Reversed:  m.Reversed,
	}, nil
}
