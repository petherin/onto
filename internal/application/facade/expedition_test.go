package facade_test

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/bootstrap"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
)

// memBests keeps personal bests in memory.
type memBests struct{ saved map[string]game.Best }

func (m *memBests) Load() (map[string]game.Best, error) { return m.saved, nil }
func (m *memBests) Save(b map[string]game.Best) error {
	m.saved = map[string]game.Best{}
	for k, v := range b {
		m.saved[k] = v
	}
	return nil
}

// expeditionApp is the real game (the starter map, game mode as the entry
// points set it up) on the given day.
func expeditionApp(t *testing.T, day time.Time, bests *memBests) *facade.App {
	t.Helper()
	return gameApp(t, day, bests, false)
}

// gameApp is the real game on the given day; with learning, the moves are
// to be learned, else all known.
func gameApp(t *testing.T, day time.Time, bests *memBests, learning bool, extra ...facade.Option) *facade.App {
	t.Helper()
	cfg := bootstrap.Config{DataFile: filepath.Join(t.TempDir(), "locations.json"), StartLocation: "home", Game: true, UnlockAll: !learning}
	state, err := bootstrap.Bootstrap(cfg)
	require.NoError(t, err)
	opts := append(bootstrap.AppOptions(cfg, state), facade.WithClock(func() time.Time { return day }), facade.WithBests(bests))
	opts = append(opts, extra...)
	a, err := facade.New(state.Universe, state.Repo, state.StartID, navigation.NewBFSPathfinder(), universe.NewClusterLocationGenerator(), opts...)
	require.NoError(t, err)
	return a
}

var day = time.Date(2026, 11, 9, 12, 0, 0, 0, time.UTC)

func TestExpedition_DailyIsTheDaysOwn(t *testing.T) {
	a := expeditionApp(t, day, &memBests{})
	snap := a.Snapshot()
	require.Equal(t, game.DailyKey(day), snap.Quest.Key)
	require.GreaterOrEqual(t, len(snap.Objectives), game.ExpeditionSizeMin)
	for _, o := range snap.Objectives {
		require.NotEmpty(t, o.Artefact, "every objective is an artefact to recover")
		require.NotEmpty(t, o.ArtefactKind)
		require.Contains(t, o.Label, o.Artefact)
		require.NotContains(t, o.Label, "onto://", "the place said in words")
	}
	require.LessOrEqual(t, snap.Par, facade.DefaultEnergyMax, "affordable on a full pool")

	// The same for everyone that day; another day, another expedition.
	same := expeditionApp(t, day.Add(5*time.Hour), &memBests{}).Snapshot()
	require.Equal(t, snap.Objectives, same.Objectives)
	differs := false
	for d := 1; d <= 5 && !differs; d++ {
		other := expeditionApp(t, day.AddDate(0, 0, d), &memBests{}).Snapshot()
		differs = other.Objectives[0].Label != snap.Objectives[0].Label
	}
	require.True(t, differs, "the next days have their own expeditions")
}

// reach goes from home to target: the reality moves, then the walk.
func reach(t *testing.T, a *facade.App, home, target universe.CoordinateVO) {
	t.Helper()
	for i := universe.MathematicsAxis.Level(home); i < universe.MathematicsAxis.Level(target); i++ {
		a.Execute("mathematical")
	}
	for i := universe.UniverseAxis.Level(home); i < universe.UniverseAxis.Level(target); i++ {
		a.Execute("universe")
	}
	for i := universe.HubbleAxis.Level(home); i < universe.HubbleAxis.Level(target); i++ {
		a.Execute("hubble")
	}
	if !target.Time.Equal(home.Time) {
		a.Execute("time " + target.Time.UTC().Format(time.RFC3339))
	}
	for i := home.QuantumLevel(); i < target.QuantumLevel(); i++ {
		a.Execute("shift")
	}
	for i := home.Simulation; i < target.Simulation; i++ {
		a.Execute("simulate")
	}
	for i := home.Consensus; i < target.Consensus; i++ {
		a.Execute("drift")
	}
	if target.Observer != home.Observer {
		a.Execute("observe " + target.Observer)
	}
	if target.Location != home.Location {
		a.Execute("travel " + target.Location)
	}
	require.Equal(t, target.OntoAddress(), a.SessionEntity().Coordinate().OntoAddress(), "at the artefact's place")
}

