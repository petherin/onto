package universe_test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/petherin/onto/internal/domain/universe"
)

func coordWith(mod func(*universe.CoordinateVO)) universe.CoordinateVO {
	c := universe.DefaultCoordinateVO()
	mod(&c)
	return c
}

func TestBranchName(t *testing.T) {
	when := time.Date(2042, 1, 2, 3, 4, 5, 0, time.UTC)
	tests := []struct {
		name  string
		in    string
		coord universe.CoordinateVO
		want  string
	}{
		{"base place stays bare", "Station", universe.DefaultCoordinateVO(), "Station"},
		{"adds the shell for a new axis", "Station", coordWith(func(c *universe.CoordinateVO) { c.Quantum = "Q1" }), "Station (Q1)"},
		{"replaces a moved axis in place", "Station (Q1) (H1)", coordWith(func(c *universe.CoordinateVO) { c.Quantum = "Q2"; c.HubbleVolume = "H1" }), "Station (H1) (Q2)"},
		{"drops a shell stepped back to base, even mid-name", "Station (Q1) (H1) (consensus 1)", coordWith(func(c *universe.CoordinateVO) { c.HubbleVolume = "H1"; c.Consensus = 1 }), "Station (H1) (consensus 1)"},
		{"drops a stale consensus shell", "Station (Q1) (H1) (consensus 1) (observer Bat)", coordWith(func(c *universe.CoordinateVO) { c.HubbleVolume = "H1"; c.Observer = "Bat" }), "Station (H1) (observer Bat)"},
		{"never shows two universes", "Home (U1) (H1) (M1) (U2) (Q1)", coordWith(func(c *universe.CoordinateVO) {
			c.Universe = "U2"
			c.HubbleVolume = "H1"
			c.Mathematics = "M1"
			c.Quantum = "Q1"
		}), "Home (H1) (M1) (U2) (Q1)"},
		{"keeps the time shell", "Home (Q1)", coordWith(func(c *universe.CoordinateVO) { c.Quantum = "Q1"; c.Time = when }), "Home (Q1) (2042-01-02T03:04:05Z)"},
		{"leaves non-shell parentheses alone", "Kirkstall (Abbey)", coordWith(func(c *universe.CoordinateVO) { c.Simulation = 2 }), "Kirkstall (Abbey) (sim:2)"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, universe.BranchName(tt.in, tt.coord))
		})
	}
}

func TestBranchNameIsIdempotent(t *testing.T) {
	c := coordWith(func(c *universe.CoordinateVO) { c.Quantum = "Q3"; c.Consensus = 2; c.Observer = "Dog" })
	once := universe.BranchName("Park (Q1)", c)
	assert.Equal(t, once, universe.BranchName(once, c))
}

func TestHealBranchNames(t *testing.T) {
	u := universe.NewAggregate()
	base := universe.DefaultCoordinateVO()
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station-h1", Name: "Station (Q1) (H1)", Coordinate: coordWith(func(c *universe.CoordinateVO) { c.HubbleVolume = "H1" })}))
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home", Name: "Home", Coordinate: base}))
	assert.Equal(t, 1, u.HealBranchNames())
	got, _ := u.GetLocation("station-h1")
	assert.Equal(t, "Station (H1)", got.Name)
	assert.Equal(t, 0, u.HealBranchNames())
}

// Stepping back down an axis out of order must not leave names claiming the
// reality just left (the reported "Station (Q1) (H1)" in Q0 bug).
func TestStepBackOutOfOrderKeepsNamesTruthful(t *testing.T) {
	u := universe.NewAggregate()
	base := universe.DefaultCoordinateVO()
	stationCoord := base
	stationCoord.Location = "Station"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home", Name: "Home", Coordinate: base}))
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station", Name: "Station", Coordinate: stationCoord}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "station", Mode: universe.Walk, Distance: 1, Cost: 1}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "station", To: "home", Mode: universe.Walk, Distance: 1, Cost: 1}))

	require.NoError(t, universe.BranchQuantum(u, "home", base, "Home", "home-q1", "Q1"))
	q1, _ := u.GetLocation("home-q1")
	require.NoError(t, universe.BranchHubbleVolume(u, "home-q1", q1.Coordinate, q1.Name, "home-q1-h1", "H1"))
	// Shift back along quantum while staying in H1: a Q0/H1 reality that has
	// never existed before is created from the Q1/H1 one.
	lowerID, err := universe.EnsureLowerContext(u, "home-q1-h1", universe.QuantumShift)
	require.NoError(t, err)
	for _, loc := range u.AllLocations() {
		assert.Equal(t, universe.BranchName(loc.Name, loc.Coordinate), loc.Name, "%s is named for its own reality", loc.ID)
	}
	lower, _ := u.GetLocation(lowerID)
	assert.Equal(t, "Home (H1)", lower.Name)
}
