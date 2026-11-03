package facade

import (
	"fmt"
	"math/rand"
	"strings"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// QuestBuildAttempts bounds how many random quests buildRandomQuest draws while
// looking for one completable within the energy cap. If none of these attempts fits,
// generation gives up rather than looping forever.
const QuestBuildAttempts = 50

// NoAffordableQuestMessage is returned by NewQuest when no quest the objective
// pool can produce fits within the energy cap.
const NoAffordableQuestMessage = "No quest in the objective pool fits the current energy cap — try larger energy (ONTO_ENERGY_MAX) or cheaper objectives (ONTO_OBJECTIVES)."

// energyInForce reports whether a finite energy limit constrains this game. A
// configured max of zero (the default) means unlimited spending — no limit is
// in force — as opposed to finite energy spent down to nothing, which is still
// "in force" but exhausted. Quest affordability keys off this so "no limit" is
// never confused with "no energy left".
func (a *App) energyInForce() bool { return a.energyMax > 0 }

// newSession builds a session at the given position and applies the configured
// game rules (energy pool and quest chain), so New and Reset stay consistent. An
// explicit targets chain wins; failing that, a random affordable quest is drawn
// from the objective pool when one is configured. If no pooled quest fits the
// energy cap the session simply starts with no objective.
func (a *App) newSession(location string, coord universe.CoordinateVO) *exploration.Entity {
	s := exploration.NewEntity(location, coord)
	if a.energyInForce() {
		s.SetEnergy(a.energyMax, a.energyRegen)
	}
	switch {
	case len(a.targets) > 0:
		s.SetTargets(a.targets)
	case len(a.objectivePool) > 0:
		if chain, ok := a.buildRandomQuest(a.energyMax); ok {
			s.SetTargets(chain)
		}
	}
	return s
}

// CanRollQuest reports whether 'quest' can roll a new quest: only when an
// objective pool is configured (ONTO_OBJECTIVES, game mode on). Otherwise the
// quest is fixed and 'quest' just says so, so delivery layers can hide the
// action.
func (a *App) CanRollQuest() bool { return len(a.objectivePool) > 0 }

// NewQuest re-rolls the quest chain from the configured objective pool, resetting
// objective progress (and the win flag) while keeping the current position and
// running cost — so re-rolling mid-journey starts a fresh objective without a
// full reset. With no pool configured (a fixed quest, or game mode off) it is a
// no-op that reports the quest is fixed. Affordability is measured against the
// energy still remaining (not the original cap), so once finite energy has been
// spent down to nothing no quest fits and the current quest is left unchanged
// with the reason reported.
func (a *App) NewQuest() string {
	if len(a.objectivePool) == 0 {
		return "No objective pool configured — the quest is fixed."
	}
	chain, ok := a.buildRandomQuest(a.session.RemainingEnergy())
	if !ok {
		return NoAffordableQuestMessage
	}
	a.session.SetTargets(chain)
	var b strings.Builder
	fmt.Fprintf(&b, "New quest — %d objectives:", len(chain))
	for i, t := range chain {
		fmt.Fprintf(&b, "\n  %d. %s", i+1, t.ShortOntoAddress())
	}
	b.WriteString("\nReach each in order, returning home after each; the last return home wins.")
	return b.String()
}

// buildRandomQuest samples a quest chain from the objective pool that can be
// completed within the given energy cap: between QuestSizeMin and QuestSizeMax
// distinct objectives (fewer when the pool is smaller), in random order, without
// replacement. It draws up to QuestBuildAttempts candidates and returns the first
// whose round-trip par is within cap. When no finite energy pool is in force
// (unlimited spending — see energyInForce) affordability never binds, so the
// first draw is always accepted; this is distinct from finite energy under which
// no draw fits. Callers pass the energy affordability should key off — the full
// cap for a fresh session, the remaining energy for a mid-game re-roll — so
// exhausted energy (0 remaining) accepts nothing. It returns ok=false when the
// pool is empty or, with energy in force, no attempt fits it — so the caller can
// report that no affordable quest exists rather than installing an impossible
// one.
func (a *App) buildRandomQuest(energy float64) ([]universe.CoordinateVO, bool) {
	if len(a.objectivePool) == 0 {
		return nil, false
	}
	for attempt := 0; attempt < QuestBuildAttempts; attempt++ {
		chain := sampleQuest(a.objectivePool)
		if !a.energyInForce() || a.chainPar(chain) <= energy {
			return chain, true
		}
	}
	return nil, false
}

// sampleQuest draws one random quest chain from the pool: between QuestSizeMin and
// QuestSizeMax distinct objectives (fewer when the pool is smaller), in random
// order. Sampling is without replacement, so no objective repeats within a chain.
func sampleQuest(pool []universe.CoordinateVO) []universe.CoordinateVO {
	n := len(pool)
	if n == 0 {
		return nil
	}
	shuffled := append([]universe.CoordinateVO(nil), pool...)
	rand.Shuffle(n, func(i, j int) { shuffled[i], shuffled[j] = shuffled[j], shuffled[i] })
	size := QuestSizeMin + rand.Intn(QuestSizeMax-QuestSizeMin+1)
	if size > n {
		size = n
	}
	return shuffled[:size]
}
