package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Each rank's challenge and advantages (game.DrawTrial, game.RegenBonus,
// game.DebtFactor): the rank's trial, an expedition into the realities its
// newest move opens, said plainly rather than in clues; and, rank by rank,
// more energy back on every move and reality debt that builds slower.

// TrialCreditPerRank is the credit passing a trial earns, for each rank
// (the Wanderer's trial is rank 1's worth).
const TrialCreditPerRank = 40

// regen is the energy back on every move: the configured amount, and more
// at each rank while the pool is set by rank.
func (a *App) regen() float64 {
	if a.rules.unlocks && a.rules.ranks && !a.play.gameOff {
		return a.rules.energyRegen + game.RegenBonus(a.learnedCount())
	}
	return a.rules.energyRegen
}

// debtRate is how fast reality debt builds: slower at each rank.
func (a *App) debtRate() float64 {
	if a.rules.unlocks && a.rules.ranks && !a.play.gameOff {
		return game.DebtFactor(a.learnedCount())
	}
	return 1
}

// Trial sets out on the trial of the traveller's rank.
func (a *App) Trial() string {
	r, ok := a.Rank()
	if !ok || !a.GameMode() {
		return "Trials are for travellers learning the reality moves, with the game on."
	}
	n := a.learnedCount()
	home, ok := a.univ.GetLocation(a.homeID)
	if !ok {
		return NoAffordableQuestMessage
	}
	objectives, ok := game.DrawTrial(n, home.Coordinate, a.expeditionPlaces(), func(chain []universe.CoordinateVO) bool {
		return !a.energyInForce() || a.chainPar(chain) <= a.energyCap()
	})
	if !ok {
		return NoAffordableQuestMessage
	}
	a.startExpedition(objectives, game.TrialKey(n), "Trial of the "+r.Title)
	for i := range objectives {
		a.reveal(i)
	}
	out := a.expeditionBriefing("The trial of the " + r.Title)
	if a.journalEarned(game.TrialKey(n)) {
		out += "\nYou have passed this trial already; try it again for a better run."
	}
	return out
}

// journalEarned reports whether the achievement id is earned.
func (a *App) journalEarned(id string) bool {
	a.ensureJournal()
	return a.progress.earned[id]
}

// trialNews proves the rank whose trial was just won, the first time, with
// its title and credit.
func (a *App) trialNews() string {
	if !strings.HasPrefix(a.play.questKey, "trial-") {
		return ""
	}
	for n := range game.Ranks {
		if a.play.questKey != game.TrialKey(n) || a.journalEarned(a.play.questKey) {
			continue
		}
		out := a.award(a.play.questKey)
		return out + a.earn(TrialCreditPerRank*(n+1), "the trial")
	}
	return ""
}

// rankAdvantages says what rank n gives beyond a new traveller.
func rankAdvantages(n int) string {
	if n <= 0 {
		return ""
	}
	return fmt.Sprintf("+%.0f energy back on every move, reality debt %.0f%% slower, and %s longer to escape a collapsing reality", game.RegenBonus(n), 100*(1-game.DebtFactor(n)), game.CollapseBonus(n))
}

// strainNews says how hard a reality is to be in on arriving there (the
// higher ranks' challenge: universe.StrainOf).
func (a *App) strainNews(realityBefore string) string {
	s := a.session
	if !s.StrainOn() || realityOf(s.Coordinate()) == realityBefore {
		return ""
	}
	if text := universe.StrainOf(s.Coordinate()).Text; text != "" {
		return "\n\n" + text
	}
	return ""
}

// strainText is the strain of the reality the traveller is in, while in
// force ("" for none).
func (a *App) strainText() string {
	if !a.session.StrainOn() {
		return ""
	}
	return universe.StrainOf(a.session.Coordinate()).Text
}