func goHome(t *testing.T, a *facade.App) string {
	t.Helper()
	plan := a.Execute("home")
	if !facade.NeedsHomeConfirm(plan) {
		return plan
	}
	return a.GoHomeConfirm()
}

// play plays the expedition through, finding each artefact by searching
// (find) or by taking it (as the walk view does).
func play(t *testing.T, a *facade.App, search bool) string {
	t.Helper()
	home := a.SessionEntity().Coordinate()
	var out string
	for i, target := range a.SessionEntity().Targets() {
		require.Equal(t, i, a.SessionEntity().ObjectiveIndex())
		require.Contains(t, a.Execute("take"), "isn't here", "not before you get there")
		reach(t, a, home, target)
		require.NotNil(t, a.Snapshot().ArtefactHere)
		if search {
			require.Contains(t, a.Execute("search"), "find")
		} else {
			require.Contains(t, a.Execute("take"), "You take")
		}
		snap := a.Snapshot()
		require.Nil(t, snap.ArtefactHere)
		require.Equal(t, a.SessionEntity().Finds()[i], snap.Carrying)
		require.True(t, snap.Goal.Home, "then home")
		out = goHome(t, a)
	}
	return out
}

func TestExpedition_PlayedThrough(t *testing.T) {
	for d := 0; d < 8; d++ {
		bests := &memBests{}
		a := expeditionApp(t, day.AddDate(0, 0, d), bests)
		out := play(t, a, false)
		require.True(t, a.Snapshot().Won, "day %d: won\n%s", d, out)
		require.Contains(t, out, "You win!")
		snap := a.Snapshot()
		require.Equal(t, 3, snap.Stars, "day %d: found by looking, at par: %.0f / %.0f", d, snap.CumulativeCost, snap.Par)
		require.Equal(t, game.Best{Stars: 3, Cost: snap.CumulativeCost, Par: snap.Par}, bests.saved[game.DailyKey(day.AddDate(0, 0, d))])
	}
}

func TestExpedition_SearchingCostsAndBestsKeepTheBetterRun(t *testing.T) {
	bests := &memBests{}
	a := expeditionApp(t, day, bests)
	play(t, a, false)
	best := bests.saved[game.DailyKey(day)]

	// Again, searching instead: dearer, so the best stands.
	require.Contains(t, a.Execute("daily"), "Today's expedition")
	out := play(t, a, true)
	snap := a.Snapshot()
	require.InDelta(t, best.Cost+game.SearchCost*float64(len(snap.Objectives)), snap.CumulativeCost, 0.001)
	require.Contains(t, out, "Your best:")
	require.Equal(t, best, bests.saved[game.DailyKey(day)])
	require.Equal(t, &best, snap.Quest.Best)
	require.Contains(t, a.Execute("bests"), "2026-11-09")

	// A random expedition keeps no best.
	require.Contains(t, a.Execute("quest"), "A new expedition")
	require.Empty(t, a.Snapshot().Quest.Key)
	require.Equal(t, 0.0, a.Snapshot().CumulativeCost, "set out afresh from home")
	require.True(t, strings.HasPrefix(a.LocationLabel(), "Leeds/Home"))
}

