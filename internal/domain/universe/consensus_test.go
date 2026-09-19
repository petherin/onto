package universe_test

import (
	"testing"

	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBranchConsensus_CreatesLocationWithCorrectLevel(t *testing.T) {
	u, coord := newBaseUniverse(t)

	require.NoError(t, universe.BranchConsensus(u, "home", coord, "Home", "home-c1", 1))

	loc, ok := u.GetLocation("home-c1")
	require.True(t, ok)
	assert.Equal(t, 1, loc.Coordinate.Consensus)
	assert.Equal(t, "Home (consensus 1)", loc.Name)
}

func TestBranchConsensus_RepeatedMovesReplaceLabel(t *testing.T) {
	u, coord := newBaseUniverse(t)

	require.NoError(t, universe.BranchConsensus(u, "home", coord, "Home", "home-c1", 1))
	c1, ok := u.GetLocation("home-c1")
	require.True(t, ok)
	require.NoError(t, universe.BranchConsensus(u, "home-c1", c1.Coordinate, c1.Name, "home-c2", 2))

	loc, ok := u.GetLocation("home-c2")
	require.True(t, ok)
	assert.Equal(t, "Home (consensus 2)", loc.Name)
}

func TestBranchConsensus_AddsBidirectionalConsensusEdges(t *testing.T) {
	u, coord := newBaseUniverse(t)

	require.NoError(t, universe.BranchConsensus(u, "home", coord, "Home", "home-c1", 1))

	assert.True(t, edgeTo(u.EdgesFrom("home"), "home-c1", universe.ConsensusShift))
	assert.True(t, edgeTo(u.EdgesFrom("home-c1"), "home", universe.ConsensusShift))
}

func TestBranchConsensus_MirrorsOnlyPhysicalEdges(t *testing.T) {
	u, coord := newBaseUniverse(t)
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station", Coordinate: coord}))
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "other", Coordinate: coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "station", Mode: universe.Walk, Distance: 1.5, Cost: 1}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "other", Mode: universe.ConsensusShift}))

	require.NoError(t, universe.BranchConsensus(u, "home", coord, "Home", "home-c1", 1))

	assert.True(t, edgeTo(u.EdgesFrom("home-c1"), "station-c1", universe.Walk))
	assert.False(t, edgeTo(u.EdgesFrom("home-c1"), "other", universe.ConsensusShift))

	station, ok := u.GetLocation("station-c1")
	require.True(t, ok)
	assert.Equal(t, 1, station.Coordinate.Consensus)
}

func TestBranchConsensus_IsIdempotent(t *testing.T) {
	u, coord := newBaseUniverse(t)

	require.NoError(t, universe.BranchConsensus(u, "home", coord, "Home", "home-c1", 1))
	require.NoError(t, universe.BranchConsensus(u, "home", coord, "Home", "home-c1", 1))

	assert.Len(t, u.AllLocations(), 2)
}

func TestBranchConsensus_AddsAlignmentAtCopiedLocations(t *testing.T) {
	u, coord := newBaseUniverse(t)
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station", Coordinate: coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "station", Mode: universe.Walk}))

	require.NoError(t, universe.BranchConsensus(u, "home", coord, "Home", "home-c1", 1))

	assert.True(t, edgeTo(u.EdgesFrom("station-c1"), "station", universe.ConsensusShift))
}

func TestBranchConsensus_CopiedLocationsHavePhysicalAndContextualReturns(t *testing.T) {
	u, coord := newBaseUniverse(t)
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station", Coordinate: coord}))
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "park", Coordinate: coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "station", Mode: universe.Walk, Cost: 1}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "park", Mode: universe.Walk, Cost: 1}))

	require.NoError(t, universe.BranchConsensus(u, "home", coord, "Home", "home-c1", 1))

	branchHome, _ := u.GetLocation("home-c1")
	for _, id := range []string{"station-c1", "park-c1"} {
		loc, ok := u.GetLocation(id)
		require.True(t, ok)
		assert.True(t, branchHome.Coordinate.SamePhysicalReality(loc.Coordinate))
		assert.True(t, edgeTo(u.EdgesFrom(id), "home-c1", universe.Walk))
		baseID := id[:len(id)-len("-c1")]
		assert.True(t, edgeTo(u.EdgesFrom(id), baseID, universe.ConsensusShift))
	}
}
