package bootstrap

import (
	"fmt"
	"log"
	"time"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/petherin/onto/internal/infrastructure/persistence"
)

// Lobby gives each player of the browser version a game of their own, kept
// in a database (persistence.Store): their map, the game in progress, and
// their bests, learned moves and journal. It is the web package's Players.
type Lobby struct {
	cfg   Config
	store *persistence.Store
	start string
	home  universe.CoordinateVO
}

// ForgetAfter is how long a player can stay away before their game is
// forgotten (when the server next starts).
const ForgetAfter = 365 * 24 * time.Hour

// NewLobby opens the database cfg names and returns a Lobby keeping every
// player's game in it, forgetting players not seen for ForgetAfter.
func NewLobby(cfg Config) (*Lobby, error) {
	base, err := buildDefaultUniverse()
	if err != nil {
		return nil, err
	}
	if err := ensureStartLocation(base, cfg.StartLocation); err != nil {
		return nil, err
	}
	home, _ := base.GetLocation(cfg.StartLocation)
	store, err := persistence.OpenStore(cfg.DBFile)
	if err != nil {
		return nil, err
	}
	if n, err := store.Forget(time.Now().Add(-ForgetAfter)); err == nil && n > 0 {
		log.Printf("Forgot %d travellers not seen for a year", n)
	}
	return &Lobby{cfg: cfg, store: store, start: cfg.StartLocation, home: home.Coordinate}, nil
}

// Close closes the database.
func (l *Lobby) Close() error { return l.store.Close() }

// Home is where every player starts, in base reality.
func (l *Lobby) Home() universe.CoordinateVO { return l.home }

// New makes a new player.
func (l *Lobby) New() (string, error) {
	id, _, err := l.store.NewPlayer()
	return id, err
}

// Known reports whether id is a player's.
func (l *Lobby) Known(id string) bool { return l.store.Known(id) }

// Code is a player's recovery code.
func (l *Lobby) Code(id string) (string, error) { return l.store.Code(id) }

// Claim is the player a recovery code belongs to.
func (l *Lobby) Claim(code string) (string, bool) { return l.store.Claim(code) }

// Open is a player's game as they left it: their map (the starter map if
// they have none yet), the game in progress (a fresh one if none, or if what
// was kept no longer fits the map), and the stores their progress is kept in.
func (l *Lobby) Open(id string) (*facade.App, error) {
	p := l.store.Player(id)
	u, err := p.Universe().Load()
	if persistence.IsNoMap(err) {
		u, err = buildDefaultUniverse()
	}
	if err != nil {
		return nil, fmt.Errorf("open %s's map: %w", id, err)
	}
	if err := ensureStartLocation(u, l.start); err != nil {
		return nil, err
	}
	base, err := buildDefaultUniverse()
	if err != nil {
		return nil, err
	}
	if err := ensureStartLocation(base, l.start); err != nil {
		return nil, err
	}
	opts := append([]facade.Option{facade.WithResetMap(base)}, gameRules(l.cfg)...)
	if l.cfg.Game {
		opts = append(opts, facade.WithBests(p.Bests()), facade.WithJournal(p.Journal()))
		if !l.cfg.UnlockAll {
			opts = append(opts, learning(l.cfg, p.Unlocks(), p.Wallet())...)
		}
	}
	app, err := facade.New(u, p.Universe(), l.start, navigation.NewBFSPathfinder(), universe.NewClusterLocationGenerator(), opts...)
	if err != nil {
		return nil, err
	}
	var kept facade.GameState
	if ok, err := p.Get(persistence.KindGame, &kept); err == nil && ok {
		if _, there := u.GetLocation(kept.Session.Location); there {
			app.RestoreGame(kept)
		}
	}
	return app, nil
}

// Keep saves a player's game, and their map when it has changed.
func (l *Lobby) Keep(id string, app *facade.App) error {
	if err := app.SaveIfDirty(); err != nil {
		return err
	}
	return l.store.Player(id).Put(persistence.KindGame, app.GameState())
}
