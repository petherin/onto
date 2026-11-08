package universe

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestLowerContextIDAndCoordinate(t *testing.T) {
	id, ok := LowerContextID("park-1-m1-u3-h1-c3-s1-q1", SimulationEntry)
	require.True(t, ok)
	// Canonical axis order is m, u, q, t, c, s — lowering simulation drops -s1.
	require.Equal(t, "park-1-m1-u3-q1-h1-c3", id)

	coord := CoordinateVO{
		Mathematics:  "M1",
		Universe:     "U3",
		HubbleVolume: "H1",
		Quantum:      "Q1",
		Consensus:    3,
		Simulation:   1,
	}
	lower, ok := LowerContextCoordinate(coord, SimulationEntry)
	require.True(t, ok)
	require.Equal(t, 0, lower.Simulation)
	require.Equal(t, 3, lower.Consensus)
	require.Equal(t, "Q1", lower.Quantum)
}

func TestEnsureLowerContextCreatesMissingReverse(t *testing.T) {
	u := NewAggregate()
	higher := LocationEntity{
		ID:   "park-1-s1",
		Name: "Park spur",
		Coordinate: CoordinateVO{
			Location:     "Park spur",
			Simulation:   1,
			Quantum:      "Q0",
			HubbleVolume: "Local",
			Universe:     "Origin",
			Mathematics:  "Classical",
		},
	}
	require.NoError(t, u.AddLocation(higher))

	dest, err := EnsureLowerContext(u, higher.ID, SimulationEntry)
	require.NoError(t, err)
	require.Equal(t, "park-1", dest)

	lower, ok := u.GetLocation(dest)
	require.True(t, ok)
	require.Equal(t, 0, lower.Coordinate.Simulation)

	// Reverse edge must exist so subsequent *back commands can traverse it.
	var found bool
	for _, e := range u.EdgesFrom(higher.ID) {
		if e.To == dest && e.Mode == SimulationEntry {
			found = true
			require.Equal(t, SimulationExitCost, e.Cost)
		}
	}
	require.True(t, found)
}

// Stepping back down an axis out of order must not leave names claiming the
// reality just left (the reported "Station (Q1) (H1)" in Q0 bug).
func TestStepBackOutOfOrderKeepsNamesTruthful(t *testing.T) {
	u := NewAggregate()
	base := DefaultCoordinateVO()
	stationCoord := base
	stationCoord.Location = "Station"
	require.NoError(t, u.AddLocation(LocationEntity{ID: "home", Name: "Home", Coordinate: base}))
	require.NoError(t, u.AddLocation(LocationEntity{ID: "station", Name: "Station", Coordinate: stationCoord}))
	require.NoError(t, u.AddEdge(EdgeVO{From: "home", To: "station", Mode: Walk, Distance: 1, Cost: 1}))
	require.NoError(t, u.AddEdge(EdgeVO{From: "station", To: "home", Mode: Walk, Distance: 1, Cost: 1}))

	q1 := QuantumAxis.WithLevel(base, 1)
	require.NoError(t, QuantumAxis.Branch(u, "home", base, "Home", "home-q1", q1))
	q1Home, _ := u.GetLocation("home-q1")
	h1 := HubbleAxis.WithLevel(q1, 1)
	require.NoError(t, HubbleAxis.Branch(u, "home-q1", q1, q1Home.Name, "home-q1-h1", h1))
	// Shift back along quantum while staying in H1: a Q0/H1 reality that has
	// never existed before is created from the Q1/H1 one.
	lowerID, err := EnsureLowerContext(u, "home-q1-h1", QuantumShift)
	require.NoError(t, err)
	for _, loc := range u.AllLocations() {
		require.Equal(t, BranchName(loc.Name, loc.Coordinate), loc.Name, "%s is named for its own reality", loc.ID)
	}
	lower, _ := u.GetLocation(lowerID)
	require.Equal(t, "Home (H1)", lower.Name)
}
