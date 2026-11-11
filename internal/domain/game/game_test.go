package game

import (
	"fmt"
	"testing"
	"time"

	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// testMap builds home and a station a walk apart (cost 3 each way) in base
// reality.
func testMap(t *testing.T) *universe.Aggregate {
	t.Helper()
	u := universe.NewAggregate()
	home := universe.DefaultCoordinateVO()
	station := home
	station.Location = "Station"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home", Name: "Home", Coordinate: home}))
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "station", Name: "Station", Coordinate: station}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home", To: "station", Mode: universe.Walk, Cost: 3}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "station", To: "home", Mode: universe.Walk, Cost: 3}))
	return u
}

// TestPar sums each objective's round trip: reality transitions out and back
// plus the physical walk out and back, and is 0 for nothing to do.
func TestPar(t *testing.T) {
	u := testMap(t)
	pf := navigation.NewBFSPathfinder()
	base := universe.DefaultCoordinateVO()
	station := base
	station.Location = "Station"
	q1Station := station
	q1Station.Quantum = "Q1"
	sim1 := base
	sim1.Simulation = 1

	tests := []struct {
		name  string
		chain []universe.CoordinateVO
		want  float64
	}{
		{"empty chain", nil, 0},
		{"walk only", []universe.CoordinateVO{station}, 2 * 3},
		{"walk plus quantum shift each way", []universe.CoordinateVO{q1Station}, 2 * (3 + universe.QuantumShiftCost)},
		{"simulation in is cheap, out is dear", []universe.CoordinateVO{sim1}, universe.SimulationEntryCost + universe.SimulationExitCost},
		{"objectives are independent round trips", []universe.CoordinateVO{station, sim1}, 2*3 + universe.SimulationEntryCost + universe.SimulationExitCost},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, Par(u, pf, "home", tt.chain))
		})
	}
	assert.Equal(t, 0.0, Par(u, pf, "nowhere", []universe.CoordinateVO{station}), "unknown home has no par")
}

// TestStars covers the rating tiers and their boundaries, including the
// two-star band and the non-positive-par guard.
func TestStars(t *testing.T) {
	tests := []struct {
		name string
		cost float64
		par  float64
		want int
	}{
		{"under par earns three", 50, 100, MaxStars},
		{"at par earns three", 100, 100, MaxStars},
		{"just over par earns two", 101, 100, 2},
		{"at twice par earns two", 200, 100, 2},
		{"just over twice par earns one", 201, 100, 1},
		{"zero par yields none", 50, 0, 0},
		{"negative par yields none", 50, -10, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, Stars(tt.cost, tt.par))
		})
	}
}

func pool(n int) []universe.CoordinateVO {
	p := make([]universe.CoordinateVO, n)
	for i := range p {
		c := universe.DefaultCoordinateVO()
		c.Quantum = fmt.Sprintf("Q%d", i+1)
		p[i] = c
	}
	return p
}

// TestSampleQuest draws QuestSizeMin..QuestSizeMax distinct objectives from
// the pool, or the whole pool when it is smaller.
func TestSampleQuest(t *testing.T) {
	assert.Nil(t, SampleQuest(nil))
	assert.Len(t, SampleQuest(pool(1)), 1, "a pool smaller than QuestSizeMin is used whole")
	big := pool(10)
	for i := 0; i < 200; i++ {
		chain := SampleQuest(big)
		assert.GreaterOrEqual(t, len(chain), QuestSizeMin)
		assert.LessOrEqual(t, len(chain), QuestSizeMax)
		seen := map[string]bool{}
		for _, c := range chain {
			assert.False(t, seen[c.Quantum], "objectives within a quest must be distinct")
			seen[c.Quantum] = true
		}
	}
}

// TestDrawQuest returns the first sampled chain that fits, and gives up after
// QuestBuildAttempts when none does.
func TestDrawQuest(t *testing.T) {
	_, ok := DrawQuest(nil, func([]universe.CoordinateVO) bool { return true })
	assert.False(t, ok, "an empty pool has no quest")

	chain, ok := DrawQuest(pool(5), func([]universe.CoordinateVO) bool { return true })
	assert.True(t, ok)
	assert.NotEmpty(t, chain)

	tries := 0
	_, ok = DrawQuest(pool(5), func([]universe.CoordinateVO) bool { tries++; return false })
	assert.False(t, ok, "no fitting chain means no quest")
	assert.Equal(t, QuestBuildAttempts, tries)
}

