package game

import "github.com/petherin/onto/internal/domain/universe"

// The field journal: the oddities a traveller has photographed
// (universe.Oddities), page by page, one page for the realities each move
// reaches. Rarer finds, from realities harder to reach, score more. A page's
// title is earned at Page.Title's count; the realities of the universe and
// mathematics, beyond any traveller's energy, have pages but no titles.

// Page is a page of the journal: the realities one move reaches.
type Page struct {
	Mode    universe.TravelModeVO
	Name    string
	Title   string // earned at TitleAt photographs ("" for none)
	TitleAt int
	Points  int // each oddity on it scores
}

// Pages are the journal's pages, in order.
var Pages = []Page{
	{universe.QuantumShift, "Quantum branches", "Branch-walker", 5, 1},
	{universe.ConsensusShift, "Drifted consensus", "Dissenter", 4, 1},
	{universe.ObserverShift, "Other senses", "Many-eyed", 5, 1},
	{universe.SimulationEntry, "Simulations", "Glitch-hunter", 4, 2},
	{universe.TimeShift, "Other times", "Time-tourist", 3, 2},
	{universe.HubbleShift, "Distant Hubble volumes", "Far-voyager", 1, 5},
	{universe.UniverseShift, "Other universes", "", 0, 10},
	{universe.MathematicalShift, "Other mathematics", "", 0, 20},
}

// PageOf is the page for mode's realities.
func PageOf(mode universe.TravelModeVO) (Page, bool) {
	for _, p := range Pages {
		if p.Mode == mode {
			return p, true
		}
	}
	return Page{}, false
}

// Achievement is a milestone of a traveller's.
type Achievement struct {
	ID, Title, Text string
}

// Achievements are the milestones there are, besides the pages' titles
// (which are achievements too: "page-" and the page's mode).
var Achievements = []Achievement{
	{"first-photo", "Shutterbug", "Photographed your first oddity"},
	{"all-moves", "Pathfinder", "Learned every reality move a traveller can"},
	{"slipped", "Slipped the snare", "Got free of a snare"},
	{"perfect-day", "Perfect day", "Three stars on a daily expedition"},
	{"deep", "Deep diver", "Five levels of reality away from home at once"},
	{"thrown", "Thrown out", "Pushed your luck until reality threw you home"},
	{"escaped", "Out in time", "Got out of a reality as it came apart"},
	{"met-yourself", "Strange meeting", "Talked to another you"},
}

// AchievementByID is the achievement id names: one of Achievements, or a
// page's title.
func AchievementByID(id string) (Achievement, bool) {
	for _, a := range Achievements {
		if a.ID == id {
			return a, true
		}
	}
	for _, p := range Pages {
		if p.Title != "" && id == "page-"+string(p.Mode) {
			return Achievement{id, p.Title, "Photographed " + itoa(p.TitleAt) + " oddities of " + p.Name}, true
		}
	}
	for n := range Ranks {
		if id == TrialKey(n) {
			return TrialAchievement(n), true
		}
	}
	return Achievement{}, false
}

func itoa(n int) string {
	if n < 10 {
		return string(rune('0' + n))
	}
	return itoa(n/10) + string(rune('0'+n%10))
}

// Journal is a traveller's field journal: the oddities photographed (by
// visual name) and the achievements earned (by id).
type Journal struct {
	Photos       []string `json:"photos"`
	Achievements []string `json:"achievements"`
}
