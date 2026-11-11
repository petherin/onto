package facade_test

import (
	"testing"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/require"
)

// rankApp is a game for a traveller who has learned the first n moves, with
// every permit.
func rankApp(t *testing.T, n int, wallet *memWallet, extra ...facade.Option) *facade.App {
	t.Helper()
	learned := &memUnlocks{saved: append([]universe.TravelModeVO(nil), game.Learnable[:n]...)}
	wallet.w.Permits = []universe.TravelModeVO{universe.UniverseShift, universe.MathematicalShift}
	opts := append([]facade.Option{facade.WithUnlocks(learned), facade.WithWallet(wallet)}, extra...)
	return gameApp(t, day, &memBests{}, true, opts...)
}

func TestTrials_EachRanksPlayedThroughAndProven(t *testing.T) {
	for n := range game.Ranks {
		wallet := &memWallet{}
		a := rankApp(t, n, wallet)
		r := game.RankOf(n)
		info := a.Snapshot().RankInfo
		require.NotNil(t, info)
		require.Equal(t, r.Title, info.Title)
		require.False(t, info.Proven)

		out := a.Execute("trial")
		require.Contains(t, out, "The trial of the "+r.Title, out)
		require.Len(t, a.SessionEntity().Targets(), game.TrialSize(n))
		require.InDelta(t, facade.DefaultRegenPerMove+game.RegenBonus(n), a.SessionEntity().RegenPerMove(), 0.001, "more back each move")
		require.InDelta(t, game.DebtFactor(n), a.SessionEntity().DebtRate(), 0.001, "a steadier footing")

		out = play(t, a, true)
		require.True(t, a.Snapshot().Won, "%s's trial won\n%s", r.Title, out)
		require.Contains(t, out, r.Title+" proven")
		require.Contains(t, out, "credit for the trial")
		require.True(t, a.Snapshot().RankInfo.Proven)

		// Proven once: another run earns no second title.
		require.Contains(t, a.Execute("trial"), "passed this trial already")
		credit := wallet.w.Credit
		out = play(t, a, true)
		require.NotContains(t, out, "credit for the trial")
		require.NotContains(t, out, "proven")
		require.GreaterOrEqual(t, wallet.w.Credit, credit)
	}
}

func TestTrials_OnlyWhereMovesAreLearned(t *testing.T) {
	free := gameApp(t, day, &memBests{}, false)
	require.Contains(t, free.Execute("trial"), "Trials are for")
	require.Nil(t, free.Snapshot().RankInfo)
}

func TestTrials_ProvenIsKeptBetweenGames(t *testing.T) {
	journal := &memJournal{}
	wallet := &memWallet{}
	a := rankApp(t, 0, wallet, facade.WithJournal(journal))
	a.Execute("trial")
	require.Contains(t, play(t, a, true), "Wanderer proven")

	again := rankApp(t, 0, wallet, facade.WithJournal(journal))
	require.True(t, again.Snapshot().RankInfo.Proven, "still proven after the game is reopened")
	again.Execute("trial")
	credit := wallet.w.Credit
	out := play(t, again, true)
	require.NotContains(t, out, "credit for the trial", "and not paid for twice")
	require.GreaterOrEqual(t, wallet.w.Credit, credit)
}
