package facade

import (
	"fmt"

	"github.com/petherin/onto/internal/domain/exploration"
)

// Reality debt (exploration.DebtPerLevel): the further from home, the
// faster it builds; home pays it off.

// WithRealityDebt puts reality debt in force while a game is played.
func WithRealityDebt() Option {
	return func(a *App) { a.rules.realityDebt = true }
}

// DebtState names how the reality holds you at a given debt: steady,
// unsettled (no energy comes back), slipping (every move costs more).
func DebtState(debt float64) string {
	switch {
	case debt >= exploration.DebtSlipping:
		return "slipping"
	case debt >= exploration.DebtUnsettled:
		return "unsettled"
	default:
		return "steady"
	}
}

// debtNews says what the last command did to the reality's hold on you
// (debt was before before it): a warning as it crosses each threshold, the
// relief of home, or, at exploration.DebtLimit, being thrown home.
func (a *App) debtNews(before float64) string {
	s := a.session
	if !s.DebtOn() {
		return ""
	}
	debt := s.Debt()
	switch {
	case debt >= exploration.DebtLimit:
		return a.throwHome()
	case debt >= exploration.DebtSlipping && before < exploration.DebtSlipping:
		return fmt.Sprintf("\n\nReality is slipping around you (debt %.0f of %.0f): every move now costs %.0f more. Head home before it throws you out.",
			debt, exploration.DebtLimit, exploration.SlipSurcharge)
	case debt >= exploration.DebtUnsettled && before < exploration.DebtUnsettled:
		return fmt.Sprintf("\n\nReality grows unsettled around you (debt %.0f of %.0f): no energy comes back until you go home.",
			debt, exploration.DebtLimit)
	case debt == 0 && before > 0 && s.Location() == a.homeID:
		return "\n\nHome: your reality debt is paid off."
	}
	return ""
}

// throwHome is what happens when the reality can hold you no longer: you
// are thrown home, the long way round (and charged for it), and what you
// were carrying falls back to where you found it.
func (a *App) throwHome() string {
	dropped := a.session.Drop()
	msg := fmt.Sprintf("\n\nReality can't hold you any longer (debt %.0f): it throws you home.", a.session.Debt())
	if dropped != "" {
		msg += fmt.Sprintf(" %s slips from your grasp; it's back where you found it.", capitalise(dropped))
	}
	return msg + "\n\n" + a.GoHomeConfirm()
}

// debtLine is the debt's line in 'where'.
func (a *App) debtLine() string {
	s := a.session
	if !s.DebtOn() {
		return ""
	}
	return fmt.Sprintf("\n\nReality debt\n%.0f of %.0f — %s (builds faster the further from home, and while carrying; home pays it off)",
		s.Debt(), exploration.DebtLimit, DebtState(s.Debt()))
}
