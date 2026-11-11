package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/universe"
)

// Clues: an expedition's artefact is described by what its reality is like
// ("the Park — “Every clock runs a minute fast.”"), not by its address. You
// work out which reality fits from the scene notes, the rifts' peeks and what
// you see through them. Arriving anywhere in that reality solves the clue (and
// the beacon then guides you to the place); 'hint' gives it away for a price.

// HintCost is what 'hint' costs: the reality the current clue describes.
const HintCost = 25.0

// clueLevels is how many levels of each axis a clue's telltale is told apart
// from.
const clueLevels = 4

// solved reports whether objective i's reality is known: found by arriving
// in it, given by a hint, or the objective is done or isn't a clue at all.
func (a *App) solved(i int) bool {
	finds := a.session.Finds()
	return i < 0 || i >= len(finds) || finds[i] == "" || i < a.session.ObjectiveIndex() || a.play.revealed[i]
}

// clueFor describes where c is by what its reality is like, as things
// seen there: "the Park — “Every clock runs a minute fast.” “You see by
// echo: …”".
func clueFor(c universe.CoordinateVO, homeLocation string) string {
	place := c.Location
	if place == homeLocation {
		place = "home"
	}
	tells := universe.Telltales(c, clueLevels)
	if len(tells) == 0 {
		return place
	}
	quoted := make([]string, len(tells))
	for i, t := range tells {
		quoted[i] = "“" + strings.TrimSpace(t) + "”"
	}
	return place + " — " + strings.Join(quoted, " ")
}

// homeLocation is the name of home's place.
func (a *App) homeLocation() string {
	if home, ok := a.univ.GetLocation(a.homeID); ok {
		return home.Coordinate.Location
	}
	return ""
}

// clueNews notices when the traveller arrives in the reality the current
// clue describes, solving it.
func (a *App) clueNews() string {
	s := a.session
	i := s.ObjectiveIndex()
	if a.solved(i) || s.Carrying() != "" {
		return ""
	}
	target := s.Target()
	if !s.Coordinate().SamePhysicalReality(target) {
		return ""
	}
	a.reveal(i)
	if s.AtFind() {
		return fmt.Sprintf("\n\nThis is the reality the clue describes, and %s lies somewhere here.", s.Find())
	}
	return fmt.Sprintf("\n\nThis is the reality the clue describes: %s lies at %s. Follow the beacon.", s.Find(), target.Location)
}

func (a *App) reveal(i int) {
	if a.play.revealed == nil {
		a.play.revealed = map[int]bool{}
	}
	a.play.revealed[i] = true
}

// Hint gives away the reality the current clue describes, for HintCost.
func (a *App) Hint() string {
	s := a.session
	i := s.ObjectiveIndex()
	if s.Find() == "" || s.Carrying() != "" {
		return "There's no clue to solve just now."
	}
	if a.solved(i) {
		return fmt.Sprintf("You know where %s lies: %s.", s.Find(), a.placeInWords(s.Target()))
	}
	if msg, ok := a.afford("take a hint", HintCost); !ok {
		return msg
	}
	s.Pay(HintCost, "hint")
	a.reveal(i)
	return fmt.Sprintf("The clue points to %s. (%.0f)", a.placeInWords(s.Target()), HintCost)
}