func TestRealityDebt_BuildsAwayFromHomeAndThrowsYouBack(t *testing.T) {
	a := expeditionApp(t, day, &memBests{})
	s := a.SessionEntity()
	require.True(t, a.Snapshot().DebtOn)
	for i := 0; i < 3; i++ {
		a.Execute("shift")
	}
	// 4 per level away, each move: 4 + 8 + 12.
	require.InDelta(t, 24, s.Debt(), 0.001)
	require.Equal(t, "steady", a.Snapshot().DebtState)

	// Wandering three realities out: unsettled (no energy back), then slipping.
	var out string
	for s.Debt() < 50 {
		out = a.Execute("travel park")
		if s.Debt() < 50 {
			a.Execute("travel home")
		}
	}
	require.Contains(t, out, "unsettled")
	energy := s.RemainingEnergy()
	a.Execute("travel home")
	require.InDelta(t, energy-1, s.RemainingEnergy(), 0.001, "no regen while unsettled")
	for s.Debt() < 75 {
		out = a.Execute("travel park")
	}
	require.Contains(t, out, "slipping")
	cost := s.CumulativeCost()
	a.Execute("travel home")
	require.InDelta(t, cost+1+10, s.CumulativeCost(), 0.001, "every move costs more while slipping")

	// Too far: thrown home, debt paid off.
	for i := 0; i < 5 && s.Location() != "home"; i++ {
		out = a.Execute("travel park")
	}
	require.Contains(t, out, "throws you home")
	require.Equal(t, "home", s.Location())
	require.Zero(t, s.Debt())
	require.Equal(t, "Leeds/Home", a.LocationLabel())
}

func TestRealityDebt_DropsWhatYouCarry(t *testing.T) {
	a := expeditionApp(t, day, &memBests{})
	s := a.SessionEntity()
	home := s.Coordinate()
	target := s.Targets()[0]
	reach(t, a, home, target)
	require.Contains(t, a.Execute("take"), "You take")
	find := s.Carrying()
	require.NotEmpty(t, find)
	// Dawdle (shift on and back, never home) until the reality gives way.
	var out string
	for i := 0; i < 200 && s.Location() != "home"; i++ {
		out = a.Execute("drift")
	}
	require.Contains(t, out, "throws you home")
	require.Contains(t, out, "slips from your grasp")
	require.Empty(t, s.Carrying())
	require.Equal(t, 0, s.ObjectiveIndex(), "not banked: it's back where it lay")
	reach(t, a, home, target)
	require.NotNil(t, a.Snapshot().ArtefactHere, "to be found again")
}

func TestRealityDebt_OffOutsideGameMode(t *testing.T) {
	a := expeditionApp(t, day, &memBests{})
	a.Execute("game off")
	a.Execute("shift")
	a.Execute("shift")
	require.Zero(t, a.SessionEntity().Debt())
	require.False(t, a.Snapshot().DebtOn)
}

func TestClues_SolvedByFindingTheReality(t *testing.T) {
	a := expeditionApp(t, day, &memBests{})
	s := a.SessionEntity()
	snap := a.Snapshot()
	first := snap.Objectives[0]
	require.False(t, first.Solved)
	require.Contains(t, first.Label, "“", "a clue: what is seen there")
	require.NotContains(t, first.Label, "quantum branch", "not where it is")
	require.Nil(t, snap.Goal, "no beacon until the clue is solved")

	// Arriving in that reality (anywhere in it) solves the clue.
	target := s.Targets()[0]
	home := s.Coordinate()
	inReality := target
	inReality.Location = home.Location
	var out string
	for i := home.QuantumLevel(); i < target.QuantumLevel(); i++ {
		out = a.Execute("shift")
	}
	for i := home.Simulation; i < target.Simulation; i++ {
		out = a.Execute("simulate")
	}
	for i := home.Consensus; i < target.Consensus; i++ {
		out = a.Execute("drift")
	}
	if target.Observer != home.Observer {
		out = a.Execute("observe " + target.Observer)
	}
	require.Contains(t, out, "This is the reality the clue describes")
	snap = a.Snapshot()
	require.True(t, snap.Objectives[0].Solved)
	require.NotNil(t, snap.Goal, "now the beacon guides you to the place")
	require.Equal(t, target.Location, snap.Goal.Location)
	require.NotContains(t, snap.Objectives[0].Label, "“", "said plainly now")
}

func TestClues_HintGivesItAwayForAPrice(t *testing.T) {
	a := expeditionApp(t, day, &memBests{})
	out := a.Execute("hint")
	require.Contains(t, out, "The clue points to")
	require.InDelta(t, facade.HintCost, a.SessionEntity().CumulativeCost(), 0.001)
	require.True(t, a.Snapshot().Objectives[0].Solved)
	require.NotNil(t, a.Snapshot().Goal)
	require.Contains(t, a.Execute("hint"), "You know where", "only paid for once")
	require.InDelta(t, facade.HintCost, a.SessionEntity().CumulativeCost(), 0.001)
}

