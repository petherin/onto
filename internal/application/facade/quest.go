package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// NoAffordableQuestMessage is returned by NewQuest when no quest the objective
// pool can produce fits within the energy cap.
const NoAffordableQuestMessage = "No quest in the objective pool fits the current energy cap — try larger energy (ONTO_ENERGY_MAX) or cheaper objectives (ONTO_OBJECTIVES)."

// energyInForce reports whether a finite energy limit constrains this game. A
// configured max of zero (the default) means unlimited spending — no limit is
// in force — as opposed to finite energy spent down to nothing, which is still
// "in force" but exhausted. Quest affordability keys off this so "no limit" is
// never confused with "no energy left".
func (a *App) energyInForce() bool { return !a.play.gameOff && a.rules.energyMax > 0 }

// newSession builds a session at the given position and applies the configured
// game rules (energy pool and quest chain), so New and Reset stay consistent. An
// explicit targets chain wins; failing that, a random affordable quest is drawn
// from the objective pool when one is configured. If no pooled quest fits the
// energy cap the session simply starts with no objective.
func (a *App) newSession(location string, coord universe.CoordinateVO) *exploration.Entity {
	s := exploration.NewEntity(location, coord)
	if !a.play.gameOff {
		a.applyGameRules(s)
	}
	return s
}

// applyGameRules gives s a full energy pool and a fresh quest from the
// configured rules.
func (a *App) applyGameRules(s *exploration.Entity) {
	if a.energyInForce() {
		s.SetEnergy(a.energyCap(), a.regen())
	}
	s.EnableDebt(a.rules.realityDebt)
	s.EnableStrain(a.rules.realityDebt)
	s.SetDebtRate(a.debtRate())
	a.play.questKey, a.play.questLabel = "", ""
	a.play.revealed = nil
	a.play.snare, a.play.sprung, a.play.spoken = nil, nil, nil
	switch {
	case len(a.rules.targets) > 0:
		s.SetTargets(a.rules.targets)
	case len(a.rules.objectivePool) > 0:
		if chain, ok := a.buildRandomQuest(a.energyCap()); ok {
			s.SetTargets(chain)
		}
	case a.rules.expeditions:
		a.applyDailyExpedition(s)
	}
}

// CanRollQuest reports whether 'quest' can roll a new quest: only when an
// objective pool is configured (ONTO_OBJECTIVES, game mode on). Otherwise the
// quest is fixed and 'quest' just says so, so delivery layers can hide the
// action.
func (a *App) CanRollQuest() bool {
	return !a.play.gameOff && (len(a.rules.objectivePool) > 0 || (a.rules.expeditions && len(a.rules.targets) == 0))
}

// NewQuest re-rolls the quest chain from the configured objective pool, resetting
// objective progress (and the win flag) while keeping the current position and
// running cost — so re-rolling mid-journey starts a fresh objective without a
// full reset. With no pool configured (a fixed quest, or game mode off) it is a
// no-op that reports the quest is fixed. Affordability is measured against the
// energy still remaining (not the original cap), so once finite energy has been
// spent down to nothing no quest fits and the current quest is left unchanged
// with the reason reported.
func (a *App) NewQuest() string {
	if len(a.rules.objectivePool) == 0 && a.rules.expeditions && len(a.rules.targets) == 0 {
		return a.NewExpedition()
	}
	if len(a.rules.objectivePool) == 0 {
		return "No objective pool configured — the quest is fixed."
	}
	chain, ok := a.buildRandomQuest(a.session.RemainingEnergy())
	if !ok {
		return NoAffordableQuestMessage
	}
	a.session.SetTargets(chain)
	a.play.questKey, a.play.questLabel = "", ""
	var b strings.Builder
	fmt.Fprintf(&b, "New quest — %d objectives:", len(chain))
	for i, t := range chain {
		fmt.Fprintf(&b, "\n  %d. %s", i+1, t.ShortOntoAddress())
	}
	b.WriteString("\nReach each in order, returning home after each; the last return home wins.")
	return b.String()
}

// buildRandomQuest draws a quest chain from the objective pool that can be
// completed with the given energy (game.DrawQuest): its round-trip par must fit
// within energy. Callers pass the energy affordability should key off — the
// full cap for a fresh session, the remaining energy for a mid-game re-roll — so
// exhausted energy (0 remaining) accepts nothing. When no finite energy pool is
// in force (unlimited spending — see energyInForce) affordability never binds,
// so the first draw is always accepted.
func (a *App) buildRandomQuest(energy float64) ([]universe.CoordinateVO, bool) {
	return game.DrawQuest(a.rules.objectivePool, func(chain []universe.CoordinateVO) bool {
		return !a.energyInForce() || a.chainPar(chain) <= energy
	})
}
