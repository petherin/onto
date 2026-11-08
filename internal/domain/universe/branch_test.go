package universe_test

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/petherin/onto/internal/domain/universe"
)

// Tests for branch.go: creating a place one move along a reality axis
// (BranchContextual, driven by each axis's AxisSpec in axis.go), copying the
// physical map into the new reality, and naming places for their reality
// (BranchName).

// newBaseUniverse is a universe holding just home, in base reality.
func newBaseUniverse(t *testing.T) (*universe.Aggregate, universe.CoordinateVO) {
	t.Helper()
	u := universe.NewAggregate()
	coord := universe.DefaultCoordinateVO()
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home", Name: "Home", Description: "A quiet residential location.", Coordinate: coord}))
	return u, coord
}

// axisStep describes one move along an axis, for the table-driven tests:
// the coordinate it reaches from a given one, that place's ID, and how the app
// makes the move. Level axes go one level deeper through their AxisSpec (as
// commands.moveAlongLevel does); observer and time move to a chosen value
// through BranchObserver and BranchTime (as the observe and time commands do),
// and that value differs on the second move for the "repeated moves" test.
type axisStep struct {
	axis   *universe.AxisSpec
	next   func(from universe.CoordinateVO, move int) universe.CoordinateVO
	id     func(fromID string, from universe.CoordinateVO, move int) string
	branch func(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID string, dest universe.CoordinateVO) error
}

func levelStep(a *universe.AxisSpec) axisStep {
	return axisStep{
		axis: a,
		next: func(from universe.CoordinateVO, _ int) universe.CoordinateVO {
			return a.WithLevel(from, a.Level(from)+1)
		},
		id:     func(fromID string, from universe.CoordinateVO, _ int) string { return a.NextLevelID(fromID, from) },
		branch: a.Branch,
	}
}

var observers = []string{"Machine", "Dog"}
var times = []time.Time{time.Date(2042, 1, 2, 3, 4, 5, 0, time.UTC), time.Date(2043, 5, 6, 7, 8, 9, 0, time.UTC)}

var axisSteps = []axisStep{
	levelStep(universe.MathematicsAxis),
	levelStep(universe.UniverseAxis),
	levelStep(universe.QuantumAxis),
	levelStep(universe.HubbleAxis),
	levelStep(universe.ConsensusAxis),
	levelStep(universe.SimulationAxis),
	{
		axis: universe.ObserverAxis,
		next: func(from universe.CoordinateVO, move int) universe.CoordinateVO {
			from.Observer = observers[move]
			return from
		},
		id: func(fromID string, _ universe.CoordinateVO, move int) string {
			return universe.CanonicalIDWithObserver(fromID, strings.ToLower(observers[move]))
		},
		branch: func(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID string, dest universe.CoordinateVO) error {
			return universe.BranchObserver(u, fromID, from, fromName, destID, dest.Observer)
		},
	},
	{
		axis: universe.TimeAxis,
		next: func(from universe.CoordinateVO, move int) universe.CoordinateVO { from.Time = times[move]; return from },
		id: func(fromID string, _ universe.CoordinateVO, move int) string {
			return universe.CanonicalIDWithTime(fromID, strings.ToLower(times[move].Format("20060102t150405z")))
		},
		branch: func(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID string, dest universe.CoordinateVO) error {
			return universe.BranchTime(u, fromID, from, fromName, destID, dest.Time)
		},
	},
}

// step makes move number `move` along s's axis from the place fromID, returning
// the new place.
func (s axisStep) step(t *testing.T, u *universe.Aggregate, fromID string, move int) universe.LocationEntity {
	t.Helper()
	from, ok := u.GetLocation(fromID)
	require.True(t, ok)
	destID := s.id(fromID, from.Coordinate, move)
	require.NoError(t, s.branch(u, fromID, from.Coordinate, from.Name, destID, s.next(from.Coordinate, move)))
	dest, ok := u.GetLocation(destID)
	require.True(t, ok, "branching creates %s", destID)
	return dest
}

