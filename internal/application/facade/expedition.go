package facade

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Expeditions: quests whose objectives are artefacts to recover (game.Objective),
// the daily one the same for everyone that day, and personal bests on them.

// BestsStore keeps personal bests between runs of the app, keyed by quest
// (game.DailyKey for a day's expedition). Load returns an empty map, not an
// error, when nothing has been kept yet.
type BestsStore interface {
	Load() (map[string]game.Best, error)
	Save(map[string]game.Best) error
}

// WithDailyExpedition makes the standard quest (when no fixed chain or
// objective pool is configured) the day's expedition, and lets 'quest' roll
// a random expedition.
func WithDailyExpedition() Option {
	return func(a *App) { a.rules.expeditions = true }
}

// WithBests keeps personal bests in store, loading those already kept.
func WithBests(store BestsStore) Option {
	return func(a *App) {
		a.progress.bestsStore = store
		if store == nil {
			return
		}
		if bests, err := store.Load(); err == nil && bests != nil {
			a.progress.bests = bests
		}
	}
}

// WithClock sets what the app takes the time to be (which day's expedition
// is today's); tests pin it.
func WithClock(now func() time.Time) Option {
	return func(a *App) { a.rules.now = now }
}

func (a *App) today() time.Time {
	if a.rules.now != nil {
		return a.rules.now()
	}
	return time.Now()
}

// expeditionPlaces are the places an artefact can lie: those in home's
// reality that can be walked to from home (home included), by name.
func (a *App) expeditionPlaces() []string {
	home, ok := a.univ.GetLocation(a.homeID)
	if !ok {
		return nil
	}
	names := []string{home.Coordinate.Location}
	for _, loc := range a.univ.AllLocations() {
		if loc.ID == home.ID || loc.Generated || !loc.Coordinate.SamePhysicalReality(home.Coordinate) {
			continue
		}
		if _, ok := a.pathfinder.FindRoute(a.univ, home.ID, loc.ID); !ok {
			continue
		}
		if _, ok := a.pathfinder.FindRoute(a.univ, loc.ID, home.ID); !ok {
			continue
		}
		names = append(names, loc.Coordinate.Location)
	}
	sort.Strings(names[1:])
	return names
}

// drawExpedition draws the expedition seeded by seed, affordable on a full
// energy pool when one is in force.
func (a *App) drawExpedition(seed int64) ([]game.Objective, bool) {
	home, ok := a.univ.GetLocation(a.homeID)
	if !ok {
		return nil, false
	}
	return game.DrawExpedition(seed, home.Coordinate, a.expeditionPlaces(), a.knows, func(chain []universe.CoordinateVO) bool {
		return !a.energyInForce() || a.chainPar(chain) <= a.energyCap()
	})
}

// startExpedition sets out from home on objectives with a full energy pool and
// no cost run up, keeping the map: a fair start for a scored run.
func (a *App) startExpedition(objectives []game.Objective, key, label string) {
	home, ok := a.univ.GetLocation(a.homeID)
	if !ok {
		return
	}
	s := exploration.NewEntity(a.homeID, home.Coordinate)
	if a.energyInForce() {
		s.SetEnergy(a.energyCap(), a.regen())
	}
	s.EnableDebt(a.rules.realityDebt)
	s.EnableStrain(a.rules.realityDebt)
	s.SetDebtRate(a.debtRate())
	where := make([]universe.CoordinateVO, len(objectives))
	finds := make([]string, len(objectives))
	for i, o := range objectives {
		where[i], finds[i] = o.Where, o.Artefact.Name
	}
	s.SetQuest(where, finds)
	a.session = s
	a.play.questKey, a.play.questLabel = key, label
	a.play.revealed = nil
	a.play.snare, a.play.sprung, a.play.spoken = nil, nil, nil
}

// applyDailyExpedition installs today's expedition on s (used for a fresh
// session); it reports whether there was one to install.
func (a *App) applyDailyExpedition(s *exploration.Entity) bool {
	day := a.today()
	objectives, ok := a.drawExpedition(game.DailySeed(day))
	if !ok {
		return false
	}
	where := make([]universe.CoordinateVO, len(objectives))
	finds := make([]string, len(objectives))
	for i, o := range objectives {
		where[i], finds[i] = o.Where, o.Artefact.Name
	}
	s.SetQuest(where, finds)
	a.play.questKey, a.play.questLabel = a.dailyKey(day), dailyLabel(day)
	a.play.revealed = nil
	return true
}

