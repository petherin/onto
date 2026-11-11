// Package bootstrap is the application bootstrap layer. It is the only place
// that knows about both the infrastructure implementations and the domain types
// — it wires them together and hands the assembled state to a delivery
// mechanism (CLI, web, …). Delivery-mechanism packages must not import
// this package; only cmd/ entry points (the Composition Root) should call
// Bootstrap.
package bootstrap

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/petherin/onto/internal/infrastructure/persistence"
)

const (
	defaultDataFile      = "data/locations.json"
	defaultStartLocation = "home"
)

// Config holds the runtime configuration for the application.
type Config struct {
	DataFile      string
	StartLocation string
	// Game enables game mode (a regenerating energy pool and a win objective).
	// It is on by default; set ONTO_GAME to a falsey value to disable it.
	// EnergyMax is the pool cap; 0 means use facade.DefaultEnergyMax. EnergyRegen
	// is the flat refund per successful move; 0 means use DefaultRegenPerMove.
	Game        bool
	EnergyMax   float64
	EnergyRegen float64
	// Quest is the fixed, ordered quest chain parsed from ONTO_QUEST
	// (comma-separated Onto Addresses). When set it overrides Objectives and the
	// default chain.
	Quest []universe.CoordinateVO
	// Objectives is the pool of candidate objectives parsed from ONTO_OBJECTIVES
	// (comma-separated Onto Addresses). When ONTO_QUEST is unset, a random quest
	// (2-4 distinct objectives) is built from this pool on start and re-rolled by
	// the 'quest' command. Empty means fall back to the default chain.
	Objectives []universe.CoordinateVO
	// BestsFile is where personal bests are kept (ONTO_BESTS_FILE); by
	// default bests.json beside DataFile.
	BestsFile string
	// UnlocksFile is where the reality moves learned are kept
	// (ONTO_UNLOCKS_FILE); by default unlocks.json beside DataFile.
	// UnlockAll (ONTO_UNLOCK_ALL) starts every move known, nothing to learn.
	UnlocksFile string
	// WalletFile is where the credit earned, pool bought and permits are
	// kept (ONTO_WALLET_FILE; wallet.json beside the data file).
	WalletFile string
	UnlockAll  bool
	// JournalFile is where the field journal and achievements are kept
	// (ONTO_JOURNAL_FILE); by default journal.json beside DataFile.
	JournalFile string
	// DBFile is the database every player's game is kept in, for the
	// browser version (ONTO_DB_FILE); by default onto.db beside DataFile.
	DBFile string
}

// DefaultConfig builds a Config from environment variables, falling back to
// sensible defaults. It first loads a .env file from the working directory (if
// present) for any variables not already set in the real environment, so real
// environment variables always take precedence. Override with ONTO_DATA_FILE,
// ONTO_START_LOCATION, ONTO_GAME, ONTO_ENERGY_MAX, ONTO_REGEN, ONTO_QUEST and
// ONTO_OBJECTIVES. ONTO_BUDGET is still honoured as a legacy fallback for the
// energy cap.
func DefaultConfig() Config {
	loadDotEnv(".env")
	dataFile := os.Getenv("ONTO_DATA_FILE")
	if dataFile == "" {
		dataFile = defaultDataFile
	}
	startLoc := os.Getenv("ONTO_START_LOCATION")
	if startLoc == "" {
		startLoc = defaultStartLocation
	}
	max := positiveOverride(os.Getenv("ONTO_ENERGY_MAX"))
	if max <= 0 {
		max = positiveOverride(os.Getenv("ONTO_BUDGET"))
	}
	return Config{
		DataFile:      dataFile,
		StartLocation: startLoc,
		Game:          gameEnabled(os.Getenv("ONTO_GAME")),
		EnergyMax:     max,
		EnergyRegen:   regenOverride(os.Getenv("ONTO_REGEN")),
		Quest:         parseAddressList(os.Getenv("ONTO_QUEST")),
		Objectives:    parseAddressList(os.Getenv("ONTO_OBJECTIVES")),
		BestsFile:     bestsFile(os.Getenv("ONTO_BESTS_FILE"), dataFile),
		UnlocksFile:   besideData(os.Getenv("ONTO_UNLOCKS_FILE"), dataFile, "unlocks.json"),
		WalletFile:    besideData(os.Getenv("ONTO_WALLET_FILE"), dataFile, "wallet.json"),
		UnlockAll:     truthy(os.Getenv("ONTO_UNLOCK_ALL")),
		JournalFile:   besideData(os.Getenv("ONTO_JOURNAL_FILE"), dataFile, "journal.json"),
		DBFile:        besideData(os.Getenv("ONTO_DB_FILE"), dataFile, "onto.db"),
	}
}

