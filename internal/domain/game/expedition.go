package game

import (
	"hash/fnv"
	"math/rand"
	"time"

	"github.com/petherin/onto/internal/domain/universe"
)

// An expedition is a quest whose objectives are artefacts to recover: each
// lies in some place in some reality, to be found there, taken, and carried
// home. The daily expedition is the same for everyone on a given day (seeded
// by the date); any other is drawn at random.

// Artefact is a thing an expedition sends you to recover. Kind says what
// shape it is, for a view to draw it.
type Artefact struct {
	Name string
	Kind string
}

// Artefacts are the things expeditions send you for.
var Artefacts = []Artefact{
	{"the brass key", "key"},
	{"a jar of bottled starlight", "jar"},
	{"the clockmaker's last cog", "cog"},
	{"a map of somewhere else", "map"},
	{"a stone that hums", "stone"},
	{"the lantern that never went out", "lantern"},
	{"a ticket for a tram that never ran", "ticket"},
	{"a book with your name in it", "book"},
	{"a bell that rings underwater", "bell"},
	{"a compass that points home", "compass"},
	{"a feather from a bird that never was", "feather"},
	{"a pocket watch running backwards", "watch"},
}

// ArtefactKind returns the kind of the named artefact, or "" for a name that
// isn't one.
func ArtefactKind(name string) string {
	for _, a := range Artefacts {
		if a.Name == name {
			return a.Kind
		}
	}
	return ""
}

// Objective is one thing an expedition asks for: Artefact (Name "" for a
// plain waypoint) to be recovered at Where.
type Objective struct {
	Where    universe.CoordinateVO
	Artefact Artefact
}

// ExpeditionSizeMin and ExpeditionSizeMax bound how many artefacts an
// expedition asks for.
const (
	ExpeditionSizeMin = 2
	ExpeditionSizeMax = 3
)

// SearchCost is what it costs to search a place for its artefact rather than
// find it by looking (the walk view): enough that finding it yourself is how
// a run earns three stars.
const SearchCost = 30.0

// twist is one way a reality an artefact lies in differs from home's, and
// the reality moves it takes to get there.
type twist struct {
	apply func(c *universe.CoordinateVO)
	needs []universe.TravelModeVO
}

func quantum(level string) twist {
	return twist{func(c *universe.CoordinateVO) { c.Quantum = level }, []universe.TravelModeVO{universe.QuantumShift}}
}
func sim(depth int) twist {
	return twist{func(c *universe.CoordinateVO) { c.Simulation = depth }, []universe.TravelModeVO{universe.SimulationEntry}}
}
func consensus(level int) twist {
	return twist{func(c *universe.CoordinateVO) { c.Consensus = level }, []universe.TravelModeVO{universe.ConsensusShift}}
}
func observer(name string) twist {
	return twist{func(c *universe.CoordinateVO) { c.Observer = name }, []universe.TravelModeVO{universe.ObserverShift}}
}
func level(axis *universe.AxisSpec, n int) twist {
	return twist{func(c *universe.CoordinateVO) { *c = axis.WithLevel(*c, n) }, []universe.TravelModeVO{axis.Mode}}
}
func both(a, b twist) twist {
	return twist{func(c *universe.CoordinateVO) { a.apply(c); b.apply(c) }, append(append([]universe.TravelModeVO(nil), a.needs...), b.needs...)}
}

// twists are the realities artefacts are found in: the nearer quantum
// branches, a simulation or two deep, consensus drifting, the world as
// another creature senses it, and a few of those together. (The Hubble
// volume, universe and mathematics are too dear for a round trip on a full
// energy pool.)
var twists = []twist{
	quantum("Q1"), quantum("Q2"), quantum("Q3"),
	sim(1), sim(2),
	consensus(1), consensus(2),
	observer("bat"), observer("dog"), observer("owl"), observer("bee"),
	both(quantum("Q1"), sim(1)), both(quantum("Q2"), consensus(1)), both(sim(1), observer("cat")),
}

// knownTwists are the twists every move of which known allows (all, for a
// nil known).
func knownTwists(known func(universe.TravelModeVO) bool) []twist {
	var out []twist
	for _, t := range twists {
		ok := true
		for _, m := range t.needs {
			if known != nil && !known(m) {
				ok = false
			}
		}
		if ok {
			out = append(out, t)
		}
	}
	return out
}

// DailySeed is the seed of the day's expedition: the same for everyone on
// that date (in UTC).
func DailySeed(day time.Time) int64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte("onto daily " + day.UTC().Format("2006-01-02")))
	return int64(h.Sum64() >> 1)
}

// DailyKey names a day's expedition, for its personal best.
func DailyKey(day time.Time) string { return "daily-" + day.UTC().Format("2006-01-02") }

// DrawExpedition draws an expedition from seed: between ExpeditionSizeMin and
// ExpeditionSizeMax artefacts, each at a different place (from places, the
// names of the places in home's reality that can be walked to) in a different
// reality, the realities twisted from home. fits accepts or refuses the
// chain of waypoints (on its par); up to QuestBuildAttempts expeditions are
// tried before giving up (ok=false). Only realities reached by moves known
// allows are used (any, for a nil known). The same seed, home, places and
// moves always give the same expedition.
func DrawExpedition(seed int64, home universe.CoordinateVO, places []string, known func(universe.TravelModeVO) bool, fits func([]universe.CoordinateVO) bool) ([]Objective, bool) {
	twists := knownTwists(known)
	if len(places) == 0 || len(twists) == 0 {
		return nil, false
	}
	r := rand.New(rand.NewSource(seed)) //nolint:gosec // a game's seeded draw, not security
	for attempt := 0; attempt < QuestBuildAttempts; attempt++ {
		n := ExpeditionSizeMin + r.Intn(ExpeditionSizeMax-ExpeditionSizeMin+1)
		artefacts := r.Perm(len(Artefacts))
		ts := r.Perm(len(twists))
		objectives := make([]Objective, 0, n)
		where := make([]universe.CoordinateVO, 0, n)
		for i := 0; i < n && i < len(ts); i++ {
			c := home
			c.Location = places[r.Intn(len(places))]
			twists[ts[i]].apply(&c)
			objectives = append(objectives, Objective{Where: c, Artefact: Artefacts[artefacts[i%len(artefacts)]]})
			where = append(where, c)
		}
		if fits(where) {
			return objectives, true
		}
	}
	return nil, false
}

// Best is the best result on a quest: the most stars, and the lowest cost
// for them.
type Best struct {
	Stars int     `json:"stars"`
	Cost  float64 `json:"cost"`
	Par   float64 `json:"par"`
}

// Beats reports whether b is a better result than other: more stars, or as
// many for less.
func (b Best) Beats(other Best) bool {
	if b.Stars != other.Stars {
		return b.Stars > other.Stars
	}
	return b.Cost < other.Cost
}
