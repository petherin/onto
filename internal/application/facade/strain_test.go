package facade_test

import (
	"testing"
	"time"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/require"
)

// calm keeps snares and collapses out of a test about something else.
var calm = []facade.Option{
	facade.WithSnareRule(func(universe.CoordinateVO) universe.RealityTrap { return universe.NoRealityTrap }),
	facade.WithUnstableRule(func(universe.CoordinateVO) bool { return false }),
}

func TestStrain_DeepSimulationsGlitch(t *testing.T) {
	a := gameApp(t, day, &memBests{}, false, calm...)
	s := a.SessionEntity()
	require.NotContains(t, a.Execute("simulate"), "glitches", "one layer holds steady")
	out := a.Execute("simulate")
	require.Contains(t, out, "The simulation glitches under you")
	require.NotEmpty(t, a.Snapshot().Strain)

	energy, cost := s.RemainingEnergy(), s.CumulativeCost()
	a.Execute("simulate")
	surcharge := universe.GlitchPerLayer * 1 // made from two layers down
	require.InDelta(t, energy-universe.SimulationEntryCost-surcharge+s.RegenPerMove(), s.RemainingEnergy(), 0.001)
	require.InDelta(t, cost+universe.SimulationEntryCost, s.CumulativeCost(), 0.001, "the strain wears on you, not on your score")

	goHome(t, a)
	require.Empty(t, a.Snapshot().Strain)
}

func TestStrain_OtherPhysicsAndMathematics(t *testing.T) {
	a := rankApp(t, len(game.Learnable), &memWallet{}, calm...)
	s := a.SessionEntity()
	out := a.Execute("universe")
	require.Contains(t, out, "Other physics", out)
	require.InDelta(t, exploration.DebtPerLevel*game.DebtFactor(len(game.Learnable))*universe.PhysicsDebtFactor, s.Debt(), 0.001, "debt twice as fast")
	goHome(t, a)

	out = a.Execute("mathematical")
	require.Contains(t, out, "This mathematics barely holds you", out)
	energy := s.RemainingEnergy()
	a.Execute("1") // a walk to the first place listed, in that mathematics
	spent := energy - s.RemainingEnergy()
	require.Greater(t, spent, universe.MathsSurcharge, "costs more, and nothing comes back")
}

func TestCollapse_LongerAtEachRank(t *testing.T) {
	for _, n := range []int{0, 3, len(game.Learnable)} {
		a := rankApp(t, n, &memWallet{}, facade.WithUnstableRule(func(c universe.CoordinateVO) bool { return c.Consensus > 0 }))
		out := a.Execute("drift")
		want := facade.CollapseTime + game.CollapseBonus(n)
		require.Contains(t, out, "in "+want.String()+" it will be gone", out)
		c := a.Snapshot().Collapse
		require.NotNil(t, c)
		require.Equal(t, want.Milliseconds(), c.EndsAt-c.Now)
		require.Equal(t, want.Milliseconds(), c.EndsAt-c.StartAt, "the view can tell how far through it is")
		require.Less(t, c.Closes["observe back"], c.EndsAt, "the last rift closes before the end")
		require.Greater(t, c.Closes["mathematical"], c.Now)
	}
	require.Equal(t, 2*time.Minute, facade.CollapseTime+game.CollapseBonus(len(game.Learnable)), "two minutes for a Geometer")
}

// The case from a player's screenshot: an artefact lies with the bee, and
// the observer picked from the suggestions is "Bee".
func TestObserve_ACapitalisedObserverStillFindsTheArtefact(t *testing.T) {
	for i := 0; i < 400; i++ {
		d := day.AddDate(0, 0, i)
		probe := gameApp(t, d, &memBests{}, false, calm...)
		tg := probe.SessionEntity().Targets()[0]
		if tg.Observer != "bee" || tg.Consensus != 0 || tg.Simulation != 0 || tg.Quantum != "Q0" || tg.Location != "Home" {
			continue
		}
		a := gameApp(t, d, &memBests{}, false, calm...)
		out := a.Execute("observe Bee")
		require.Contains(t, out, "This is the reality the clue describes", out)
		require.Equal(t, tg.OntoAddress(), a.SessionEntity().Coordinate().OntoAddress())
		require.True(t, a.Snapshot().Objectives[0].Solved)
		require.NotNil(t, a.Snapshot().ArtefactHere)
		return
	}
	t.Fatal("no day found whose first artefact lies at home with the bee")
}