// bestsFile is where personal bests are kept: v when set, else bests.json
// beside the data file.
func bestsFile(v, dataFile string) string {
	if v != "" {
		return v
	}
	return filepath.Join(filepath.Dir(dataFile), "bests.json")
}

// besideData is v when set, else name beside the data file.
func besideData(v, dataFile, name string) string {
	if v != "" {
		return v
	}
	return filepath.Join(filepath.Dir(dataFile), name)
}

// truthy reports whether v switches something on (1, true, on, yes).
func truthy(v string) bool {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "1", "true", "on", "yes":
		return true
	}
	return false
}

// loadDotEnv reads simple KEY=VALUE lines from a .env file and sets any variable
// not already present in the environment (so real environment variables always
// win). A missing file is not an error. Blank lines and lines beginning with '#'
// are ignored; surrounding whitespace and a single pair of matching quotes
// around the value are stripped. Only the first '=' splits key from value, so
// values may themselves contain '='.
func loadDotEnv(path string) {
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, val, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		if key == "" {
			continue
		}
		if _, exists := os.LookupEnv(key); exists {
			continue
		}
		val = strings.TrimSpace(val)
		if len(val) >= 2 {
			if (val[0] == '"' && val[len(val)-1] == '"') ||
				(val[0] == '\'' && val[len(val)-1] == '\'') {
				val = val[1 : len(val)-1]
			}
		}
		_ = os.Setenv(key, val)
	}
}

// gameEnabled interprets ONTO_GAME. Game mode is on by default (empty value);
// only an explicit falsey value (0, false, no, off) turns it off.
func gameEnabled(v string) bool {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "0", "false", "no", "off":
		return false
	default:
		return true
	}
}

// positiveOverride parses an energy env value. An unset, unparseable, or
// non-positive value yields 0, which GameOptions treats as "use the default".
func positiveOverride(v string) float64 {
	f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
	if err != nil || f <= 0 {
		return 0
	}
	return f
}

// regenOverride parses ONTO_REGEN. An unset or unparseable value yields 0
// (use the default regen); an explicit 0 disables regen. Negative values are
// treated as unset.
func regenOverride(v string) float64 {
	if strings.TrimSpace(v) == "" {
		return 0
	}
	f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
	if err != nil || f < 0 {
		return 0
	}
	return f
}

// parseAddressList parses a comma-separated list of Onto Addresses (used for
// both ONTO_QUEST and ONTO_OBJECTIVES) into coordinates. Blank entries are
// skipped and an entry that fails to parse is dropped (the rest are kept). An
// unset value, or one with no usable addresses, yields nil.
func parseAddressList(v string) []universe.CoordinateVO {
	if strings.TrimSpace(v) == "" {
		return nil
	}
	var targets []universe.CoordinateVO
	for _, part := range strings.Split(v, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		coord, err := universe.ParseOntoAddress(part)
		if err != nil {
			continue
		}
		targets = append(targets, coord)
	}
	return targets
}

// GameOptions turns the resolved game configuration into facade options. When
// game mode is disabled it returns no options at all — no energy pool, no
// objective, and no objective pool — so quest generation is skipped entirely and
// the session runs with unlimited spending. When game mode is on it applies the
// energy pool and resolves the objective in precedence order: a fixed chain from
// cfg.Quest (ONTO_QUEST); else a random quest built from the cfg.Objectives pool
// (ONTO_OBJECTIVES), which the 'quest' command can re-roll; else the day's
// expedition (artefacts to recover; 'quest' rolls a random one). Personal
// bests are kept in cfg.BestsFile. Both cmd/ entry points share this so
// the CLI and web enable the game identically.
func GameOptions(cfg Config, state State) []facade.Option {
	opts := gameRules(cfg)
	if opts == nil {
		return nil
	}
	if cfg.BestsFile != "" {
		opts = append(opts, facade.WithBests(persistence.NewJSONBests(cfg.BestsFile)))
	}
	if cfg.JournalFile != "" {
		opts = append(opts, facade.WithJournal(persistence.NewJSONJournal(cfg.JournalFile)))
	}
	if !cfg.UnlockAll {
		var store facade.UnlocksStore
		if cfg.UnlocksFile != "" {
			store = persistence.NewJSONUnlocks(cfg.UnlocksFile)
		}
		var wallet facade.WalletStore
		if cfg.WalletFile != "" {
			wallet = persistence.NewJSONWallet(cfg.WalletFile)
		}
		opts = append(opts, learning(cfg, store, wallet)...)
	}
	return opts
}

