package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/petherin/onto/internal/bootstrap"
	"github.com/petherin/onto/internal/interface/native"
)

// travellerFile names the file in the save folder that remembers whose game
// it is.
const travellerFile = "traveller"

// library is the one game a process plays.
type library struct {
	mu    sync.Mutex
	lobby *bootstrap.Lobby
	game  *native.Game
}

var lib library

// open opens the game kept in dir, closing any open one first.
func (l *library) open(dir string) []byte {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.shut(); err != nil {
		return failure(err)
	}
	if dir == "" {
		return failure(errors.New("no save folder given"))
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return failure(err)
	}
	cfg := bootstrap.DefaultConfig()
	cfg.Game = true
	cfg.DBFile = filepath.Join(dir, "onto.db")
	cfg.DataFile = filepath.Join(dir, "locations.json")
	lobby, err := bootstrap.NewLobby(cfg)
	if err != nil {
		return failure(err)
	}
	known, _ := os.ReadFile(filepath.Join(dir, travellerFile))
	game, err := native.Open(lobby, strings.TrimSpace(string(known)))
	if err != nil {
		_ = lobby.Close()
		return failure(err)
	}
	if err := os.WriteFile(filepath.Join(dir, travellerFile), []byte(game.Traveller()+"\n"), 0o600); err != nil {
		_ = lobby.Close()
		return failure(err)
	}
	l.lobby, l.game = lobby, game
	return encode(map[string]string{"traveller": game.Traveller()})
}

// state is the state of the open game.
func (l *library) state() []byte {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.game == nil {
		return failure(errNotOpen)
	}
	return result(l.game.State())
}

// run plays a line in the open game.
func (l *library) run(line string) []byte {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.game == nil {
		return failure(errNotOpen)
	}
	return result(l.game.Run(line))
}

// close keeps and closes the open game.
func (l *library) close() []byte {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.shut(); err != nil {
		return failure(err)
	}
	return []byte("{}")
}

// shut keeps and closes the open game, if there is one.
func (l *library) shut() error {
	var err error
	if l.game != nil {
		err = l.game.Close()
	}
	if l.lobby != nil {
		err = errors.Join(err, l.lobby.Close())
	}
	l.game, l.lobby = nil, nil
	return err
}

var errNotOpen = errors.New("no game is open: call OntoOpen first")

func result(b []byte, err error) []byte {
	if err != nil {
		return failure(err)
	}
	return b
}

func failure(err error) []byte { return encode(map[string]string{"error": err.Error()}) }

func encode(v any) []byte {
	b, _ := json.Marshal(v)
	return b
}
