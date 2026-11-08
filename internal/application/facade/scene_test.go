package facade

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestLook_DescribesWhatIsDifferent adds the reality notes to look once you
// have left base reality, and leaves base reality's look as it was.
func TestLook_DescribesWhatIsDifferent(t *testing.T) {
	app := newGameApp(t)
	assert.NotContains(t, app.Look(), "What's different here")

	app.Execute("shift")

	look := app.Look()
	assert.Contains(t, look, "What's different here")
	assert.Contains(t, look, "quantum Q1: ")
}

// TestSnapshot_SceneAndPeeks carries the scene notes for the current place and
// a peek for every reality move.
func TestSnapshot_SceneAndPeeks(t *testing.T) {
	app := newGameApp(t)
	snap := app.Snapshot()
	assert.Empty(t, snap.Scene)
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
}
