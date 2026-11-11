package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Credit (game.Wallet): earned by winning, photographing, achievements and
// moves learned; spent on a larger energy pool and the permits the dearest
// crossings need.

// WalletStore keeps the wallet between runs of the app. Load returns an
// empty wallet, not an error, when nothing has been kept yet.
type WalletStore interface {
	Load() (game.Wallet, error)
	Save(game.Wallet) error
}

// WithWallet lets the traveller earn and spend credit while a game is
// played, keeping the wallet in store (nil keeps it for this run only).
func WithWallet(store WalletStore) Option {
	return func(a *App) {
		a.progress.wallet = &game.Wallet{}
		a.progress.walletStore = store
		if store == nil {
			return
		}
		if w, err := store.Load(); err == nil {
			*a.progress.wallet = w
		}
	}
}

// creditOn reports whether credit is earned and spent in this game.
func (a *App) creditOn() bool { return a.progress.wallet != nil && !a.play.gameOff }

// Wallet is the traveller's wallet (ok=false when there is no credit in
// this game).
func (a *App) Wallet() (game.Wallet, bool) {
	if !a.creditOn() {
		return game.Wallet{}, false
	}
	return *a.progress.wallet, true
}

func (a *App) saveWallet() {
	if a.progress.walletStore != nil {
		_ = a.progress.walletStore.Save(*a.progress.wallet)
	}
}

// earn adds n credit for why, saying so ("" when there is none to earn).
func (a *App) earn(n int, why string) string {
	if !a.creditOn() || n <= 0 {
		return ""
	}
	a.progress.wallet.Credit += n
	a.saveWallet()
	return fmt.Sprintf("\n💰 +%d credit for %s (%d in all).", n, why, a.progress.wallet.Credit)
}

// winCredit earns the credit a won expedition is worth.
func (a *App) winCredit() string {
	stars := game.Stars(a.session.CumulativeCost(), a.objectivePar())
	return a.earn(game.WinCredit(stars, strings.HasPrefix(a.play.questKey, "daily-")), "the expedition")
}

// barred refuses a move not yet learned, or a crossing without its permit
// ("" when it may go ahead).
func (a *App) barred(mode universe.TravelModeVO) string {
	if !a.knows(mode) {
		return a.notYet(mode)
	}
	return a.permitNeeded(mode)
}

// permitNeeded refuses a crossing that needs a permit not yet held, saying
// what it costs ("" when it may go ahead). Permits are needed only while
// moves are learned and credit earned.
func (a *App) permitNeeded(mode universe.TravelModeVO) string {
	p, ok := game.PermitFor(mode)
	if !ok || !a.creditOn() || !a.rules.unlocks || a.progress.wallet.HasPermit(mode) {
		return ""
	}
	return fmt.Sprintf("You know the way, but the %s crossing needs a permit: %d credit ('buy permit %s'; you have %d).", p.Name, p.Price, p.Name, a.progress.wallet.Credit)
}

// Credit says what is in the wallet, and what credit buys.
func (a *App) Credit() string {
	w, ok := a.Wallet()
	if !ok {
		return "There is no credit to earn outside a game where moves are learned."
	}
	var b strings.Builder
	fmt.Fprintf(&b, "You have %d credit.", w.Credit)
	b.WriteString("\nEarned by winning expeditions (10 a star, twice that on the daily), new photographs (their page's points), achievements (25) and moves learned (20).")
	if price, ok := w.PoolPrice(); ok {
		fmt.Fprintf(&b, "\nbuy pool — a quarter more energy than your rank gives (level %d of %d): %d credit.", w.Pool+1, game.MaxPoolLevel, price)
	} else {
		b.WriteString("\nYour pool is as large as credit can make it.")
	}
	for _, p := range game.Permits {
		if w.HasPermit(p.Mode) {
			fmt.Fprintf(&b, "\nYou hold the %s permit.", p.Name)
		} else {
			fmt.Fprintf(&b, "\nbuy permit %s — the %s crossing, once you know it: %d credit.", p.Name, p.Name, p.Price)
		}
	}
	return b.String()
}

// Buy spends credit on what: "pool", or "permit <name>".
func (a *App) Buy(what string) string {
	if !a.creditOn() {
		return a.Credit()
	}
	fields := strings.Fields(what)
	switch {
	case len(fields) == 1 && fields[0] == "pool":
		return a.buyPool()
	case len(fields) == 2 && fields[0] == "permit":
		for _, p := range game.Permits {
			if p.Name == fields[1] {
				return a.buyPermit(p)
			}
		}
	}
	return "Usage: buy pool | buy permit universe | buy permit mathematical ('credit' lists prices)"
}

func (a *App) buyPool() string {
	price, ok := a.progress.wallet.PoolPrice()
	if !ok {
		return "Your pool is as large as credit can make it."
	}
	if a.progress.wallet.Credit < price {
		return fmt.Sprintf("A larger pool costs %d credit; you have %d.", price, a.progress.wallet.Credit)
	}
	a.progress.wallet.Credit -= price
	a.progress.wallet.Pool++
	a.saveWallet()
	if a.energyInForce() {
		a.session.RaiseMaxEnergy(a.energyCap())
	}
	return fmt.Sprintf("Your energy pool grows to %.0f (level %d of %d). %d credit left.", a.energyCap(), a.progress.wallet.Pool, game.MaxPoolLevel, a.progress.wallet.Credit)
}

func (a *App) buyPermit(p game.Permit) string {
	if a.progress.wallet.HasPermit(p.Mode) {
		return fmt.Sprintf("You already hold the %s permit.", p.Name)
	}
	if a.progress.wallet.Credit < p.Price {
		return fmt.Sprintf("The %s permit costs %d credit; you have %d.", p.Name, p.Price, a.progress.wallet.Credit)
	}
	a.progress.wallet.Credit -= p.Price
	a.progress.wallet.Permits = append(a.progress.wallet.Permits, p.Mode)
	a.saveWallet()
	msg := fmt.Sprintf("You hold the %s permit now. %d credit left.", p.Name, a.progress.wallet.Credit)
	if !a.knows(p.Mode) {
		msg += " You have still to learn the move ('moves')."
	}
	return msg
}