// learning makes the reality moves something to learn, kept in store, with
// the energy pool set by the traveller's rank unless a cap is configured, and
// credit to earn and spend, kept in wallet.
func learning(cfg Config, store facade.UnlocksStore, wallet facade.WalletStore) []facade.Option {
	opts := []facade.Option{facade.WithUnlocks(store), facade.WithWallet(wallet)}
	if cfg.EnergyMax <= 0 {
		opts = append(opts, facade.WithRanks())
	}
	return opts
}

// gameRules are the facade options for the game's rules (energy, the
// quest, reality debt and snares), without where progress is kept; nil when
// game mode is off.
func gameRules(cfg Config) []facade.Option {
	if !cfg.Game {
		return nil
	}
	max := cfg.EnergyMax
	if max <= 0 {
		max = facade.DefaultEnergyMax
	}
	regen := cfg.EnergyRegen
	if regen <= 0 && os.Getenv("ONTO_REGEN") == "" {
		regen = facade.DefaultRegenPerMove
	}
	opts := []facade.Option{facade.WithEnergy(max, regen), facade.WithRealityDebt(), facade.WithRealityTraps()}
	switch {
	case len(cfg.Quest) > 0:
		opts = append(opts, facade.WithTargets(cfg.Quest...))
	case len(cfg.Objectives) > 0:
		opts = append(opts, facade.WithObjectivePool(cfg.Objectives...))
	default:
		opts = append(opts, facade.WithDailyExpedition())
	}
	return opts
}

// State is the fully-assembled domain state returned by Bootstrap.
type State struct {
	Universe *universe.Aggregate
	Repo     universe.Repository
	StartID  string
	// BaseMap is a fresh copy of the built-in starter universe (with the start
	// location ensured), independent of any saved data: the map "reset map"
	// returns to.
	BaseMap *universe.Aggregate
}

// AppOptions is every facade option the configuration implies: the base map
// for Reset (always) plus the game-mode options (GameOptions). Entry points
// pass these to facade.New.
func AppOptions(cfg Config, state State) []facade.Option {
	return append([]facade.Option{facade.WithResetMap(state.BaseMap)}, GameOptions(cfg, state)...)
}

// Bootstrap loads (or initialises) the universe from disk and returns a State
// ready to be handed to a delivery-mechanism constructor (cli.New, web.Run, …).
func Bootstrap(cfg Config) (State, error) {
	repo := persistence.NewJSONRepository(cfg.DataFile)
	u, err := repo.Load()
	if err != nil {
		u, err = buildDefaultUniverse()
		if err != nil {
			return State{}, fmt.Errorf("build default universe: %w", err)
		}
	}
	// Repair names saved by older versions that claim a reality the place is
	// no longer in; the next save persists the fix.
	u.HealBranchNames()

	sl := cfg.StartLocation
	if err := ensureStartLocation(u, sl); err != nil {
		return State{}, err
	}
	baseMap, err := buildDefaultUniverse()
	if err != nil {
		return State{}, fmt.Errorf("build default universe: %w", err)
	}
	if err := ensureStartLocation(baseMap, sl); err != nil {
		return State{}, err
	}

	// Fallback: if the requested start location still doesn't resolve, use the
	// first available location so the app always starts somewhere valid.
	start := sl
	if _, ok := u.GetLocation(start); !ok {
		if ids := u.AllLocationIDs(); len(ids) > 0 {
			start = ids[0]
		}
	}

	return State{Universe: u, Repo: repo, StartID: start, BaseMap: baseMap}, nil
}

// ensureStartLocation adds the configured start location to u, in base
// reality, if u doesn't already have it.
func ensureStartLocation(u *universe.Aggregate, id string) error {
	if _, ok := u.GetLocation(id); ok {
		return nil
	}
	if err := u.AddLocation(universe.LocationEntity{
		ID:          id,
		Name:        id,
		Description: "Start location (auto-added)",
		Coordinate:  universe.DefaultCoordinateVO(),
	}); err != nil {
		return fmt.Errorf("add start location: %w", err)
	}
	return nil
}

