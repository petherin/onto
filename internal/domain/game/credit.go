package game

import "github.com/petherin/onto/internal/domain/universe"

// Credit is earned by playing well and spent on getting further. Winning an
// expedition earns credit by its stars (twice over on the daily), as do a new
// photograph in the field journal (its page's points), each achievement and
// each move learned. It buys a larger energy pool than a rank alone gives,
// and the permits the two dearest crossings need on top of knowing the move.

// What credit is earned for.
const (
	CreditPerStar        = 10 // per star, winning an expedition
	DailyCreditFactor    = 2  // the daily expedition pays this many times over
	CreditPerAchievement = 25
	CreditPerShard       = 20 // learning a move
)

// PoolStep is how much each level of pool bought adds to a rank's pool (a
// quarter more), up to MaxPoolLevel levels.
const (
	PoolStep     = 0.25
	MaxPoolLevel = 4
)

// Permit is a crossing that needs a permit, bought with credit, on top of
// knowing its move.
type Permit struct {
	Mode  universe.TravelModeVO
	Name  string
	Price int
}

// Permits are the crossings that need one.
var Permits = []Permit{
	{universe.UniverseShift, "universe", 300},
	{universe.MathematicalShift, "mathematical", 1500},
}

// PermitFor is the permit mode's crossing needs (ok=false when none).
func PermitFor(mode universe.TravelModeVO) (Permit, bool) {
	for _, p := range Permits {
		if p.Mode == mode {
			return p, true
		}
	}
	return Permit{}, false
}

// Wallet is a traveller's credit, the pool levels bought and the permits
// held, kept between games.
type Wallet struct {
	Credit  int                     `json:"credit"`
	Pool    int                     `json:"pool"`
	Permits []universe.TravelModeVO `json:"permits,omitempty"`
}

// HasPermit reports whether the wallet holds the permit for mode.
func (w Wallet) HasPermit(mode universe.TravelModeVO) bool {
	for _, m := range w.Permits {
		if m == mode {
			return true
		}
	}
	return false
}

// PoolFactor is how many times a rank's pool the pool bought makes it.
func (w Wallet) PoolFactor() float64 { return 1 + PoolStep*float64(w.Pool) }

// PoolPrice is the price of the next level of pool (ok=false at the most).
func (w Wallet) PoolPrice() (int, bool) {
	if w.Pool >= MaxPoolLevel {
		return 0, false
	}
	n := w.Pool + 1
	return 25 * n * n, true
}

// WinCredit is the credit a won expedition earns: by its stars, more on the
// daily.
func WinCredit(stars int, daily bool) int {
	c := stars * CreditPerStar
	if daily {
		c *= DailyCreditFactor
	}
	return c
}