func TestDrawExpedition_SeededAndVaried(t *testing.T) {
	home := universe.DefaultCoordinateVO()
	places := []string{"Home", "Park", "Station"}
	always := func([]universe.CoordinateVO) bool { return true }
	a, ok := DrawExpedition(42, home, places, nil, always)
	if !ok || len(a) < ExpeditionSizeMin || len(a) > ExpeditionSizeMax {
		t.Fatalf("an expedition of 2-3 artefacts, got %v", a)
	}
	b, _ := DrawExpedition(42, home, places, nil, always)
	if fmt.Sprint(a) != fmt.Sprint(b) {
		t.Fatal("the same seed draws the same expedition")
	}
	seen := map[string]bool{}
	for _, o := range a {
		if o.Artefact.Name == "" || ArtefactKind(o.Artefact.Name) != o.Artefact.Kind || seen[o.Artefact.Name] {
			t.Fatalf("each objective a different artefact: %v", a)
		}
		seen[o.Artefact.Name] = true
		if o.Where.OntoAddress() == home.OntoAddress() {
			t.Fatal("never at home itself")
		}
	}
	if _, ok := DrawExpedition(42, home, places, nil, func([]universe.CoordinateVO) bool { return false }); ok {
		t.Fatal("none fits, none drawn")
	}
	if DailySeed(time.Date(2026, 1, 2, 1, 0, 0, 0, time.UTC)) != DailySeed(time.Date(2026, 1, 2, 23, 0, 0, 0, time.UTC)) ||
		DailySeed(time.Date(2026, 1, 2, 1, 0, 0, 0, time.UTC)) == DailySeed(time.Date(2026, 1, 3, 1, 0, 0, 0, time.UTC)) {
		t.Fatal("one seed a day")
	}
}

func TestBest_Beats(t *testing.T) {
	if !(Best{Stars: 3, Cost: 50}).Beats(Best{Stars: 2, Cost: 10}) || !(Best{Stars: 2, Cost: 10}).Beats(Best{Stars: 2, Cost: 11}) || (Best{Stars: 2, Cost: 11}).Beats(Best{Stars: 2, Cost: 11}) {
		t.Fatal("more stars, then lower cost")
	}
}

func TestDrawExpedition_OnlyWhereTheMovesYouKnowReach(t *testing.T) {
	home := universe.DefaultCoordinateVO()
	quantumOnly := func(m universe.TravelModeVO) bool { return m == universe.QuantumShift }
	for seed := int64(0); seed < 30; seed++ {
		e, ok := DrawExpedition(seed, home, []string{"Home", "Park"}, quantumOnly, func([]universe.CoordinateVO) bool { return true })
		if !ok {
			t.Fatal("quantum branches are enough for an expedition")
		}
		for _, o := range e {
			w := o.Where
			if w.Simulation != 0 || w.Consensus != 0 || w.Observer != home.Observer || w.Quantum == home.Quantum {
				t.Fatalf("only quantum branches: %v", w.ShortOntoAddress())
			}
		}
	}
}

func TestShardFor_EachInARealityTheMovesKnownReach(t *testing.T) {
	home := universe.DefaultCoordinateVO()
	places := []string{"Home", "Park", "Station"}
	known := map[universe.TravelModeVO]bool{universe.ObserverShift: true, universe.ConsensusShift: true}
	for _, m := range Learnable {
		s := ShardFor(m, home, places)
		if s != ShardFor(m, home, places) {
			t.Fatal("the same for everyone")
		}
		w := s.Where
		if w.OntoAddress() == home.OntoAddress() {
			t.Fatalf("%s's shard lies at home", m)
		}
		needs := map[universe.TravelModeVO]bool{
			universe.QuantumShift: w.Quantum != home.Quantum, universe.ConsensusShift: w.Consensus != 0,
			universe.ObserverShift: w.Observer != home.Observer, universe.SimulationEntry: w.Simulation != 0,
			universe.HubbleShift: w.HubbleVolume != home.HubbleVolume, universe.UniverseShift: w.Universe != home.Universe,
			universe.MathematicalShift: w.Mathematics != home.Mathematics,
		}
		for mode, away := range needs {
			if away && !known[mode] {
				t.Fatalf("%s's shard lies where %s, not yet known, is needed: %s", m, mode, w.ShortOntoAddress())
			}
		}
		known[m] = true
	}
}

func TestRanks_OnePerMoveLearnedWithEverLargerPools(t *testing.T) {
	if len(Ranks) != len(Learnable)+1 {
		t.Fatalf("%d ranks for %d moves", len(Ranks), len(Learnable))
	}
	for i := 1; i < len(Ranks); i++ {
		if Ranks[i].EnergyCap <= Ranks[i-1].EnergyCap {
			t.Fatalf("%s's pool is no larger than %s's", Ranks[i].Title, Ranks[i-1].Title)
		}
	}
	if RankOf(0).Title != "Wanderer" || RankOf(99).Title != "Geometer" || RankOf(-1).Title != "Wanderer" {
		t.Fatal("RankOf clamps to the ladder")
	}
	// Each rank's pool covers a round trip on the move it was given for.
	costs := map[universe.TravelModeVO]float64{
		universe.HubbleShift: universe.HubbleShiftCost, universe.UniverseShift: universe.UniverseShiftCost,
		universe.MathematicalShift: universe.MathematicalShiftCost,
	}
	for i, m := range Learnable {
		if c, ok := costs[m]; ok && Ranks[i+1].EnergyCap < 2*c {
			t.Fatalf("%s cannot afford a round trip on %s", Ranks[i+1].Title, m)
		}
	}
}