// counterpart is the ID a base-reality place gets in the reality one move
// along s's axis from base.
func (s axisStep) counterpart(baseID string) string {
	return s.id(baseID, universe.DefaultCoordinateVO(), 0)
}

// withStation adds a station and a park a walk from home (both ways), and a
// non-physical edge from home to an unrelated place, to check what branching
// copies.
func withStation(t *testing.T, u *universe.Aggregate, coord universe.CoordinateVO) {
	t.Helper()
	for _, id := range []string{"station", "park", "elsewhere"} {
		c := coord
		c.Location = strings.ToUpper(id[:1]) + id[1:]
		require.NoError(t, u.AddLocation(universe.LocationEntity{ID: id, Name: c.Location, Coordinate: c}))
	}
	for _, id := range []string{"station", "park"} {
		require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: id, Mode: universe.Walk, Distance: 1.5, Cost: 1}))
		require.NoError(t, u.AddEdge(universe.EdgeVO{From: id, To: "home", Mode: universe.Walk, Distance: 1.5, Cost: 1}))
	}
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "elsewhere", Mode: universe.QuantumShift}))
}

func edgeCost(edges []universe.EdgeVO, to string, mode universe.TravelModeVO) (float64, bool) {
	for _, e := range edges {
		if e.To == to && e.Mode == mode {
			return e.Cost, true
		}
	}
	return 0, false
}

// TestBranch_CreatesThePlace: the new place is at the axis's new value, named
// with that reality's shell.
func TestBranch_CreatesThePlace(t *testing.T) {
	for _, s := range axisSteps {
		t.Run(string(s.axis.Mode), func(t *testing.T) {
			u, base := newBaseUniverse(t)
			dest := s.step(t, u, "home", 0)
			assert.True(t, s.axis.Differs(base, dest.Coordinate), "the axis moved")
			assert.Equal(t, s.next(base, 0), dest.Coordinate)
			assert.Equal(t, "Home ("+s.axis.Shell(dest.Coordinate)+")", dest.Name)
			// It stores what the place physically is, never a sentence about
			// the move, so the stored text can't contradict the coordinate.
			assert.Equal(t, "A quiet residential location.", dest.Description)
		})
	}
}

// TestBranch_LinksBothWays: the transition edges run both ways on the axis's
// mode, at its forward and reverse costs (simulation is cheap to enter and dear
// to leave).
func TestBranch_LinksBothWays(t *testing.T) {
	for _, s := range axisSteps {
		t.Run(string(s.axis.Mode), func(t *testing.T) {
			u, _ := newBaseUniverse(t)
			dest := s.step(t, u, "home", 0)
			forward, ok := edgeCost(u.EdgesFrom("home"), dest.ID, s.axis.Mode)
			require.True(t, ok, "forward edge")
			back, ok := edgeCost(u.EdgesFrom(dest.ID), "home", s.axis.Mode)
			require.True(t, ok, "return edge")
			assert.Equal(t, s.axis.ForwardCost, forward)
			assert.Equal(t, s.axis.ReverseCost, back)
		})
	}
}

// TestBranch_CopiesThePhysicalMap: every place a walk from home gets a
// counterpart in the new reality, linked by the same walks, at the new axis
// value, each with its own way back to the place it was copied from.
func TestBranch_CopiesThePhysicalMap(t *testing.T) {
	for _, s := range axisSteps {
		t.Run(string(s.axis.Mode), func(t *testing.T) {
			u, base := newBaseUniverse(t)
			withStation(t, u, base)
			dest := s.step(t, u, "home", 0)
			for _, id := range []string{"station", "park"} {
				copyID := s.counterpart(id)
				c, ok := u.GetLocation(copyID)
				require.True(t, ok, "%s is copied", id)
				assert.True(t, dest.Coordinate.SamePhysicalReality(c.Coordinate), "%s is in the new reality", copyID)
				assert.True(t, edgeTo(u.EdgesFrom(dest.ID), copyID, universe.Walk), "walk out to %s", copyID)
				assert.True(t, edgeTo(u.EdgesFrom(copyID), dest.ID, universe.Walk), "walk back from %s", copyID)
				assert.True(t, edgeTo(u.EdgesFrom(copyID), id, s.axis.Mode), "%s has a way back to %s", copyID, id)
			}
		})
	}
}

