package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// TargetReachedMessage is appended to command output the moment an objective's
// coordinate is first reached; the objective is only banked once the traveller
// returns home.
const TargetReachedMessage = "Objective reached — now return home to complete it."

// WinMessage is appended to command output the moment the objective is
// completed (target reached and back at the start location).
const WinMessage = "You reached your objective and returned home. You win!"

// goalBanner returns the messages for goal-state transitions since the given
// prior state. Each objective is a round trip, so reaching its waypoint prompts
// the return-home step, and only returning home banks it: that announces the
// next objective (in a multi-step chain) or, on the last, the win banner with
// its rating. doneBefore/reachedBefore/wonBefore capture the completed-objective
// count, current-objective-reached flag, and win state before the action.
// It is also appended by GoHomeConfirm, which moves the session outside Execute
// (the two-step home confirmation).
func (a *App) goalBanner(doneBefore int, reachedBefore, wonBefore bool) string {
	var b strings.Builder
	doneNow := a.session.ObjectiveIndex()
	count := a.session.ObjectiveCount()
	targets := a.session.Targets()
	if a.session.ReachedTarget() && !reachedBefore {
		if c := a.session.Carrying(); c != "" {
			fmt.Fprintf(&b, "\n\nYou have %s — now carry it home.", c)
		} else {
			b.WriteString("\n\n" + TargetReachedMessage)
		}
	}
	for i := doneBefore; i < doneNow; i++ {
		if i+1 < count {
			next := "reach " + targets[i+1].ShortOntoAddress()
			if f := a.session.Finds()[i+1]; f != "" {
				next = fmt.Sprintf("recover %s from %s", f, a.placeInWords(targets[i+1]))
			}
			fmt.Fprintf(&b, "\n\nObjective %d of %d complete — next: %s.", i+1, count, next)
		}
	}
	if a.session.Won() && !wonBefore {
		b.WriteString("\n\n" + WinMessage)
		b.WriteString("\n" + a.ratingLine())
		if best := a.recordBest(); best != "" {
			b.WriteString("\n" + best)
		}
		b.WriteString(a.winCredit())
		b.WriteString(a.trialNews())
	}
	return b.String()
}

// objectivePar returns the optimal cost for the live session's objective. It
// reads the session's chain (the single source of truth for the running game) so
// par and progress can never drift apart, and delegates to chainPar. It is 0 when
// no objective is set.
func (a *App) objectivePar() float64 {
	return a.chainPar(a.session.Targets())
}

// chainPar returns the optimal cost of an arbitrary quest chain from home
// (game.Par). It is used both to report the live par and to score candidate
// quests before they are installed, so generation can reject chains that
// cannot be completed within the energy cap.
func (a *App) chainPar(chain []universe.CoordinateVO) float64 {
	return game.Par(a.univ, a.pathfinder, a.homeID, chain)
}

// starBar renders a 0..game.MaxStars rating as filled and empty stars.
func starBar(n int) string {
	if n < 0 {
		n = 0
	}
	if n > game.MaxStars {
		n = game.MaxStars
	}
	return strings.Repeat("★", n) + strings.Repeat("☆", game.MaxStars-n)
}

// ratingLine reports the efficiency rating for a completed run: the star bar
// alongside the actual cost and par.
func (a *App) ratingLine() string {
	par := a.objectivePar()
	cost := a.session.CumulativeCost()
	return fmt.Sprintf("Rating: %s  (%.0f cost / par %.0f)", starBar(game.Stars(cost, par)), cost, par)
}
