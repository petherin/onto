package facade

import (
	"math/rand"
	"strings"
	"testing"

	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/petherin/onto/internal/mocks"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// newGameApp builds an App on the shared test universe with the given game
// options, starting at home.
func newGameApp(t *testing.T, opts ...Option) *App {
	t.Helper()
	u := mocks.NewTestUniverse()
	repo := mocks.NewMockRepository(t)
	app, err := New(u, repo, "home",
		navigation.NewBFSPathfinder(),
		universe.NewClusterLocationGenerator(),
		opts...,
	)
	require.NoError(t, err)
	return app
}

// TestNeedsHomeConfirm asserts the helper treats only an actionable route plan
// (one terminated by HomeConfirmPrompt) as needing confirmation, and never the
// terminal "already home" / "no route home" messages that GoHome can also
// return. All three delivery layers gate their confirm flow on this.
func TestNeedsHomeConfirm(t *testing.T) {
	tests := []struct {
		name string
		plan string
		want bool
	}{
		{
			name: "actionable plan",
			plan: "Route home\nHome -> Station\n\nEstimated cost: 2\n\n" + HomeConfirmPrompt,
			want: true,
		},
		{name: "bare prompt", plan: HomeConfirmPrompt, want: true},
		{name: "already home", plan: MsgAlreadyHome, want: false},
		{
			name: "no route home",
			plan: "No route home from Park. There is no path back to home from here.",
			want: false,
		},
		{name: "empty", plan: "", want: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, NeedsHomeConfirm(tt.plan))
		})
	}
}

// Energy gate: unaffordable moves are refused without spending anything or moving the session.
func TestEnergyGate_BlocksUnaffordableTransition(t *testing.T) {
	app := newGameApp(t, WithEnergy(universe.QuantumShiftCost-1, 0))

	out := app.Execute("shift")

	assert.Contains(t, out, "Not enough energy")
	assert.Equal(t, "home", app.SessionEntity().Location(), "a blocked move must not move the session")
	assert.Equal(t, 0.0, app.SessionEntity().CumulativeCost(), "a blocked move must not spend energy")
}

// Returning home must always succeed, even when the walk home costs more than
// the remaining energy: ordinary travel is gated, but the home walk is not. The
// energy is spent down and reported as empty (0), never negative.
func TestHome_AlwaysAllowedEvenWhenOverEnergy(t *testing.T) {
	// Energy of 1 covers the walk out to the station but not the walk back.
	app := newGameApp(t, WithEnergy(1, 0))

	require.NotContains(t, app.Execute("travel station"), "Not enough energy")
	assert.Equal(t, "station", app.SessionEntity().Location())

	// The return home walk costs another 1, exceeding energy, but must still
	// complete rather than fail with an insufficient-energy error.
	require.True(t, NeedsHomeConfirm(app.GoHome()))
	out := app.GoHomeConfirm()

	assert.NotContains(t, out, "Failed while returning home")
	assert.Contains(t, out, "You are home")
	assert.Equal(t, "home", app.SessionEntity().Location())
	assert.Equal(t, 0.0, app.Snapshot().RemainingEnergy, "an over-energy return clamps remaining to zero, never negative")
}

// An affordable move proceeds and draws down the remaining energy.
func TestEnergyGate_AllowsAffordableTransition(t *testing.T) {
	app := newGameApp(t, WithEnergy(100, 0))

	out := app.Execute("shift")

	assert.NotContains(t, out, "Not enough energy")
	assert.Equal(t, universe.QuantumShiftCost, app.SessionEntity().CumulativeCost())
	assert.Equal(t, 100.0-universe.QuantumShiftCost, app.Snapshot().RemainingEnergy)
}

// Cost reports the session's running travel spend as a whole number: zero before
// any move, then the accumulated edge cost once the traveller has walked.
func TestCost(t *testing.T) {
	app := newGameApp(t)

	assert.Equal(t, "Total journey cost: 0", app.Cost(), "a fresh journey has spent nothing")

	require.NotContains(t, app.Execute("travel station"), "Not enough energy")
	assert.Equal(t, "Total journey cost: 1", app.Cost(), "the walk to the station adds its cost")
}

// The energy display distinguishes three states cleanly: an unlimited game (no
// budget in force) shows no budget line at all; finite energy with charge left
// shows the remaining amount without the exhausted marker; finite energy spent
// down to nothing shows the marker so "no limit" is never confused with "no money
// left". A large detour spends past energy without blocking (the return-home
// walk is never gated), driving remaining to zero.
func TestEnergyDisplay_DistinguishesUnlimitedFromExhausted(t *testing.T) {
	// Unlimited: no energy line.
	unlimited := newGameApp(t)
	assert.NotContains(t, unlimited.Where(), "Energy remaining", "an unlimited game shows no energy line")

	// Finite with money left: the line appears without the exhausted marker.
	funded := newGameApp(t, WithEnergy(100, 0))
	out := funded.Where()
	assert.Contains(t, out, "Energy remaining")
	assert.NotContains(t, out, EnergyExhaustedMarker, "funded energy is not exhausted")

	// Exhausted: spend the whole pool, then confirm the marker appears.
	spent := newGameApp(t, WithEnergy(universe.QuantumShiftCost, 0))
	spent.Execute("shift") // spends exactly the pool (regen 0)
	require.Equal(t, 0.0, spent.Snapshot().RemainingEnergy)
	assert.Contains(t, spent.Where(), EnergyExhaustedMarker, "spent-down energy is labelled exhausted")
}