func TestUnlocks_EachMoveLearnedOpensTheWayToTheNext(t *testing.T) {
	wallet := &memWallet{w: game.Wallet{Credit: 200}}
	a := gameApp(t, day, &memBests{}, true, facade.WithWallet(wallet))
	s := a.SessionEntity()
	home := s.Coordinate()
	snap := a.Snapshot()
	require.Len(t, snap.Locked, len(game.Learnable), "only travel, observe and drift to begin with")
	require.Equal(t, "Wanderer", snap.Rank)
	require.InDelta(t, game.RankOf(0).EnergyCap, snap.EnergyMax, 0.001)
	for _, o := range s.Targets() {
		require.Equal(t, home.Simulation, o.Simulation)
		require.Equal(t, home.Quantum, o.Quantum, "the day's expedition needs only the moves you know")
	}
	out := a.Execute("shift")
	require.Contains(t, out, "don't know how to shift")
	require.Contains(t, out, "learn to simulate first")
	require.Equal(t, home.OntoAddress(), s.Coordinate().OntoAddress(), "refused: nothing moved")
	require.Contains(t, a.Execute("simulate"), "A shard of its rift lies at")
	require.Contains(t, a.Execute("moves"), "Still to learn")

	for i, mode := range game.Learnable {
		shard, ok := a.NextShard()
		require.True(t, ok)
		require.Equal(t, mode, shard.Mode)
		require.NotNil(t, a.Snapshot().Shard)
		if mode == universe.MathematicalShift {
			// Its shard lies in another universe, and that crossing needs a
			// permit: 200 credit to start and 20 for each move learned buys it.
			require.Contains(t, a.Execute("universe"), "needs a permit")
			require.Contains(t, a.Execute("buy permit universe"), "You hold the universe permit")
			require.Equal(t, 0, wallet.w.Credit)
		}
		reach(t, a, home, shard.Where)
		require.True(t, a.Snapshot().Shard.Here, "%s's shard lies here: at %s", mode, s.Coordinate().ShortOntoAddress())
		out := a.Execute("take")
		require.Contains(t, out, "teaches you", mode)
		rank := game.RankOf(i + 1)
		require.Contains(t, out, "You are a "+rank.Title)
		require.Equal(t, rank.Title, a.Snapshot().Rank)
		require.InDelta(t, rank.EnergyCap, a.Snapshot().EnergyMax, 0.001, "a larger pool")
		require.InDelta(t, rank.EnergyCap, a.Snapshot().RemainingEnergy, 0.001, "filled")
		goHome(t, a)
		require.Equal(t, "home", s.Location())
	}
	require.Empty(t, a.Snapshot().Locked)
	require.Nil(t, a.Snapshot().Shard)
	require.Equal(t, "Geometer", a.Snapshot().Rank)
	require.NotContains(t, a.Execute("mathematical"), "don't know", "every move learned")
	require.Contains(t, a.Execute("moves"), "mathematical")
}

func TestUnlocks_KeptAndOffOutsideTheGame(t *testing.T) {
	store := &memUnlocks{}
	a := gameApp(t, day, &memBests{}, true)
	require.Contains(t, a.Execute("shift"), "don't know")
	a.Execute("game off")
	require.NotContains(t, a.Execute("shift"), "don't know", "outside a game, every move is free to make")
	require.Empty(t, a.Snapshot().Locked)
	require.Empty(t, a.Snapshot().Rank)

	// Learned moves are kept, and the rank with them.
	store.saved = []universe.TravelModeVO{universe.SimulationEntry}
	cfg := bootstrap.Config{DataFile: filepath.Join(t.TempDir(), "locations.json"), StartLocation: "home", Game: true}
	state, err := bootstrap.Bootstrap(cfg)
	require.NoError(t, err)
	opts := append(bootstrap.AppOptions(cfg, state), facade.WithUnlocks(store))
	b, err := facade.New(state.Universe, state.Repo, state.StartID, navigation.NewBFSPathfinder(), universe.NewClusterLocationGenerator(), opts...)
	require.NoError(t, err)
	require.Len(t, b.Snapshot().Locked, len(game.Learnable)-1)
	require.Equal(t, string(universe.QuantumShift), b.Snapshot().Shard.Mode)
	require.Equal(t, "Diver", b.Snapshot().Rank)
}

