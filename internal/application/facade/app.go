// Package facade provides the application facade: a single App type that
// dispatches user commands to the application and domain layers and formats
// results as strings. It is delivery-mechanism agnostic — no readline, no I/O,
// no terminal assumptions. CLI, web, and test code all depend on this
// package rather than on each other.
package facade

import (
	"fmt"
	"time"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
)

// AppVersion is the human-readable application version string, shown at
// startup by every delivery mechanism (CLI, web).
const AppVersion = "Onto Explorer v0.1"

// SessionEntity returns the underlying exploration session.
// Intended for test introspection.
func (a *App) SessionEntity() *exploration.Entity { return a.session }

// Aggregate returns the underlying universe aggregate.
// Intended for test introspection.
func (a *App) Aggregate() *universe.Aggregate { return a.univ }

// LocationCount returns how many places the map holds. Delivery layers use it
// to cap the map's size without reaching into the domain aggregate.
func (a *App) LocationCount() int { return len(a.univ.AllLocationIDs()) }

// IsDirty reports whether unsaved mutations exist.
func (a *App) IsDirty() bool { return a.dirty }

// LocationLabel returns the current location's short onto address without the
// "onto://" scheme (for example "Leeds/Home" or "Q1/Leeds/Home"). It is a
// presentation-neutral label: the CLI wraps it in its "[…] > " prompt and the
// web sends it to the browser as-is.
func (a *App) LocationLabel() string {
	addr := a.session.Coordinate().ShortOntoAddress()
	return addr[len("onto://"):]
}

// PhysicalDestinationIDs returns the IDs of locations reachable by physical
// travel from the current location, in the same physical reality slice. It is
// a presentation-neutral query; the CLI tab-completer is one consumer.
func (a *App) PhysicalDestinationIDs() []string {
	current := a.session.Coordinate()
	var ids []string
	for _, edge := range a.univ.EdgesFrom(a.session.Location()) {
		if !edge.Mode.IsPhysical() {
			continue
		}
		dest, ok := a.univ.GetLocation(edge.To)
		if ok && current.SamePhysicalReality(dest.Coordinate) {
			ids = append(ids, dest.ID)
		}
	}
	return ids
}

// App is the application facade. It owns the wired-up universe, session,
// repository, and domain services and exposes one method per user command.
// All methods return plain strings; formatting is done here so every delivery
// mechanism (CLI, web) sees the same output without duplication.
type App struct {
	univ              *universe.Aggregate
	session           *exploration.Entity
	repo              universe.Repository
	pathfinder        navigation.PathfinderService
	locationGenerator universe.LocationGeneratorService
	homeID            string
	homeCoord         universe.CoordinateVO // set once by New
	dirty             bool

	// rules are how games are played here, set by the options and kept by
	// Reset; play is the game in progress (beside the session), what
	// GameState keeps between visits; progress is what the traveller has
	// made of every game so far.
	rules    rules
	play     play
	progress progress

	// initialLocations/initialEdges are the map Reset rebuilds: by default
	// the universe as it was at construction (startup), or the built-in base
	// map when WithResetMap is given, so a reset ignores whatever was saved.
	// LocationEntity and EdgeVO are value types, so these slices are an
	// independent copy of the graph.
	initialLocations []universe.LocationEntity
	initialEdges     []universe.EdgeVO
}

// rules are how games are played on this server: the configuration seed,
// captured at construction and reapplied on Reset so a reset session starts
// a fresh game. energyMax of 0 means unlimited (no limit in force — distinct
// from finite energy later spent down to nothing, which is still in force
// but exhausted); see energyInForce. A non-empty targets chain gates the win
// condition. These are configuration only — the live game is the session,
// so read a.session (not these) when reporting current progress.
type rules struct {
	energyMax   float64
	energyRegen float64
	targets     []universe.CoordinateVO
	// objectivePool is the set of candidate objectives from which a random
	// quest chain is built when no explicit targets are configured, and
	// re-rolled by NewQuest. Empty means quests are fixed.
	objectivePool []universe.CoordinateVO
	// expeditions makes the standard quest the day's expedition (artefacts
	// to recover; WithDailyExpedition), and 'quest' roll random ones.
	expeditions bool
	// realityDebt puts reality debt in force while a game is played
	// (WithRealityDebt).
	realityDebt bool
	// unlocks makes some reality moves something to learn (WithUnlocks), and
	// ranks sets the energy pool by rank (WithRanks).
	unlocks bool
	ranks   bool
	// snares lets realities hold traps (WithRealityTraps).
	snares bool
	// Tests' choices of snares, unstable realities and other selves, in
	// place of the universe's.
	snareRule    func(universe.CoordinateVO) universe.RealityTrap
	unstableRule func(universe.CoordinateVO) bool
	selfRule     func(universe.CoordinateVO) universe.OtherSelf
	// now is the time (which day's expedition is today's); nil for the clock.
	now func() time.Time
}

