package facade_test

import (
	"testing"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/require"
)

func TestCredit_EarnedByWinningAndPhotographing(t *testing.T) {
	wallet := &memWallet{}
	a := gameApp(t, day, &memBests{}, true, facade.WithWallet(wallet))
	snap := a.Snapshot()
	require.True(t, snap.CreditOn)
	require.Zero(t, snap.Credit)

	out := play(t, a, false)
	require.True(t, a.Snapshot().Won, out)
	stars := a.Snapshot().Stars
	require.Contains(t, out, "credit for the expedition")
	require.GreaterOrEqual(t, wallet.w.Credit, game.WinCredit(stars, true), "the daily pays double")

	before := wallet.w.Credit
	a.Execute("drift")
	out = a.Execute("photograph")
	require.Contains(t, out, "credit for the photographs")
	require.Greater(t, wallet.w.Credit, before)
	require.Equal(t, wallet.w.Credit, a.Snapshot().Credit)
	require.Contains(t, a.Execute("credit"), "buy pool")
}

func TestCredit_BuysALargerPool(t *testing.T) {
	wallet := &memWallet{w: game.Wallet{Credit: 30}}
	a := gameApp(t, day, &memBests{}, true, facade.WithWallet(wallet))
	base := game.RankOf(0).EnergyCap
	a.Execute("drift")
	left := a.Snapshot().RemainingEnergy

	out := a.Execute("buy pool")
	require.Contains(t, out, "grows to 250")
	require.Equal(t, 5, wallet.w.Credit)
	require.Equal(t, 1, wallet.w.Pool)
	require.InDelta(t, base*1.25, a.Snapshot().EnergyMax, 0.001)
	require.InDelta(t, left+base*0.25, a.Snapshot().RemainingEnergy, 0.001, "the extra is added, not a refill")
	require.Contains(t, a.Execute("buy pool"), "costs 100 credit; you have 5")
	require.Equal(t, 1, wallet.w.Pool, "refused: nothing spent")

	// Kept: the next game starts on the larger pool.
	b := gameApp(t, day, &memBests{}, true, facade.WithWallet(wallet))
	require.InDelta(t, base*1.25, b.Snapshot().EnergyMax, 0.001)
}

func TestCredit_PermitsOnlyWhereMovesAreLearned(t *testing.T) {
	wallet := &memWallet{w: game.Wallet{Credit: 400}}
	a := gameApp(t, day, &memBests{}, true, facade.WithWallet(wallet))
	out := a.Execute("buy permit universe")
	require.Contains(t, out, "You hold the universe permit")
	require.Contains(t, out, "still to learn the move")
	require.True(t, wallet.w.HasPermit(universe.UniverseShift))
	require.Contains(t, a.Execute("buy permit universe"), "already hold")
	require.Contains(t, a.Execute("buy permit mathematical"), "costs 1500")
	require.Contains(t, a.Execute("buy something"), "Usage")

	// With every move known from the start, nothing needs a permit, and
	// there is no credit at all.
	free := gameApp(t, day, &memBests{}, false)
	require.False(t, free.Snapshot().CreditOn)
	require.NotContains(t, free.Execute("universe"), "permit")

	// Outside a game, no credit either.
	a.Execute("game off")
	require.False(t, a.Snapshot().CreditOn)
	require.NotContains(t, a.Execute("universe"), "permit")
}