// memWallet keeps a wallet in memory.
type memWallet struct{ w game.Wallet }

func (m *memWallet) Load() (game.Wallet, error) { return m.w, nil }
func (m *memWallet) Save(w game.Wallet) error {
	m.w = w
	return nil
}

// memUnlocks keeps learned moves in memory.
type memUnlocks struct{ saved []universe.TravelModeVO }

func (m *memUnlocks) Load() ([]universe.TravelModeVO, error) { return m.saved, nil }
func (m *memUnlocks) Save(modes []universe.TravelModeVO) error {
	m.saved = append([]universe.TravelModeVO(nil), modes...)
	return nil
}

func TestUnlocks_TakeOneThingWhereTwoLie(t *testing.T) {
	// On this day the first artefact lies where the first shard does.
	a := gameApp(t, time.Date(2026, 11, 26, 12, 0, 0, 0, time.UTC), &memBests{}, true)
	s := a.SessionEntity()
	shard, _ := a.NextShard()
	require.Equal(t, shard.Where.OntoAddress(), s.Targets()[0].OntoAddress(), "the test's premise")
	reach(t, a, s.Coordinate(), shard.Where)
	require.Contains(t, a.Execute("take shard"), "teaches you")
	require.Empty(t, s.Carrying(), "only the shard")
	require.NotNil(t, a.Snapshot().ArtefactHere)
	require.Contains(t, a.Execute("take artefact"), "You take")
	require.NotEmpty(t, s.Carrying())
	require.Contains(t, a.Execute("take everything"), "Usage")
}

// snareApp is the real game with every move known, and a snare of kind in
// every reality three drifts from consensus.
func snareApp(t *testing.T, kind universe.RealityTrap) *facade.App {
	t.Helper()
	cfg := bootstrap.Config{DataFile: filepath.Join(t.TempDir(), "locations.json"), StartLocation: "home", Game: true, UnlockAll: true}
	state, err := bootstrap.Bootstrap(cfg)
	require.NoError(t, err)
	opts := append(bootstrap.AppOptions(cfg, state), facade.WithClock(func() time.Time { return day }),
		facade.WithSnareRule(func(c universe.CoordinateVO) universe.RealityTrap {
			if c.Consensus == 3 {
				return kind
			}
			return universe.NoRealityTrap
		}))
	a, err := facade.New(state.Universe, state.Repo, state.StartID, navigation.NewBFSPathfinder(), universe.NewClusterLocationGenerator(), opts...)
	require.NoError(t, err)
	return a
}

func driftThrice(a *facade.App) string {
	a.Execute("drift")
	a.Execute("drift")
	return a.Execute("drift")
}

func TestSnares_ObserverLock(t *testing.T) {
	a := snareApp(t, universe.ObserverLock)
	s := a.SessionEntity()
	out := driftThrice(a)
	require.Contains(t, out, "observer lock")
	creature := s.Coordinate().Observer
	require.Contains(t, universe.LockCreatures, creature, "pulled into a creature's senses")
	require.Equal(t, creature, a.Snapshot().Snare.Creature)
	require.Contains(t, a.Execute("shift"), "caught in a")
	require.Contains(t, a.Execute("observe back"), "hold you to this place")
	a.Execute("travel park")
	out = a.Execute("observe back")
	require.Contains(t, out, "free of the observer lock")
	require.Equal(t, "Human", s.Coordinate().Observer)
	require.Nil(t, a.Snapshot().Snare)
	require.NotContains(t, a.Execute("shift"), "caught")
}

