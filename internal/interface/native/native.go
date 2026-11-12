// Package native plays a traveller's game in-process, for a desktop client
// that links the game in as a library (cmd/libonto) rather than talking to
// a server: opened from a save folder, played a line at a time, and kept
// after every line. Its state is the same JSON the browser gets.
package native

import (
	"encoding/json"
	"errors"
	"sync"

	"github.com/petherin/onto/internal/application/facade"
)

// Players opens and keeps travellers' games (bootstrap.Lobby).
type Players interface {
	New() (string, error)
	Known(id string) bool
	Open(id string) (*facade.App, error)
	Keep(id string, app *facade.App) error
}

// State is the game as a client draws it: the same fields, and JSON, as the
// web view's state.
type State struct {
	Version             string                 `json:"version"`
	Look                string                 `json:"look"`
	Response            string                 `json:"response"`
	AwaitingHomeConfirm bool                   `json:"awaitingHomeConfirm"`
	CanRollQuest        bool                   `json:"canRollQuest"`
	Game                bool                   `json:"game"`
	Session             facade.SessionSnapshot `json:"session"`
	Graph               facade.GraphSnapshot   `json:"graph"`
}

// Game is one traveller's game, played in-process. Its methods may be
// called from any thread; one runs at a time.
type Game struct {
	mu      sync.Mutex
	players Players
	id      string
	con     *facade.Console
}

// ErrClosed is a game used after Close.
var ErrClosed = errors.New("the game is closed")

// Open opens the traveller id's game from players, or a new traveller's
// when id is "" or unknown; Traveller says which it is, to open it again.
func Open(players Players, id string) (*Game, error) {
	if id == "" || !players.Known(id) {
		var err error
		if id, err = players.New(); err != nil {
			return nil, err
		}
	}
	app, err := players.Open(id)
	if err != nil {
		return nil, err
	}
	return &Game{players: players, id: id, con: facade.NewConsole(app)}, nil
}

// Traveller is the traveller whose game this is.
func (g *Game) Traveller() string { return g.id }

// State is the game as it stands, as JSON.
func (g *Game) State() ([]byte, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.con == nil {
		return nil, ErrClosed
	}
	return g.state("")
}

// Run plays one line, keeps the game, and returns the state with what the
// line did as its response, as JSON.
func (g *Game) Run(line string) ([]byte, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.con == nil {
		return nil, ErrClosed
	}
	response := g.con.Run(line)
	if err := g.players.Keep(g.id, g.con.App()); err != nil {
		return nil, err
	}
	return g.state(response)
}

// Close keeps the game one last time; the game can't be played after.
func (g *Game) Close() error {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.con == nil {
		return nil
	}
	err := g.players.Keep(g.id, g.con.App())
	g.con = nil
	return err
}

func (g *Game) state(response string) ([]byte, error) {
	app := g.con.App()
	return json.Marshal(State{
		Version:             facade.AppVersion,
		Look:                app.Look(),
		Response:            response,
		AwaitingHomeConfirm: g.con.AwaitingHomeConfirm(),
		CanRollQuest:        app.CanRollQuest(),
		Game:                app.GameMode(),
		Session:             app.Snapshot(),
		Graph:               app.GraphSnapshot(),
	})
}
