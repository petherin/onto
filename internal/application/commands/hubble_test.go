package commands_test

import (
	"testing"

	"github.com/petherin/onto/internal/application/commands"
	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/petherin/onto/internal/mocks"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newHubbleFixture() (*universe.Aggregate, *exploration.Entity) {
	u := mocks.NewTestUniverse()
	loc, _ := u.GetLocation("home")
	sess := exploration.NewEntity("home", loc.Coordinate)
	return u, sess
}

func TestHubbleCommand_CreatesNewHubbleVolumeLocation(t *testing.T) {
	u, sess := newHubbleFixture()

	cmd := &commands.HubbleCommand{Universe: u, Session: sess}
	result, err := cmd.Execute()

	require.NoError(t, err)
	assert.Equal(t, "H1", result.NextHubbleVolume)
	assert.Equal(t, "home-h1", result.Location.ID)

	_, exists := u.GetLocation("home-h1")
	assert.True(t, exists, "new Hubble-volume location should be added to universe")
}

func TestHubbleCommand_AddsHubbleVolumeEdgesBothWays(t *testing.T) {
	u, sess := newHubbleFixture()

	cmd := &commands.HubbleCommand{Universe: u, Session: sess}
	_, err := cmd.Execute()
	require.NoError(t, err)

	// forward edge: home → home-h1
	found := false
	for _, e := range u.EdgesFrom("home") {
		if e.To == "home-h1" && e.Mode == universe.HubbleShift {
			found = true
			break
		}
	}
	assert.True(t, found, "expected forward Hubble-volume edge from home to home-h1")

	// reverse edge: home-h1 → home
	found = false
	for _, e := range u.EdgesFrom("home-h1") {
		if e.To == "home" && e.Mode == universe.HubbleShift {
			found = true
			break
		}
	}
	assert.True(t, found, "expected reverse Hubble-volume edge from home-h1 to home")
}

func TestHubbleCommand_HubblesToExistingHubbleVolumeLocation(t *testing.T) {
	u, sess := newHubbleFixture()

	// pre-populate H1 location
	t1Coord := universe.DefaultCoordinateVO()
	t1Coord.HubbleVolume = "H1"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-h1", Name: "Home (H1)", Coordinate: t1Coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "home-h1", Mode: universe.HubbleShift, Cost: universe.HubbleShiftCost}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home-h1", To: "home", Mode: universe.HubbleShift, Cost: universe.HubbleShiftCost}))

	initialEdgeCount := len(u.EdgesFrom("home"))
	cmd := &commands.HubbleCommand{Universe: u, Session: sess}
	result, err := cmd.Execute()

	require.NoError(t, err)
	assert.Equal(t, "home-h1", result.Location.ID)
	assert.Equal(t, initialEdgeCount, len(u.EdgesFrom("home")), "no new edges expected when location already exists")
}

func TestHubbleCommand_HubbleVolumeIncrements(t *testing.T) {
	u, _ := newHubbleFixture()

	// simulate already being in H1
	t1Coord := universe.DefaultCoordinateVO()
	t1Coord.HubbleVolume = "H1"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-h1", Name: "Home (H1)", Coordinate: t1Coord}))
	sess := exploration.NewEntity("home-h1", t1Coord)

	cmd := &commands.HubbleCommand{Universe: u, Session: sess}
	result, err := cmd.Execute()

	require.NoError(t, err)
	assert.Equal(t, "H2", result.NextHubbleVolume)
	assert.Equal(t, "home-h2", result.Location.ID)
}

func TestHubbleCommand_UpdatesSession(t *testing.T) {
	u, sess := newHubbleFixture()

	cmd := &commands.HubbleCommand{Universe: u, Session: sess}
	_, err := cmd.Execute()

	require.NoError(t, err)
	assert.Equal(t, "home-h1", sess.Location())
	assert.Contains(t, sess.History(), "home -> home-h1 (Hubble volume shift)")
}

// ── Hubble back ────────────────────────────────────────────────────────────────

func TestHubbleBack_ReturnsToLowerBranch(t *testing.T) {
	u, _ := newHubbleFixture()

	// Place session in H1
	t1Coord := universe.DefaultCoordinateVO()
	t1Coord.HubbleVolume = "H1"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-h1", Name: "Home (H1)", Coordinate: t1Coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home-h1", To: "home", Mode: universe.HubbleShift, Cost: universe.HubbleShiftCost}))
	sess := exploration.NewEntity("home-h1", t1Coord)

	cmd := &commands.HubbleCommand{Universe: u, Session: sess, Back: true}
	result, err := cmd.Execute()

	require.NoError(t, err)
	assert.Equal(t, "home", result.Location.ID)
	assert.Equal(t, "Local", result.NextHubbleVolume)
	assert.True(t, result.Reversed)
	assert.Equal(t, "home", sess.Location())
}

func TestHubbleBack_AtBaseLevel_ReturnsError(t *testing.T) {
	u, sess := newHubbleFixture()

	cmd := &commands.HubbleCommand{Universe: u, Session: sess, Back: true}
	_, err := cmd.Execute()

	require.ErrorIs(t, err, commands.ErrAlreadyAtBaseHubbleVolume)
}

func TestHubbleBack_NoReverseEdge_BackfillsPath(t *testing.T) {
	u, _ := newHubbleFixture()

	// H1 session but no reverse Hubble-volume edge — EnsureLowerContext reconstructs it.
	t1Coord := universe.DefaultCoordinateVO()
	t1Coord.HubbleVolume = "H1"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-h1", Name: "Home (H1)", Coordinate: t1Coord}))
	sess := exploration.NewEntity("home-h1", t1Coord)

	cmd := &commands.HubbleCommand{Universe: u, Session: sess, Back: true}
	result, err := cmd.Execute()

	require.NoError(t, err)
	require.Equal(t, "home", result.Location.ID)
	require.Equal(t, "Local", result.NextHubbleVolume)
	require.True(t, result.Reversed)
}