func TestSnares_TimeEddy(t *testing.T) {
	a := snareApp(t, universe.TimeEddy)
	require.Contains(t, driftThrice(a), "time eddy")
	require.Contains(t, a.Execute("shift"), "turning in circles")
	a.Execute("travel park")
	a.Execute("travel home")
	require.Contains(t, a.Execute("shift"), "1 more journey")
	require.Contains(t, a.Execute("travel park"), "circle closes")
	require.Contains(t, a.Execute("shift"), "free of the time eddy")
}

func TestSnares_ConsensusCollapse(t *testing.T) {
	a := snareApp(t, universe.ConsensusCollapse)
	s := a.SessionEntity()
	require.Contains(t, driftThrice(a), "consensus collapse")
	out := a.Execute("shift")
	require.Contains(t, out, "a level further from consensus")
	require.Equal(t, 4, s.Coordinate().Consensus, "the rift drifted you too")
	require.Equal(t, "Q1", s.Coordinate().Quantum)
}

func TestSnares_SigmaLeak(t *testing.T) {
	a := snareApp(t, universe.SigmaLeak)
	s := a.SessionEntity()
	a.Execute("drift")
	a.Execute("drift")
	before := s.Debt()
	require.Contains(t, a.Execute("drift"), "σ leak")
	require.InDelta(t, before+3*4+facade.LeakJolt, s.Debt(), 0.001, "a jolt of debt on arrival")
	before = s.Debt()
	a.Execute("travel park")
	require.InDelta(t, before+3*(3*4), s.Debt(), 0.001, "three times the debt while you stay")
}

func TestSnares_HomeFreesYouAndEachSpringsOnce(t *testing.T) {
	a := snareApp(t, universe.TimeEddy)
	require.Contains(t, driftThrice(a), "time eddy")
	goHome(t, a)
	require.Nil(t, a.Snapshot().Snare, "home always gets you out")
	require.NotContains(t, driftThrice(a), "time eddy", "a reality's snare springs once a game")
	require.Nil(t, a.Snapshot().Snare)
}

func TestSnares_NeverOnTheWay(t *testing.T) {
	// Every reality snared: still, the direct route to each objective is clear.
	cfg := bootstrap.Config{DataFile: filepath.Join(t.TempDir(), "locations.json"), StartLocation: "home", Game: true, UnlockAll: true}
	state, err := bootstrap.Bootstrap(cfg)
	require.NoError(t, err)
	opts := append(bootstrap.AppOptions(cfg, state), facade.WithClock(func() time.Time { return day }),
		facade.WithSnareRule(func(universe.CoordinateVO) universe.RealityTrap { return universe.TimeEddy }))
	a, err := facade.New(state.Universe, state.Repo, state.StartID, navigation.NewBFSPathfinder(), universe.NewClusterLocationGenerator(), opts...)
	require.NoError(t, err)
	play(t, a, false)
	require.True(t, a.Snapshot().Won, "no snare on the way")
	require.Equal(t, 3, a.Snapshot().Stars)
	// A wrong turn is.
	a.Execute("daily")
	a.Execute("hubble")
	require.NotNil(t, a.Snapshot().Snare)
}

// memJournal keeps the field journal in memory.
type memJournal struct{ saved game.Journal }

func (m *memJournal) Load() (game.Journal, error) { return m.saved, nil }
func (m *memJournal) Save(j game.Journal) error   { m.saved = j; return nil }