// dailyKey names the day's expedition for its personal best. The day's
// expedition is drawn from the realities the moves you know reach, so one
// played knowing more moves is another expedition, with a best of its own.
func (a *App) dailyKey(day time.Time) string {
	key := game.DailyKey(day)
	if n := len(game.Learnable) - len(a.Locked()); a.rules.unlocks && !a.play.gameOff && n < len(game.Learnable) {
		key += fmt.Sprintf("-k%d", n)
	}
	return key
}

func dailyLabel(day time.Time) string {
	return "Daily expedition, " + day.UTC().Format("2 January 2006")
}

// Daily sets out on today's expedition from home.
func (a *App) Daily() string {
	if !a.GameMode() {
		return "Game mode is off — 'game on' to play the daily expedition."
	}
	day := a.today()
	objectives, ok := a.drawExpedition(game.DailySeed(day))
	if !ok {
		return NoAffordableQuestMessage
	}
	a.startExpedition(objectives, a.dailyKey(day), dailyLabel(day))
	return a.expeditionBriefing("Today's expedition")
}

// NewExpedition sets out from home on a fresh random expedition.
func (a *App) NewExpedition() string {
	if !a.GameMode() {
		return "Game mode is off — 'game on' to set out on an expedition."
	}
	objectives, ok := a.drawExpedition(a.today().UnixNano())
	if !ok {
		return NoAffordableQuestMessage
	}
	a.startExpedition(objectives, "", "Expedition")
	return a.expeditionBriefing("A new expedition")
}

// expeditionBriefing describes the expedition just set out on.
func (a *App) expeditionBriefing(title string) string {
	var b strings.Builder
	finds := a.session.Finds()
	fmt.Fprintf(&b, "%s — recover %d artefacts, bringing each one home before setting out for the next:", title, len(finds))
	for i := range finds {
		fmt.Fprintf(&b, "\n  %d. %s", i+1, a.objectiveLabel(i))
	}
	if strings.HasPrefix(a.play.questKey, "trial-") {
		fmt.Fprintf(&b, "\nA trial says plainly where each lies: the test is getting there and back within your pool, ahead of reality's debt ('search' finds an artefact for %.0f). Par %.0f.", game.SearchCost, a.objectivePar())
	} else {
		fmt.Fprintf(&b, "\nEach is described by what its reality is like: find the reality that fits (the rifts' glimpses help; 'hint' gives it away for %.0f), then find the artefact where it lies (in the walk view it is hidden about the place; 'search' finds it for %.0f). Par %.0f.", HintCost, game.SearchCost, a.objectivePar())
	}
	if best, ok := a.progress.bests[a.play.questKey]; ok && a.play.questKey != "" {
		fmt.Fprintf(&b, "\nYour best: %s (%.0f).", starBar(best.Stars), best.Cost)
	}
	return b.String()
}

// objectiveLabel says what objective i asks for: an artefact and where it
// lies, or a waypoint to reach.
func (a *App) objectiveLabel(i int) string {
	targets, finds := a.session.Targets(), a.session.Finds()
	if i < 0 || i >= len(targets) {
		return ""
	}
	if finds[i] != "" && !a.solved(i) {
		return fmt.Sprintf("Recover %s from %s", finds[i], clueFor(targets[i], a.homeLocation()))
	}
	if finds[i] != "" {
		return fmt.Sprintf("Recover %s from %s", finds[i], a.placeInWords(targets[i]))
	}
	return "Reach " + targets[i].ShortOntoAddress()
}

// placeInWords says where c is, in words, as it differs from home: "Kirkstall
// Abbey, as an owl senses it", "the Park in quantum branch Q2, one
// simulation deep".
func (a *App) placeInWords(c universe.CoordinateVO) string {
	home, ok := a.univ.GetLocation(a.homeID)
	if !ok {
		return c.ShortOntoAddress()
	}
	h := home.Coordinate
	var parts []string
	if c.Quantum != h.Quantum {
		parts = append(parts, "in quantum branch "+c.Quantum)
	}
	if c.Simulation != h.Simulation {
		deep := map[int]string{1: "one simulation deep", 2: "two simulations deep", 3: "three simulations deep"}[c.Simulation]
		if deep == "" {
			deep = fmt.Sprintf("%d simulations deep", c.Simulation)
		}
		parts = append(parts, deep)
	}
	if c.Consensus != h.Consensus {
		parts = append(parts, fmt.Sprintf("where consensus has drifted (c%d)", c.Consensus))
	}
	if c.Observer != h.Observer {
		parts = append(parts, "as "+article(c.Observer)+" senses it")
	}
	for _, other := range []bool{c.HubbleVolume != h.HubbleVolume, c.Universe != h.Universe, c.Mathematics != h.Mathematics, !c.Time.Equal(h.Time)} {
		if other {
			return c.ShortOntoAddress()
		}
	}
	place := c.Location
	if place == h.Location {
		place = "home"
	}
	if len(parts) == 0 {
		return place
	}
	if len(parts) == 1 && !strings.HasPrefix(parts[0], "in ") {
		return place + ", " + parts[0]
	}
	return place + " " + strings.Join(parts, ", ")
}

