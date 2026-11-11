package facade

import (
	"fmt"
	"strings"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// The field journal (game.Pages): 'photograph' notes the oddities where you
// stand, 'journal' reads it back; and the achievements (game.Achievements),
// announced as they are earned. Both are kept between runs in a
// JournalStore.

// JournalStore keeps the field journal between runs of the app. Load returns
// an empty journal, not an error, when nothing has been kept yet.
type JournalStore interface {
	Load() (game.Journal, error)
	Save(game.Journal) error
}

// WithJournal keeps the field journal and achievements in store.
func WithJournal(store JournalStore) Option {
	return func(a *App) {
		a.progress.journalStore = store
		if store == nil {
			return
		}
		if j, err := store.Load(); err == nil {
			a.progress.journal = game.NotebookOf(j)
		}
	}
}

// notebook is the field journal in play (an empty one to begin with).
func (a *App) notebook() *game.Notebook {
	if a.progress.journal == nil {
		a.progress.journal = game.NotebookOf(game.Journal{})
	}
	return a.progress.journal
}

// saveJournal keeps the journal, if there is somewhere to.
func (a *App) saveJournal() {
	if a.progress.journalStore == nil {
		return
	}
	_ = a.progress.journalStore.Save(a.notebook().Journal())
}

// oddityOf is the catalogue's entry for a visual.
func oddityOf(visual string) (universe.OddityVO, bool) {
	for _, o := range universe.Oddities() {
		if o.Visual == visual {
			return o, true
		}
	}
	return universe.OddityVO{}, false
}

// unphotographed are the oddities where you stand not yet in the journal.
func (a *App) unphotographed() []universe.OddityVO {
	var out []universe.OddityVO
	for _, note := range universe.SceneNotes(a.session.Coordinate()) {
		for _, v := range note.Visuals {
			if o, ok := oddityOf(v); ok && !a.notebook().Has(v) {
				out = append(out, o)
			}
		}
	}
	return out
}

// Photograph notes the oddities where you stand in the field journal.
func (a *App) Photograph() string {
	if len(universe.SceneNotes(a.session.Coordinate())) == 0 {
		return "Nothing out of the ordinary here to photograph: try another reality."
	}
	fresh := a.unphotographed()
	if len(fresh) == 0 {
		return "Your journal already has everything odd here. Somewhere else, perhaps."
	}
	var b strings.Builder
	b.WriteString("📷 Click.")
	points := 0
	for _, o := range fresh {
		a.notebook().Add(o.Visual)
		page, _ := game.PageOf(o.Mode)
		points += page.Points
		fmt.Fprintf(&b, "\n  %s (+%d, %s)", o.Text, page.Points, page.Name)
	}
	b.WriteString(a.earn(points, "the photographs"))
	b.WriteString(a.award("first-photo"))
	for _, p := range game.Pages {
		if p.Title != "" && a.pageCount(p.Mode) >= p.TitleAt {
			b.WriteString(a.award("page-" + string(p.Mode)))
		}
	}
	a.saveJournal()
	return b.String()
}

// pageCount is how many of a page's oddities are photographed.
func (a *App) pageCount(mode universe.TravelModeVO) int { return a.notebook().PageCount(mode) }

// journalScore is the journal's score, and how many oddities it holds.
func (a *App) journalScore() (score, count int) { return a.notebook().Score() }

// JournalText reads the field journal back, page by page.
func (a *App) JournalText() string {
	score, count := a.journalScore()
	var b strings.Builder
	fmt.Fprintf(&b, "Field journal: %d of %d oddities photographed, %d points.", count, len(universe.Oddities()), score)
	for _, p := range game.Pages {
		total := 0
		for _, o := range universe.Oddities() {
			if o.Mode == p.Mode {
				total++
			}
		}
		fmt.Fprintf(&b, "\n\n%s (%d of %d, %d each)", p.Name, a.pageCount(p.Mode), total, p.Points)
		if p.Title != "" {
			if a.notebook().Earned("page-" + string(p.Mode)) {
				fmt.Fprintf(&b, " — title earned: %s", p.Title)
			} else {
				fmt.Fprintf(&b, " — %s at %d", p.Title, p.TitleAt)
			}
		}
		for _, o := range universe.Oddities() {
			if o.Mode == p.Mode && a.notebook().Has(o.Visual) {
				fmt.Fprintf(&b, "\n  • %s", o.Text)
			}
		}
	}
	var got []string
	for _, id := range a.earnedIDs() {
		if ach, ok := game.AchievementByID(id); ok {
			got = append(got, ach.Title)
		}
	}
	if len(got) > 0 {
		fmt.Fprintf(&b, "\n\nAchievements: %s.", strings.Join(got, ", "))
	}
	return b.String()
}

// earnedIDs are the achievements earned, in order.
func (a *App) earnedIDs() []string { return a.notebook().EarnedIDs() }

// award earns an achievement, announcing it ("" if already earned).
func (a *App) award(id string) string {
	ach, ok := a.notebook().Earn(id)
	if !ok {
		return ""
	}
	a.saveJournal()
	return fmt.Sprintf("\n\n🏅 Achievement: %s — %s.", ach.Title, ach.Text) + a.earn(game.CreditPerAchievement, "the achievement")
}

// achievementNews awards what the last command earned (given whether the
// game was won before it, and what it said).
func (a *App) achievementNews(wonBefore bool, out string) string {
	if a.play.gameOff || !a.GameMode() {
		return ""
	}
	var b strings.Builder
	if a.session.Coordinate().NestingDepth() >= 5 {
		b.WriteString(a.award("deep"))
	}
	if a.liveSnare(); a.play.freed {
		a.play.freed = false
		b.WriteString(a.award("slipped"))
	}
	if strings.Contains(out, "throws you home") {
		b.WriteString(a.award("thrown"))
	}
	if a.rules.unlocks && len(a.Locked()) == 0 {
		b.WriteString(a.award("all-moves"))
	}
	if !wonBefore && a.session.Won() && strings.HasPrefix(a.play.questKey, "daily-") && game.Stars(a.session.CumulativeCost(), a.objectivePar()) == game.MaxStars {
		b.WriteString(a.award("perfect-day"))
	}
	return b.String()
}

// JournalSnapshot is the field journal at a glance: its score, how many
// oddities it holds of how many, those where you stand still to photograph,
// and the titles and achievements earned.
type JournalSnapshot struct {
	Score        int
	Photos       int
	Total        int
	New          []OddityNote
	Achievements []string
}

// OddityNote is an oddity: its visual name and its sentence.
type OddityNote struct {
	Visual string
	Text   string
}

func (a *App) journalSnapshot() JournalSnapshot {
	score, count := a.journalScore()
	j := JournalSnapshot{Score: score, Photos: count, Total: len(universe.Oddities())}
	for _, o := range a.unphotographed() {
		j.New = append(j.New, OddityNote{Visual: o.Visual, Text: o.Text})
	}
	for _, id := range a.earnedIDs() {
		if ach, ok := game.AchievementByID(id); ok {
			j.Achievements = append(j.Achievements, ach.Title)
		}
	}
	return j
}
