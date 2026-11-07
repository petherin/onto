package universe_test

import (
	"testing"

	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBranchHubbleVolume_CreatesLocationWithCorrectHubbleVolume(t *testing.T) {
	u, coord := newBaseUniverse(t)

	require.NoError(t, universe.BranchHubbleVolume(u, "home", coord, "Home", "home-h1", "H1"))

	loc, ok := u.GetLocation("home-h1")
	require.True(t, ok)
	assert.Equal(t, "H1", loc.Coordinate.HubbleVolume)
	assert.Equal(t, "Home (H1)", loc.Name)
}

func TestBranchHubbleVolume_PreservesQuantumBranch(t *testing.T) {
	u, coord := newBaseUniverse(t)
	coord.Quantum = "Q2" // pretend we branched from a non-base quantum state

	require.NoError(t, universe.BranchHubbleVolume(u, "home", coord, "Home", "home-h1", "H1"))

	loc, _ := u.GetLocation("home-h1")
	assert.Equal(t, "Q2", loc.Coordinate.Quantum,
		"entering a new Hubble volume preserves the current quantum branch")
}

func TestBranchHubbleVolume_AddsBidirectionalHubbleVolumeEdges(t *testing.T) {
	u, coord := newBaseUniverse(t)

	require.NoError(t, universe.BranchHubbleVolume(u, "home", coord, "Home", "home-h1", "H1"))

	assert.True(t, edgeTo(u.EdgesFrom("home"), "home-h1", universe.HubbleShift),
		"source should have forward Hubble-volume edge")
	assert.True(t, edgeTo(u.EdgesFrom("home-h1"), "home", universe.HubbleShift),
		"branch should have reverse Hubble-volume edge")
}

func TestBranchHubbleVolume_MirrorsPhysicalEdges(t *testing.T) {
	u, coord := newBaseUniverse(t)
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station", Coordinate: coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "station", Mode: universe.Walk, Distance: 1.5, Cost: 1}))

	require.NoError(t, universe.BranchHubbleVolume(u, "home", coord, "Home", "home-h1", "H1"))

	assert.True(t, edgeTo(u.EdgesFrom("home-h1"), "station-h1", universe.Walk),
		"the new Hubble volume should inherit physical walk to station")

	station, ok := u.GetLocation("station-h1")
	require.True(t, ok)
	assert.Equal(t, "H1", station.Coordinate.HubbleVolume)
}

func TestBranchHubbleVolume_DoesNotMirrorHubbleVolumeEdges(t *testing.T) {
	u, coord := newBaseUniverse(t)
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "other-tl", Coordinate: coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "other-tl", Mode: universe.HubbleShift}))

	require.NoError(t, universe.BranchHubbleVolume(u, "home", coord, "Home", "home-h1", "H1"))

	for _, e := range u.EdgesFrom("home-h1") {
		assert.NotEqual(t, "other-tl", e.To, "non-physical edges must not be mirrored")
	}
}

func TestBranchHubbleVolume_Idempotent(t *testing.T) {
	u, coord := newBaseUniverse(t)

	require.NoError(t, universe.BranchHubbleVolume(u, "home", coord, "Home", "home-h1", "H1"))
	require.NoError(t, universe.BranchHubbleVolume(u, "home", coord, "Home", "home-h1", "H1"))

	assert.Len(t, u.AllLocations(), 2)
}

func TestBranchHubbleVolume_PreservesOtherCoordinateFields(t *testing.T) {
	u, coord := newBaseUniverse(t)

	require.NoError(t, universe.BranchHubbleVolume(u, "home", coord, "Home", "home-h1", "H1"))

	loc, _ := u.GetLocation("home-h1")
	assert.Equal(t, coord.Planet, loc.Coordinate.Planet)
	assert.Equal(t, coord.City, loc.Coordinate.City)
}