// article puts "a" or "an" before a noun.
func article(noun string) string {
	if noun != "" && strings.ContainsRune("aeiou", rune(strings.ToLower(noun)[0])) {
		return "an " + noun
	}
	return "a " + noun
}

// Take picks up what lies here: what names it ("shard" for a shard of a
// rift, "artefact" for the expedition's), or both, for "". The walk view
// sends the one you reach.
func (a *App) Take(what string) string {
	var shard string
	learned := false
	if what != "artefact" {
		shard, learned = a.takeShard()
	}
	find := a.session.Find()
	if what == "shard" || !a.session.Take() {
		if learned {
			return shard
		}
		return a.nothingHere()
	}
	a.markDirty()
	if learned {
		return fmt.Sprintf("You take %s. %s", find, shard)
	}
	return fmt.Sprintf("You take %s.", find)
}

// Search finds the artefact lying here without looking for it, for
// game.SearchCost.
func (a *App) Search() string {
	if !a.session.AtFind() {
		if _, ok := a.shardHere(); ok {
			if msg, ok := a.afford("search", game.SearchCost); !ok {
				return msg
			}
			a.session.Pay(game.SearchCost, "search")
			shard, _ := a.takeShard()
			return fmt.Sprintf("You search the place. (%.0f) %s", game.SearchCost, shard)
		}
		return a.nothingHere()
	}
	if msg, ok := a.afford("search", game.SearchCost); !ok {
		return msg
	}
	find := a.session.Find()
	a.session.Search(game.SearchCost)
	a.markDirty()
	return fmt.Sprintf("You search the place and find %s. (%.0f)", find, game.SearchCost)
}

func (a *App) nothingHere() string {
	if c := a.session.Carrying(); c != "" {
		return fmt.Sprintf("You're carrying %s — take it home.", c)
	}
	if f := a.session.Find(); f != "" {
		where := clueFor(a.session.Target(), a.homeLocation())
		if a.solved(a.session.ObjectiveIndex()) {
			where = a.placeInWords(a.session.Target())
		}
		return fmt.Sprintf("%s isn't here: it lies at %s.", capitalise(f), where)
	}
	return "There's nothing here to find."
}

func capitalise(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

// recordBest keeps the finished run as the quest's personal best when it is
// one, saying so.
func (a *App) recordBest() string {
	if a.play.questKey == "" {
		return ""
	}
	par := a.objectivePar()
	run := game.Best{Stars: game.Stars(a.session.CumulativeCost(), par), Cost: a.session.CumulativeCost(), Par: par}
	if a.progress.bests == nil {
		a.progress.bests = map[string]game.Best{}
	}
	prev, had := a.progress.bests[a.play.questKey]
	if had && !run.Beats(prev) {
		return fmt.Sprintf("Your best: %s (%.0f).", starBar(prev.Stars), prev.Cost)
	}
	a.progress.bests[a.play.questKey] = run
	if a.progress.bestsStore != nil {
		_ = a.progress.bestsStore.Save(a.progress.bests)
	}
	if had {
		return "A new personal best!"
	}
	return ""
}

// Best returns the personal best on the current quest, if there is one.
func (a *App) Best() (game.Best, bool) {
	if a.play.questKey == "" {
		return game.Best{}, false
	}
	b, ok := a.progress.bests[a.play.questKey]
	return b, ok
}

// Bests lists the personal bests on daily expeditions, latest first.
func (a *App) Bests() string {
	var keys []string
	for k := range a.progress.bests {
		if strings.HasPrefix(k, "daily-") {
			keys = append(keys, k)
		}
	}
	if len(keys) == 0 {
		return "No personal bests yet — 'daily' sets out on today's expedition."
	}
	sort.Sort(sort.Reverse(sort.StringSlice(keys)))
	var b strings.Builder
	b.WriteString("Personal bests on the daily expeditions:")
	for _, k := range keys {
		best := a.progress.bests[k]
		day := strings.TrimPrefix(k, "daily-")
		if i := strings.Index(day, "-k"); i > 0 {
			day = fmt.Sprintf("%s (knowing %s of %d moves)", day[:i], day[i+2:], len(game.Learnable))
		}
		fmt.Fprintf(&b, "\n  %s  %s  %.0f (par %.0f)", day, starBar(best.Stars), best.Cost, best.Par)
	}
	return b.String()
}