func TestJournal_PhotographOdditiesFillIt(t *testing.T) {
	store := &memJournal{}
	a := snareApp(t, universe.NoRealityTrap)
	opt := facade.WithJournal(store)
	opt(a)
	require.Contains(t, a.Execute("photograph"), "Nothing out of the ordinary", "home is ordinary")

	a.Execute("shift")
	snap := a.Snapshot()
	require.NotEmpty(t, snap.Journal.New, "something odd here to photograph")
	out := a.Execute("photograph")
	require.Contains(t, out, "Click")
	require.Contains(t, out, "Achievement: Shutterbug")
	require.Empty(t, a.Snapshot().Journal.New)
	require.Contains(t, a.Execute("photograph"), "already has everything odd here")
	require.Equal(t, 1, a.Snapshot().Journal.Score, "quantum oddities score 1")

	// Branch by branch: the page's title, and a deep dive.
	var all string
	for i := 0; i < 4; i++ {
		all += a.Execute("shift")
		all += a.Execute("photograph")
	}
	require.Contains(t, all, "Achievement: Branch-walker")
	require.Contains(t, all, "Achievement: Deep diver", "five levels from home")
	require.Contains(t, a.Execute("journal"), "Quantum branches")
	require.NotEmpty(t, store.saved.Photos, "kept")
	require.Contains(t, store.saved.Achievements, "page-quantum")

	// Kept between runs.
	b := snareApp(t, universe.NoRealityTrap)
	facade.WithJournal(store)(b)
	require.Equal(t, a.Snapshot().Journal.Score, b.Snapshot().Journal.Score)
	require.Contains(t, b.Snapshot().Journal.Achievements, "Shutterbug")
}

func TestAchievements_SlippedTheSnare(t *testing.T) {
	a := snareApp(t, universe.TimeEddy)
	driftThrice(a)
	goHome(t, a)
	// Freed by going home through the confirm step, outside Execute: the next
	// command notices.
	require.Contains(t, a.Execute("where"), "Achievement: Slipped the snare")
	require.Contains(t, a.Execute("journal"), "Slipped the snare")
}

// collapseApp is the real game with every move known, a clock the test
// moves on, and every reality two quantum branches out unstable.
func collapseApp(t *testing.T, clock *time.Time) *facade.App {
	t.Helper()
	cfg := bootstrap.Config{DataFile: filepath.Join(t.TempDir(), "locations.json"), StartLocation: "home", Game: true, UnlockAll: true}
	state, err := bootstrap.Bootstrap(cfg)
	require.NoError(t, err)
	opts := append(bootstrap.AppOptions(cfg, state), facade.WithClock(func() time.Time { return *clock }),
		facade.WithSnareRule(func(universe.CoordinateVO) universe.RealityTrap { return universe.NoRealityTrap }),
		facade.WithUnstableRule(func(c universe.CoordinateVO) bool { return c.Quantum == "Q2" && c.Consensus == 1 }))
	a, err := facade.New(state.Universe, state.Repo, state.StartID, navigation.NewBFSPathfinder(), universe.NewClusterLocationGenerator(), opts...)
	require.NoError(t, err)
	return a
}

func TestCollapse_RiftsCloseThenItThrowsYouHome(t *testing.T) {
	clock := day
	a := collapseApp(t, &clock)
	s := a.SessionEntity()
	a.Execute("drift")
	a.Execute("shift")
	out := a.Execute("shift")
	require.Contains(t, out, "coming apart")
	snap := a.Snapshot()
	require.NotNil(t, snap.Collapse)
	require.Equal(t, clock.Add(facade.CollapseTime).UnixMilli(), snap.Collapse.EndsAt)
	require.Less(t, snap.Collapse.Closes["hubble"], snap.Collapse.Closes["shift back"], "the far-reaching close first")

	// Twenty seconds on: the furthest rifts have closed; ordinary travel goes on.
	clock = clock.Add(20 * time.Second)
	require.Contains(t, a.Execute("hubble"), "That rift has closed")
	require.Contains(t, a.Execute("travel park"), "Arrived")
	require.NotNil(t, a.Snapshot().Collapse, "still coming apart")

	// At the end, thrown home.
	clock = clock.Add(45 * time.Second)
	out = a.Execute("where")
	require.Contains(t, out, "comes apart round you")
	require.Equal(t, "home", s.Location())
	require.Nil(t, a.Snapshot().Collapse)
}

func TestCollapse_OutInTime(t *testing.T) {
	clock := day
	a := collapseApp(t, &clock)
	a.Execute("drift")
	a.Execute("shift")
	require.Contains(t, a.Execute("shift"), "coming apart")
	clock = clock.Add(30 * time.Second)
	out := a.Execute("shift back")
	require.Contains(t, out, "You're out")
	require.Contains(t, out, "Achievement: Out in time")
	require.Nil(t, a.Snapshot().Collapse)
	clock = clock.Add(time.Hour)
	require.NotContains(t, a.Execute("where"), "comes apart", "gone for good once you're out")
}

