package commands

import (
	"errors"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// Sentinel errors for ShiftCommand. Callers may use errors.Is for precise handling.
var (
	ErrAlreadyAtBaseQuantum = errors.New("already at base quantum level (Q0) — cannot shift back further")
	ErrNoQuantumPathBack    = errors.New("no quantum path back from here")
)

// ShiftResult is the value returned by a successful ShiftCommand execution.
type ShiftResult struct {
	NextQuantum string
	Location    universe.LocationEntity
	Edges       []universe.EdgeVO
	History     []string
	Reversed    bool // true when shifting back to a lower quantum level
}

// ShiftCommand moves the session to the next (or previous) quantum branch of
// the current location, creating the branch if it does not yet exist.
type ShiftCommand struct {
	Universe *universe.Aggregate
	Session  *exploration.Entity
	Back     bool // if true, traverse the reverse quantum edge instead of creating a new branch
}

// Execute runs the command: one level deeper, or one level back when Back is
// set (see moveAlongLevel).
func (c *ShiftCommand) Execute() (*ShiftResult, error) {
	m, err := moveAlongLevel(c.Universe, c.Session, universe.QuantumAxis, c.Back, ErrAlreadyAtBaseQuantum, ErrNoQuantumPathBack)
	if err != nil {
		return nil, err
	}
	return &ShiftResult{
		NextQuantum: m.Coord.Quantum,
		Location:    m.Location,
		Edges:       m.Edges,
		History:     m.History,
		Reversed:    m.Reversed,
	}, nil
}
