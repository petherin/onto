package facade

import (
	"fmt"
	"strings"
)

// GameMode reports whether game rules (an energy pool and a quest) are in
// force. They are when the app was configured with them (bootstrap.GameOptions,
// on unless ONTO_GAME is off) and 'game off' has not switched them off.
func (a *App) GameMode() bool {
	return !a.play.gameOff && (a.rules.energyMax > 0 || len(a.rules.targets) > 0 || len(a.rules.objectivePool) > 0)
}

// SetGameMode turns the game rules on or off for the current session, keeping
// the position, the map and the running cost. Off lifts the energy limit and
// drops the quest, for exploring and testing freely. On starts a fresh game
// from here: a full energy pool and a new quest (the configured rules, or the
// standard ones — DefaultEnergyMax, DefaultRegenPerMove and DefaultQuestChain —
// if the app was started without any). A reset keeps the current choice.
func (a *App) SetGameMode(on bool) string {
	if on == a.GameMode() {
		if on {
			return "Game mode is already on."
		}
		return "Game mode is already off."
	}
	if !on {
		a.play.gameOff = true
		a.session.SetEnergy(0, 0)
		a.session.SetTargets(nil)
		a.session.EnableDebt(false)
		a.session.EnableStrain(false)
		a.play.snare = nil
		return "Game mode off: no energy limit and no objective. Explore freely; 'game on' starts a fresh game from here."
	}
	a.play.gameOff = false
	if a.rules.energyMax <= 0 && len(a.rules.targets) == 0 && len(a.rules.objectivePool) == 0 {
		a.rules.energyMax, a.rules.energyRegen = DefaultEnergyMax, DefaultRegenPerMove
		if home, ok := a.univ.GetLocation(a.homeID); ok {
			a.rules.targets = DefaultQuestChain(home.Coordinate)
		}
	}
	a.applyGameRules(a.session)
	var b strings.Builder
	fmt.Fprintf(&b, "Game mode on: %.0f energy", a.session.RemainingEnergy())
	if targets := a.session.Targets(); len(targets) > 0 {
		names := make([]string, len(targets))
		for i, t := range targets {
			names[i] = t.ShortOntoAddress()
		}
		fmt.Fprintf(&b, ", objectives: %s", strings.Join(names, ", then "))
	}
	b.WriteString(".")
	return b.String()
}

// gameCommand runs 'game', 'game on' or 'game off'.
func (a *App) gameCommand(args string) string {
	switch strings.ToLower(strings.TrimSpace(args)) {
	case "on":
		return a.SetGameMode(true)
	case "off":
		return a.SetGameMode(false)
	case "":
		if a.GameMode() {
			return "Game mode is on. 'game off' lifts the energy limit and drops the objective."
		}
		return "Game mode is off. 'game on' starts a fresh game from here."
	default:
		return "Usage: game [on|off]"
	}
}
