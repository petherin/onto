package universe_test

import (
	"testing"
	"time"

	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBranchTime_CreatesContextualPhysicalMap(t *testing.T) {
	u, coord := newBaseUniverse(t)
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station", Coordinate: coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "station", Mode: universe.Walk, Cost: 1}))
	target := time.Date(2042, 1, 2, 3, 4, 5, 0, time.UTC)

	require.NoError(t, universe.BranchTime(u, "home", coord, "Home", "home-at-20420102t030405z", target))

	home, ok := u.GetLocation("home-at-20420102t030405z")
	require.True(t, ok)
	assert.Equal(t, target, home.Coordinate.Time)
	assert.True(t, edgeTo(u.EdgesFrom("home-at-20420102t030405z"), "station-at-20420102t030405z", universe.Walk))
	assert.True(t, edgeTo(u.EdgesFrom("station-at-20420102t030405z"), "station", universe.TimeShift))
}

func TestBranchTime_RepeatedMovesReplaceLabel(t *testing.T) {
	u, coord := newBaseUniverse(t)
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station", Name: "Station", Coordinate: coord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "station", Mode: universe.Walk, Cost: 1}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "station", To: "home", Mode: universe.Walk, Cost: 1}))

	targets := []time.Time{
		time.Date(2042, 1, 2, 3, 4, 5, 0, time.UTC),
		time.Date(2043, 5, 6, 7, 8, 9, 0, time.UTC),
		time.Date(2044, 6, 7, 8, 9, 10, 0, time.UTC),
	}
	ids := []string{"home-at-20420102t030405z", "home-at-20430506t070809z", "home-at-20440607t080910z"}
	fromID := "home"
	for i, target := range targets {
		from, ok := u.GetLocation(fromID)
		require.True(t, ok)
		require.NoError(t, universe.BranchTime(u, fromID, from.Coordinate, from.Name, ids[i], target))
		fromID = ids[i]
	}

	home, ok := u.GetLocation("home-at-20440607t080910z")
	require.True(t, ok)
	assert.Equal(t, "Home (2044-06-07T08:09:10Z)", home.Name)
	station, ok := u.GetLocation("station-at-20440607t080910z")
	require.True(t, ok)
	assert.Equal(t, "Station (2044-06-07T08:09:10Z)", station.Name)
}

func TestBranchTime_PreservesOtherAxisLabels(t *testing.T) {
	u, coord := newBaseUniverse(t)
	require.NoError(t, universe.BranchQuantum(u, "home", coord, "Home", "home-q1", "Q1"))
	q1, ok := u.GetLocation("home-q1")
	require.True(t, ok)

	target := time.Date(2042, 1, 2, 3, 4, 5, 0, time.UTC)
	require.NoError(t, universe.BranchTime(u, "home-q1", q1.Coordinate, q1.Name, "home-q1-at-20420102t030405z", target))

	loc, ok := u.GetLocation("home-q1-at-20420102t030405z")
	require.True(t, ok)
	assert.Equal(t, "Home (Q1) (2042-01-02T03:04:05Z)", loc.Name)
}
