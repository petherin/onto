package facade

import (
	"testing"

	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestSnapshot_SceneAndPeeks carries the scene notes for the current place and
// a peek for every reality move.
func TestSnapshot_SceneAndPeeks(t *testing.T) {
	app := newGameApp(t)
	snap := app.Snapshot()
	assert.Empty(t, snap.Scene)
	home := snap.Place
	assert.Equal(t, snap.Location, home, "in base reality the place is the location")
	require.Len(t, snap.Peeks, 8)
	for _, mode := range []string{"quantum", "hubble", "universe", "math", "simulation", "consensus", "observer", "time"} {
		assert.NotEmpty(t, snap.Peeks[mode], mode)
	}

	quantumPeek := snap.Peeks["quantum"]
	app.Execute("shift")
	snap = app.Snapshot()
	require.Len(t, snap.Scene, 1)
	assert.Equal(t, "quantum", snap.Scene[0].Mode)
	assert.Equal(t, "quantum Q1", snap.Scene[0].Label)
	assert.Contains(t, snap.Scene[0].Text, quantumPeek, "the peek before the shift is what you find after it")
	assert.Len(t, snap.Scene[0].Visuals, 1, "one visual for the one quantum change")
	assert.NotEqual(t, home, snap.Location, "the shift moved to a branch of the place")
	assert.Equal(t, home, snap.Place, "the place is the same physical place")
}

// TestSnapshot_GoalPointsTheWay: the goal is the objective's waypoint, then
// home once it is reached, and gone once the game is won or with no game.
func TestSnapshot_GoalPointsTheWay(t *testing.T) {
	home := universe.DefaultCoordinateVO()
	app := newGameApp(t, WithEnergy(1000, 5), WithTargets(DefaultQuestChain(home)[0]))

	g := app.Snapshot().Goal
	require.NotNil(t, g)
	assert.Equal(t, "Q2", g.Quantum)
	assert.False(t, g.Home)
	assert.Equal(t, "0001-01-01T00:00:00Z", g.Time, "the zero time, as the session writes it")

	app.Execute("shift")
	app.Execute("shift")
	g = app.Snapshot().Goal
	require.True(t, app.Snapshot().ReachedTarget)
	require.NotNil(t, g)
	assert.True(t, g.Home)
	assert.Equal(t, "Q0", g.Quantum, "now head home")

	app.Execute("shift back")
	app.Execute("shift back")
	require.True(t, app.Snapshot().Won)
	assert.Nil(t, app.Snapshot().Goal, "nothing left to head for")

	assert.Nil(t, newGameApp(t).Snapshot().Goal, "no game, no goal")
}