// TestBranch_CopiesOnlyPhysicalEdges: a non-physical edge from home is not
// copied into the new reality.
func TestBranch_CopiesOnlyPhysicalEdges(t *testing.T) {
	for _, s := range axisSteps {
		t.Run(string(s.axis.Mode), func(t *testing.T) {
			u, base := newBaseUniverse(t)
			withStation(t, u, base)
			dest := s.step(t, u, "home", 0)
			for _, e := range u.EdgesFrom(dest.ID) {
				assert.NotEqual(t, "elsewhere", e.To)
			}
			_, copied := u.GetLocation(s.counterpart("elsewhere"))
			assert.False(t, copied, "the place behind a non-physical edge is not copied")
		})
	}
}

// TestBranch_IsIdempotent: branching to a place that already exists adds
// nothing.
func TestBranch_IsIdempotent(t *testing.T) {
	for _, s := range axisSteps {
		t.Run(string(s.axis.Mode), func(t *testing.T) {
			u, _ := newBaseUniverse(t)
			s.step(t, u, "home", 0)
			s.step(t, u, "home", 0)
			assert.Len(t, u.AllLocations(), 2)
			assert.Len(t, u.EdgesFrom("home"), 1)
		})
	}
}

// TestBranch_KeepsTheOtherAxes: branching from a place already away from base
// on other axes keeps them, physically and in the name.
func TestBranch_KeepsTheOtherAxes(t *testing.T) {
	for _, s := range axisSteps {
		t.Run(string(s.axis.Mode), func(t *testing.T) {
			u := universe.NewAggregate()
			start := universe.DefaultCoordinateVO()
			others := 0
			for _, a := range []*universe.AxisSpec{universe.QuantumAxis, universe.HubbleAxis, universe.UniverseAxis} {
				if a != s.axis && others < 2 {
					start = a.WithLevel(start, 2)
					others++
				}
			}
			name := universe.BranchName("Home", start)
			require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-x", Name: name, Coordinate: start}))

			dest := s.step(t, u, "home-x", 0)

			for _, a := range universe.Axes() {
				if a != s.axis {
					assert.Equal(t, a.Value(start), a.Value(dest.Coordinate), "%s is unchanged", a.Mode)
				}
			}
			assert.Equal(t, start.Planet, dest.Coordinate.Planet)
			assert.Equal(t, start.City, dest.Coordinate.City)
			assert.Equal(t, start.Location, dest.Coordinate.Location)
			assert.Equal(t, name+" ("+s.axis.Shell(dest.Coordinate)+")", dest.Name, "the new shell follows the others")
		})
	}
}

// TestBranch_RepeatedMovesReplaceTheLabel: a second move along the same axis
// replaces its shell rather than adding another, for home and for copied
// places.
func TestBranch_RepeatedMovesReplaceTheLabel(t *testing.T) {
	for _, s := range axisSteps {
		t.Run(string(s.axis.Mode), func(t *testing.T) {
			u, base := newBaseUniverse(t)
			withStation(t, u, base)
			first := s.step(t, u, "home", 0)
			second := s.step(t, u, first.ID, 1)
			shell := s.axis.Shell(second.Coordinate)
			assert.Equal(t, "Home ("+shell+")", second.Name)
			station, ok := u.GetLocation(s.id(s.counterpart("station"), first.Coordinate, 1))
			require.True(t, ok)
			assert.Equal(t, "Station ("+shell+")", station.Name)
		})
	}
}

// ── BranchName ───────────────────────────────────────────────────────────────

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

// ── Helpers for other test files ─────────────────────────────────────────────

// branchUniverse branches home into bubble universe nextU, for tests (such as
// the nearby-place ones) that need a place inside another reality.
func branchUniverse(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID, nextU string) error {
	dest := from
	dest.Universe = nextU
	return universe.UniverseAxis.Branch(u, fromID, from, fromName, destID, dest)
}
