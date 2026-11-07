package cli

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestPrompt_AtHome(t *testing.T) {
	app := newTestApp(t)
	// Default start: all standard defaults — ShortAddress omits Planet/Country/Region.
	assert.Equal(t, "[Leeds/Home] > ", app.Prompt())
}

func TestPrompt_AfterTravelToStation(t *testing.T) {
	app := newTestApp(t)
	app.Execute("travel station")

	assert.Equal(t, "[Leeds/Station] > ", app.Prompt())
}

func TestPrompt_AfterQuantumShift(t *testing.T) {
	app := newTestApp(t)
	app.Execute("shift")

	// Q1 is non-default; appears before spatial segments.
	assert.Equal(t, "[Q1/Leeds/Home] > ", app.Prompt())
}

func TestPrompt_AfterHubbleVolumeHubble(t *testing.T) {
	app := newTestApp(t)
	app.Execute("hubble")

	// H1 is non-default; appears before spatial segments.
	assert.Equal(t, "[H1/Leeds/Home] > ", app.Prompt())
}

func TestPrompt_AfterQuantumShiftAndHubbleVolumeHubble(t *testing.T) {
	app := newTestApp(t)
	app.Execute("shift")
	app.Execute("hubble")

	// Hubble volume moves preserve the current quantum branch.
	assert.Equal(t, "[H1/Q1/Leeds/Home] > ", app.Prompt())
}

func TestPrompt_AfterTravelThenShiftThenHubble(t *testing.T) {
	app := newTestApp(t)
	app.Execute("travel station")
	app.Execute("shift")
	app.Execute("hubble")

	// Hubble volume moves preserve the current quantum branch.
	assert.Equal(t, "[H1/Q1/Leeds/Station] > ", app.Prompt())
}

func TestPrompt_ShiftBackResetsQuantum(t *testing.T) {
	app := newTestApp(t)
	app.Execute("shift")
	app.Execute("shift back")

	// Back at Q0 — no exotic axes in prompt.
	assert.Equal(t, "[Leeds/Home] > ", app.Prompt())
}

func TestPrompt_HubbleBackResetsHubbleVolume(t *testing.T) {
	app := newTestApp(t)
	app.Execute("hubble")
	app.Execute("hubble back")

	// Back at Local — no exotic axes in prompt.
	assert.Equal(t, "[Leeds/Home] > ", app.Prompt())
}

func TestPrompt_WhereShowsFullCoordinateAfterShiftBack(t *testing.T) {
	app := newTestApp(t)
	app.Execute("travel station")
	app.Execute("shift")
	app.Execute("shift back")

	// After shift back to station, where must show all fields populated.
	output := app.Execute("where")
	assert.Contains(t, output, "Earth")
	assert.Contains(t, output, "United Kingdom")
	assert.Contains(t, output, "Leeds")
	assert.Contains(t, output, "Station")
}

func TestPrompt_WhereShowsFullCoordinateAfterHubbleBack(t *testing.T) {
	app := newTestApp(t)
	app.Execute("travel station")
	app.Execute("hubble")
	app.Execute("hubble back")

	output := app.Execute("where")
	assert.Contains(t, output, "Earth")
	assert.Contains(t, output, "United Kingdom")
	assert.Contains(t, output, "Leeds")
	assert.Contains(t, output, "Station")
}
