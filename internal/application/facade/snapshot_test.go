package facade

import (
	"testing"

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