// play is the game in progress, beside the session: what GameState keeps.
type play struct {
	// gameOff is set by 'game off' (SetGameMode): the rules are kept but not
	// applied, to the session or to a reset one.
	gameOff bool
	// questKey names the quest being played, for its personal best
	// (game.DailyKey for a day's expedition; "" for one not kept), and
	// questLabel says what it is.
	questKey, questLabel string
	// revealed marks the objectives (by index) whose clue is solved: the
	// reality found, or given away by a hint.
	revealed map[int]bool
	// snare is the one holding the traveller, sprung the realities already
	// sprung (each springs once a game), freed a snare let go whose
	// achievement is still to award.
	snare  *game.Snare
	sprung map[string]bool
	freed  bool
	// collapsing is the reality coming apart round the traveller (nil for
	// none).
	collapsing *game.Collapse
	// spoken are the realities whose other you has helped this game.
	spoken map[string]bool
}

// progress is what the traveller has made of every game so far, each part
// kept in its store: the moves learned, the wallet, the field journal (the
// oddities photographed and achievements earned, by visual name and id) and
// the personal bests (by quest key).
type progress struct {
	learned      game.Moves
	unlockStore  UnlocksStore
	wallet       *game.Wallet
	walletStore  WalletStore
	journal      *game.Notebook
	journalStore JournalStore
	bests        map[string]game.Best
	bestsStore   BestsStore
}

// New assembles an App from already-wired dependencies. Callers (cmd/ entry
// points) provide a loaded universe, a repository, the start location ID, and
// the domain services.
func New(
	u *universe.Aggregate,
	repo universe.Repository,
	startID string,
	pathfinder navigation.PathfinderService,
	gen universe.LocationGeneratorService,
	opts ...Option,
) (*App, error) {
	loc, ok := u.GetLocation(startID)
	if !ok {
		return nil, fmt.Errorf("start location %q not found in universe", startID)
	}
	a := &App{
		univ:              u,
		repo:              repo,
		pathfinder:        pathfinder,
		locationGenerator: gen,
		homeID:            startID,
		initialLocations:  u.AllLocations(),
		initialEdges:      u.AllEdgesFlat(),
	}
	for _, opt := range opts {
		opt(a)
	}
	a.homeCoord = loc.Coordinate
	a.session = a.newSession(startID, loc.Coordinate)
	return a, nil
}

// HomeCoordinate is where home is, for views that describe realities of their
// own. It never changes after New.
func (a *App) HomeCoordinate() universe.CoordinateVO { return a.homeCoord }

// Reset rebuilds the reset map — the built-in base map when WithResetMap was
// given (as the cmd/ entry points do), otherwise the universe as loaded at
// startup — and returns the session to the start location in base reality,
// discarding every location and edge reality transitions created, including
// any that were saved. It marks the app dirty, so the next save (or the save
// on shutdown) writes the base map over the saved one.
func (a *App) Reset() string {
	fresh := universe.NewAggregate()
	for _, loc := range a.initialLocations {
		if err := fresh.AddLocation(loc); err != nil {
			return fmt.Sprintf("Failed to reset: %v", err)
		}
	}
	for _, e := range a.initialEdges {
		if err := fresh.AddEdge(e); err != nil {
			return fmt.Sprintf("Failed to reset: %v", err)
		}
	}
	loc, ok := fresh.GetLocation(a.homeID)
	if !ok {
		return fmt.Sprintf("Failed to reset: start location %q missing", a.homeID)
	}
	a.univ = fresh
	a.session = a.newSession(a.homeID, loc.Coordinate)
	a.dirty = true
	return "Map reset to the starting realities."
}
