package facade_test

import (
	"testing"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func wayTo(ways []facade.WaySnapshot, command string) (facade.WaySnapshot, bool) {
	for _, w := range ways {
		if w.Command == command {
			return w, true
		}
	}
	return facade.WaySnapshot{}, false
}

// Every way on from home is offered, with the command that takes it, and a
// move not yet learned says so.
func TestWays_FromHome(t *testing.T) {
	a := rankApp(t, 0, &memWallet{})
	ways := a.Snapshot().Ways

	park, ok := wayTo(ways, "travel park")
	require.True(t, ok, "a gate to each neighbouring place")
	assert.Equal(t, "travel", park.Kind)
	assert.Equal(t, "Park", park.Label)
	assert.Equal(t, "park", park.To)
	assert.Empty(t, park.Barred)

	shift, ok := wayTo(ways, "shift")
	require.True(t, ok, "a rift for each reality move")
	assert.Equal(t, "reality", shift.Kind)
	assert.Equal(t, "quantum", shift.Mode)
	assert.NotEmpty(t, shift.Barred, "a move not learned is barred, and says why")

	observe, ok := wayTo(ways, "observe")
	require.True(t, ok)
	assert.True(t, observe.Ask, "seeing as another observer asks which")

	_, ok = wayTo(ways, "shift back")
	assert.False(t, ok, "no step back at home's own reality")
}

// Once a reality move is made, the step back is offered, and taking each
// way's command really moves.
func TestWays_StepBackAndTake(t *testing.T) {
	a := rankApp(t, 3, &memWallet{})
	shift, ok := wayTo(a.Snapshot().Ways, "shift")
	require.True(t, ok)
	require.Empty(t, shift.Barred, "a learned move is open")

	a.Execute(shift.Command)
	back, ok := wayTo(a.Snapshot().Ways, "shift back")
	require.True(t, ok)
	assert.Equal(t, "back", back.Kind)
	assert.Equal(t, "Q1", a.Snapshot().Quantum)

	a.Execute(back.Command)
	assert.Equal(t, "Q0", a.Snapshot().Quantum)
}