// selfApp is the real game with every move known and another you of kind
// in every reality two quantum branches out.
func selfApp(t *testing.T, kind universe.OtherSelf) *facade.App {
	t.Helper()
	cfg := bootstrap.Config{DataFile: filepath.Join(t.TempDir(), "locations.json"), StartLocation: "home", Game: true, UnlockAll: true}
	state, err := bootstrap.Bootstrap(cfg)
	require.NoError(t, err)
	opts := append(bootstrap.AppOptions(cfg, state), facade.WithClock(func() time.Time { return day }),
		facade.WithSnareRule(func(universe.CoordinateVO) universe.RealityTrap { return universe.NoRealityTrap }),
		facade.WithUnstableRule(func(universe.CoordinateVO) bool { return false }),
		facade.WithOtherSelfRule(func(c universe.CoordinateVO) universe.OtherSelf {
			if c.Quantum == "Q2" {
				return kind
			}
			return universe.NoOtherSelf
		}))
	a, err := facade.New(state.Universe, state.Repo, state.StartID, navigation.NewBFSPathfinder(), universe.NewClusterLocationGenerator(), opts...)
	require.NoError(t, err)
	return a
}

func TestOtherSelves_HelpOnceAGame(t *testing.T) {
	a := selfApp(t, universe.SelfGift)
	s := a.SessionEntity()
	require.Contains(t, a.Execute("talk"), "no one here")
	a.Execute("shift")
	require.Nil(t, a.Snapshot().Self)
	a.Execute("shift")
	require.NotNil(t, a.Snapshot().Self)
	require.False(t, a.Snapshot().Self.Spoken)
	before := s.RemainingEnergy()
	out := a.Execute("talk")
	require.Contains(t, out, "Another you")
	require.Contains(t, out, "Achievement: Strange meeting")
	require.Greater(t, s.RemainingEnergy(), before, "a gift of energy")
	require.True(t, a.Snapshot().Self.Spoken)
	require.Contains(t, a.Execute("talk"), "all they can", "once a game")
}

func TestOtherSelves_HintAnchorWarning(t *testing.T) {
	a := selfApp(t, universe.SelfHint)
	a.Execute("shift")
	a.Execute("shift")
	out := a.Execute("talk")
	require.Contains(t, out, "From home it's", "which way the reality you're after lies")
	target := a.SessionEntity().Target()
	require.Contains(t, out, target.Location)

	b := selfApp(t, universe.SelfAnchor)
	b.Execute("shift")
	b.Execute("shift")
	debt := b.SessionEntity().Debt()
	require.Greater(t, debt, 0.0)
	b.Execute("talk")
	require.Less(t, b.SessionEntity().Debt(), debt, "steadied")

	c := selfApp(t, universe.SelfWarning)
	c.Execute("shift")
	c.Execute("shift")
	require.Contains(t, c.Execute("talk"), "rift")
}

func TestGameState_KeptAndRestoredMidGame(t *testing.T) {
	a := snareApp(t, universe.TimeEddy)
	driftThrice(a)
	require.NotNil(t, a.Snapshot().Snare)
	a.Execute("hint")
	kept := a.GameState()
	data, err := json.Marshal(kept)
	require.NoError(t, err)

	b := snareApp(t, universe.TimeEddy)
	var st facade.GameState
	require.NoError(t, json.Unmarshal(data, &st))
	// The map the game was played on comes with it (the repository's job);
	// here the same starter map, grown the same way.
	driftThrice(b)
	b.RestoreGame(st)
	require.Equal(t, a.Snapshot().Location, b.Snapshot().Location)
	require.Equal(t, a.Snapshot().Debt, b.Snapshot().Debt)
	require.Equal(t, a.Snapshot().Objectives, b.Snapshot().Objectives, "the clue still solved")
	require.Equal(t, a.Snapshot().Snare, b.Snapshot().Snare, "the snare still holds")
	require.Contains(t, b.Execute("shift"), "turning in circles")
}