func TestWallet_PoolPermitsAndWins(t *testing.T) {
	var w Wallet
	require.InDelta(t, 1.0, w.PoolFactor(), 1e-9)
	price, ok := w.PoolPrice()
	require.True(t, ok)
	require.Equal(t, 25, price)
	w.Pool = MaxPoolLevel
	require.InDelta(t, 2.0, w.PoolFactor(), 1e-9, "four levels double the pool")
	_, ok = w.PoolPrice()
	require.False(t, ok, "no more to buy")

	p, ok := PermitFor(universe.UniverseShift)
	require.True(t, ok)
	require.Positive(t, p.Price)
	_, ok = PermitFor(universe.QuantumShift)
	require.False(t, ok, "only the dearest crossings need one")
	require.False(t, w.HasPermit(universe.UniverseShift))
	w.Permits = append(w.Permits, universe.UniverseShift)
	require.True(t, w.HasPermit(universe.UniverseShift))

	require.Equal(t, 30, WinCredit(3, false))
	require.Equal(t, 60, WinCredit(3, true))
}

func TestTrials_OnePerRankInTheRealitiesItsMoveOpens(t *testing.T) {
	home := universe.DefaultCoordinateVO()
	places := []string{"Home", "Park", "Station", "Well"}
	all := func([]universe.CoordinateVO) bool { return true }
	for n := range Ranks {
		obj, ok := DrawTrial(n, home, places, all)
		require.True(t, ok, Ranks[n].Title)
		again, _ := DrawTrial(n, home, places, all)
		require.Equal(t, obj, again, "the same trial for everyone of a rank")
		require.Len(t, obj, TrialSize(n))
		for _, o := range obj {
			w := o.Where
			require.NotEqual(t, home.OntoAddress(), w.OntoAddress())
			if n > 0 {
				mode := Learnable[n-1]
				axis, _ := universe.AxisFor(mode)
				require.True(t, axis.Differs(home, w), "%s's trial needs %s: %s", Ranks[n].Title, mode, w.ShortOntoAddress())
			}
		}
		a, ok := AchievementByID(TrialKey(n))
		require.True(t, ok)
		require.Equal(t, Ranks[n].Title+" proven", a.Title)
	}
	require.Greater(t, RegenBonus(3), RegenBonus(0))
	require.Less(t, DebtFactor(6), DebtFactor(0))
	require.InDelta(t, 1.0, DebtFactor(0), 1e-9)
	require.Positive(t, DebtFactor(99))
}

func TestTrials_TwoArtefactsInTwoRealities(t *testing.T) {
	home := universe.DefaultCoordinateVO()
	places := []string{"Home", "Park", "Station", "Well"}
	for n := range Ranks {
		obj, _ := DrawTrial(n, home, places, func([]universe.CoordinateVO) bool { return true })
		if len(obj) == 2 {
			a, b := obj[0].Where, obj[1].Where
			a.Location, b.Location = "", ""
			require.NotEqual(t, a.OntoAddress(), b.OntoAddress(), Ranks[n].Title)
		}
	}
}

func TestMoves_LearnedInOrder(t *testing.T) {
	m := MovesOf(nil)
	require.True(t, m.Knows(universe.ObserverShift), "the cheapest are known from the start")
	require.False(t, m.Knows(universe.SimulationEntry))
	require.Equal(t, Learnable, m.Locked())
	m.Learn(universe.SimulationEntry)
	m.Learn(universe.TimeShift) // out of order: doesn't count yet
	require.Equal(t, 1, m.Count())
	require.Equal(t, []universe.TravelModeVO{universe.SimulationEntry, universe.TimeShift}, m.List())
	require.Equal(t, universe.QuantumShift, m.Locked()[0], "next to learn")
	require.Equal(t, m, MovesOf(m.List()), "kept and read back")
}

func TestNotebook_KeepsEveryAchievementEarned(t *testing.T) {
	n := NotebookOf(Journal{})
	_, ok := n.Earn("first-photo")
	require.True(t, ok)
	_, ok = n.Earn("first-photo")
	require.False(t, ok, "once only")
	_, ok = n.Earn(TrialKey(2))
	require.True(t, ok, "a rank proven")
	_, ok = n.Earn("no-such-thing")
	require.False(t, ok)
	n.Add(universe.Oddities()[0].Visual)
	kept := NotebookOf(n.Journal())
	require.True(t, kept.Earned(TrialKey(2)), "a rank proven is kept, as every achievement is")
	require.True(t, kept.Earned("first-photo"))
	require.True(t, kept.Has(universe.Oddities()[0].Visual))
	score, count := kept.Score()
	require.Equal(t, 1, count)
	require.Positive(t, score)
}
