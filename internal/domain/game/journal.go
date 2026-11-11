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

// Notebook is the field journal in play: the oddities photographed (by
// visual name) and the achievements earned (by id), read from a kept
// Journal and kept as one again.
type Notebook struct {
	photos, earned map[string]bool
}

// NotebookOf opens the journal kept as j.
func NotebookOf(j Journal) *Notebook {
	n := &Notebook{photos: map[string]bool{}, earned: map[string]bool{}}
	for _, v := range j.Photos {
		n.photos[v] = true
	}
	for _, id := range j.Achievements {
		n.earned[id] = true
	}
	return n
}

// Has reports whether the oddity visual is photographed.
func (n *Notebook) Has(visual string) bool { return n.photos[visual] }

// Add photographs the oddity visual.
func (n *Notebook) Add(visual string) { n.photos[visual] = true }

// PageCount is how many of the oddities of mode's page are photographed.
func (n *Notebook) PageCount(mode universe.TravelModeVO) int {
	c := 0
	for _, o := range universe.Oddities() {
		if o.Mode == mode && n.photos[o.Visual] {
			c++
		}
	}
	return c
}

// Score is the journal's score (each oddity its page's points), and how
// many oddities it holds.
func (n *Notebook) Score() (score, count int) {
	for _, o := range universe.Oddities() {
		if n.photos[o.Visual] {
			page, _ := PageOf(o.Mode)
			score += page.Points
			count++
		}
	}
	return score, count
}

// Earned reports whether the achievement id is earned.
func (n *Notebook) Earned(id string) bool { return n.earned[id] }

// Earn earns the achievement id, reporting whether it is newly earned (and
// one there is).
func (n *Notebook) Earn(id string) (Achievement, bool) {
	ach, ok := AchievementByID(id)
	if !ok || n.earned[id] {
		return Achievement{}, false
	}
	n.earned[id] = true
	return ach, true
}

// EarnedIDs are the achievements earned, in order: the achievements, then
// the pages' titles, then the ranks proven.
func (n *Notebook) EarnedIDs() []string {
	var out []string
	for _, id := range allAchievementIDs() {
		if n.earned[id] {
			out = append(out, id)
		}
	}
	return out
}

// Journal is the notebook to keep.
func (n *Notebook) Journal() Journal {
	var j Journal
	for _, o := range universe.Oddities() {
		if n.photos[o.Visual] {
			j.Photos = append(j.Photos, o.Visual)
		}
	}
	j.Achievements = n.EarnedIDs()
	return j
}

// allAchievementIDs are every achievement there is, in order: the
// achievements, the pages' titles, the ranks proven.
func allAchievementIDs() []string {
	var out []string
	for _, a := range Achievements {
		out = append(out, a.ID)
	}
	for _, p := range Pages {
		if p.Title != "" {
			out = append(out, "page-"+string(p.Mode))
		}
	}
	for n := range Ranks {
		out = append(out, TrialKey(n))
	}
	return out
}