// buildDefaultUniverse constructs the hard-coded starter universe used when no
// saved data file exists yet.
func buildDefaultUniverse() (*universe.Aggregate, error) {
	u := universe.NewAggregate()
	base := universe.DefaultCoordinateVO()

	locations := []universe.LocationEntity{
		{ID: "home", Name: "Home", Description: "A quiet residential location.", Coordinate: base},
		{ID: "station", Name: "Station", Description: "Leeds Station.", Coordinate: coordFor("Station", base)},
		{ID: "park", Name: "Park", Description: "A green public park.", Coordinate: coordFor("Park", base)},
		{ID: "city-centre", Name: "City Centre", Description: "The centre of town.", Coordinate: coordFor("City Centre", base)},
		// The well is the hand-placed canonical sealed vault: no physical exit, one
		// non-physical drift out. It is the one trap seeded directly into base
		// reality (SelectTrap only spawns traps in nested realities), but it carries
		// the same TrapType so it surfaces identically to a generated sealed vault.
		{ID: "well", Name: "Well", Description: "The bottom of an old stone well. The walls are sheer — there is no walking out of here.", Coordinate: coordFor("Well", base), Trap: universe.TrapSealedVault},
		{ID: "kirkstall-abbey", Name: "Kirkstall Abbey", Description: "The ruins of a Cistercian abbey by the River Aire. The lane ends here among the cloisters.", Coordinate: coordFor("Kirkstall Abbey", base)},
	}
	for _, loc := range locations {
		if err := u.AddLocation(loc); err != nil {
			return nil, err
		}
	}

	// Physical edges are directional (AddEdge stores an edge only under its From
	// node), so every walk/rail leg is paired with its return so the starter world
	// is fully two-way: if you can walk somewhere, you can walk back. The return
	// legs mirror the outbound distance/cost. Auto-generated nearby locations
	// already come with both directions (NewNearbyCluster), and isDeadEnd ignores
	// the edge you arrived on, so a genuine leaf like Kirkstall Abbey — reachable
	// only by a single there-and-back walk — still counts as a dead end (its one
	// physical edge leads back the way you came) yet keeps a physical exit, so
	// travel expands it into a fresh nearby cluster on arrival.
	edges := []universe.EdgeVO{
		{From: "home", To: "station", Mode: universe.Walk, Distance: 1.6, Cost: 1, Description: "Walk to the station"},
		{From: "station", To: "home", Mode: universe.Walk, Distance: 1.6, Cost: 1, Description: "Walk home from the station"},
		{From: "home", To: "park", Mode: universe.Walk, Distance: 0.8, Cost: 1, Description: "Walk to the park"},
		{From: "park", To: "home", Mode: universe.Walk, Distance: 0.8, Cost: 1, Description: "Walk home from the park"},
		{From: "station", To: "city-centre", Mode: universe.Rail, Distance: 2.0, Cost: 3, Description: "Take the rail line"},
		{From: "city-centre", To: "station", Mode: universe.Rail, Distance: 2.0, Cost: 3, Description: "Take the rail line back"},
		{From: "city-centre", To: "home", Mode: universe.Walk, Distance: 2.4, Cost: 2, Description: "Walk home"},
		{From: "home", To: "city-centre", Mode: universe.Walk, Distance: 2.4, Cost: 2, Description: "Walk to the city centre"},
		// Kirkstall Abbey is a genuine leaf dead end: a single there-and-back walk
		// from the city centre along the river, with no onward physical route. On
		// arrival isDeadEnd is true (its only physical edge leads back) while
		// HasPhysicalExit stays true, so travel auto-expands it into a nearby cluster.
		{From: "city-centre", To: "kirkstall-abbey", Mode: universe.Walk, Distance: 3.0, Cost: 2, Description: "Walk the towpath to the abbey"},
		{From: "kirkstall-abbey", To: "city-centre", Mode: universe.Walk, Distance: 3.0, Cost: 2, Description: "Walk back to the city centre"},
		// The well is a genuine physical dead end: you fall in from the park
		// (a one-way physical drop, no walking back up), so travel and physical
		// reachability treat it as a sink and return-home reports no walkable
		// route out. The only way out is contextual — a non-physical drift back to
		// the surface — so the traveller is never truly soft-locked. Because the
		// exit is non-physical, isDeadEnd still sees no onward physical route and a
		// nearby node is generated on arrival, exactly as for any other dead end.
		{From: "park", To: "well", Mode: universe.Walk, Distance: 0.1, Cost: 1, Description: "Fall down the well"},
		{From: "well", To: "park", Mode: universe.ConsensusShift, Cost: universe.ConsensusShiftCost, Description: "Drift out of the well back to the surface"},
	}
	for _, e := range edges {
		if err := u.AddEdge(e); err != nil {
			return nil, err
		}
	}
	return u, nil
}

func coordFor(name string, base universe.CoordinateVO) universe.CoordinateVO {
	coord := base
	coord.Location = name
	coord.City = "Leeds"
	return coord
}