// newDeadEndApp builds an App whose start location is a genuine physical dead
// end (a well fallen into from home) with only a non-physical drift back out,
// mirroring the seed world's well. The session starts in the well.
func newDeadEndApp(t *testing.T) *App {
	t.Helper()
	u := universe.NewAggregate()
	base := universe.DefaultCoordinateVO()
	well := base
	well.Location = "Well"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home", Name: "Home", Coordinate: base}))
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "well", Name: "Well", Coordinate: well}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "well", Mode: universe.Walk, Cost: 1}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "well", To: "home", Mode: universe.ConsensusShift, Cost: universe.ConsensusShiftCost}))

	repo := mocks.NewMockRepository(t)
	app, err := New(u, repo, "well",
		navigation.NewBFSPathfinder(),
		universe.NewClusterLocationGenerator(),
	)
	require.NoError(t, err)
	return app
}

// TestNonPhysicalMove_FromDeadEnd_GeneratesEscapeOrBlocks covers the core
// behaviour: drifting out of a physical dead end lands the traveller in another
// reality, where a deterministic per-reality roll decides whether a physical way
// out (a nearby node) is generated or the reality is reported as blocked. The
// asserted outcome matches HasPhysicalEscape for the landed coordinate.
func TestNonPhysicalMove_FromDeadEnd_GeneratesEscapeOrBlocks(t *testing.T) {
	app := newDeadEndApp(t)

	out := app.Execute("drift")

	landed := app.Snapshot()
	expectEscape := universe.HasPhysicalEscape(app.session.Coordinate(), universe.ConsensusShiftCost)
	if expectEscape {
		assert.Contains(t, out, "A way out:", "an escapable reality generates a nearby node")
	} else {
		assert.Contains(t, out, "No way out:", "a blocked reality reports no physical route")
	}
	assert.Equal(t, 1, landed.Consensus, "the drift moved the session into consensus divergence 1")
}

// TestNonPhysicalMove_FromDeadEnd_IsDeterministic confirms the escape verdict for
// a given reality is reproducible: resetting and drifting again into the same
// reality produces the same outcome (escape generated or blocked).
func TestNonPhysicalMove_FromDeadEnd_IsDeterministic(t *testing.T) {
	first := newDeadEndApp(t).Execute("drift")
	second := newDeadEndApp(t).Execute("drift")

	firstBlocked := strings.Contains(first, "No way out:")
	secondBlocked := strings.Contains(second, "No way out:")
	assert.Equal(t, firstBlocked, secondBlocked, "the same reality yields the same escape verdict")
}

// TestNonPhysicalMove_Back_DoesNotGenerateEscape confirms unwinding a contextual
// move (align) never spawns an escape node — only forward moves into a new
// reality do.
func TestNonPhysicalMove_Back_DoesNotGenerateEscape(t *testing.T) {
	app := newDeadEndApp(t)
	app.Execute("drift") // consensus 0 -> 1

	out := app.Execute("align") // consensus 1 -> 0, back at the well

	assert.NotContains(t, out, "A way out:", "aligning back does not generate an escape")
	assert.NotContains(t, out, "No way out:", "aligning back does not report escape status")
}

// TestGoHome_AlwaysEndsAtHome plays many seeded sessions of reality moves,
// observer changes and travel, then goes home: every one must end at home,
// in base reality, and say so. Observer changes made at different places
// leave places with several observer return edges, which once sent the walk
// home to the wrong perspective while it still announced "You are home."
func TestGoHome_AlwaysEndsAtHome(t *testing.T) {
	moves := []string{"observe Cat", "observe Dog", "observe Child", "observe Bat", "observe back",
		"shift", "shift back", "hubble", "drift", "align", "simulate", "time 1970-03-08T12:27:42Z",
		"TRAVEL", "TRAVEL", "TRAVEL"}
	for seed := int64(0); seed < 300; seed++ {
		app := newGameApp(t)
		r := rand.New(rand.NewSource(seed))
		var played []string
		for i := 0; i < 4+r.Intn(14); i++ {
			m := moves[r.Intn(len(moves))]
			if m == "TRAVEL" {
				var ways []string
				for _, e := range app.GraphSnapshot().Edges {
					if e.From == app.Snapshot().Location && universe.TravelModeVO(e.Mode).IsPhysical() {
						ways = append(ways, e.To)
					}
				}
				if len(ways) == 0 {
					continue
				}
				m = "travel " + ways[r.Intn(len(ways))]
			}
			app.Execute(m)
			played = append(played, m)
		}
		require.True(t, NeedsHomeConfirm(app.GoHome()) || app.Snapshot().Location == "home", "seed %d", seed)
		out := app.GoHomeConfirm()
		require.Equal(t, "home", app.Snapshot().Location, "seed %d after %v:\n%s", seed, played, out)
		require.Contains(t, out, "You are home.", "seed %d", seed)
	}
}
