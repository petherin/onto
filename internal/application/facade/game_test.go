package facade

import (
	"testing"

	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// gameRulesApp is a game with a small energy pool and the default quest, as
// the entry points configure it.
func gameRulesApp(t *testing.T) *App {
	t.Helper()
	home := universe.DefaultCoordinateVO()
	return newGameApp(t, WithEnergy(100, 5), WithTargets(DefaultQuestChain(home)...))
}

// TestGameOff_LiftsTheLimitsAndKeepsYourPlace: with game mode off, a move the
// energy pool could never cover is made, and there is no objective; the
// position and running cost stay as they were.
func TestGameOff_LiftsTheLimitsAndKeepsYourPlace(t *testing.T) {
	app := gameRulesApp(t)
	require.True(t, app.GameMode())
	app.Execute("travel station")
	assert.Contains(t, app.Execute("universe"), "Not enough energy", "the pool can't cover a universe hop")

	assert.Contains(t, app.Execute("game off"), "Game mode off")

	assert.False(t, app.GameMode())
	snap := app.Snapshot()
	assert.False(t, snap.HasEnergy)
	assert.False(t, snap.HasTarget)
	assert.Equal(t, "station", snap.Location)
	assert.Equal(t, 1.0, snap.CumulativeCost, "the walk out still counts")
	assert.NotContains(t, app.Execute("universe"), "Not enough energy")
	assert.Equal(t, "U1", app.Snapshot().Universe)
	assert.Contains(t, app.Execute("game off"), "already off")
}

// TestGameOn_StartsAFreshGameHere: turning game mode back on gives a full
// pool and the quest from the start, wherever you are.
func TestGameOn_StartsAFreshGameHere(t *testing.T) {
	app := gameRulesApp(t)
	app.Execute("game off")
	app.Execute("shift")

	out := app.Execute("game on")

	assert.Contains(t, out, "Game mode on: 100 energy, objectives: ")
	snap := app.Snapshot()
	assert.True(t, snap.HasEnergy)
	assert.Equal(t, 100.0, snap.RemainingEnergy)
	assert.Equal(t, 2, snap.ObjectiveCount)
	assert.Equal(t, 0, snap.ObjectivesDone)
	assert.Equal(t, "Q1", snap.Quantum, "you stay where you are")
	assert.Contains(t, app.Execute("game on"), "already on")
}

// TestGameOn_WithoutConfiguredRulesUsesTheStandardGame: an app started with
// game mode off (ONTO_GAME=0) still gets a game when it is turned on.
func TestGameOn_WithoutConfiguredRulesUsesTheStandardGame(t *testing.T) {
	app := newGameApp(t)
	require.False(t, app.GameMode())

	app.Execute("game on")

	snap := app.Snapshot()
	assert.True(t, app.GameMode())
	assert.Equal(t, DefaultEnergyMax, snap.EnergyMax)
	assert.Equal(t, DefaultRegenPerMove, snap.RegenPerMove)
	assert.Equal(t, 2, snap.ObjectiveCount)
}

// TestGameMode_SurvivesAReset: a map reset keeps the current choice.
func TestGameMode_SurvivesAReset(t *testing.T) {
	app := gameRulesApp(t)
	app.Execute("game off")
	app.Reset()
	assert.False(t, app.GameMode())
	assert.False(t, app.Snapshot().HasEnergy)

	app.Execute("game on")
	app.Reset()
	assert.True(t, app.GameMode())
	assert.Equal(t, 100.0, app.Snapshot().RemainingEnergy)
}

// TestGameCommand: 'game' says which mode is on; anything but on or off is
// a usage error.
func TestGameCommand(t *testing.T) {
	app := gameRulesApp(t)
	assert.Contains(t, app.Execute("game"), "Game mode is on")
	assert.Contains(t, app.Execute("game maybe"), "Usage: game [on|off]")
	app.Execute("game OFF")
	assert.Contains(t, app.Execute("game"), "Game mode is off")
}
