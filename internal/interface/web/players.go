package web

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"sync"
	"time"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/domain/universe"
)

// Players keeps every player's game (bootstrap.Lobby is the real one): who
// the players are, by an id kept in their browser's cookie and a recovery
// code to carry on from another device, and each one's game.
type Players interface {
	// New makes a new player, returning their id.
	New() (string, error)
	// Known reports whether id is a player's.
	Known(id string) bool
	// Code is a player's recovery code.
	Code(id string) (string, error)
	// Claim is the player a recovery code belongs to.
	Claim(code string) (string, bool)
	// Open is a player's game, as they left it.
	Open(id string) (*facade.App, error)
	// Keep saves a player's game (and their map, when it has changed).
	Keep(id string, app *facade.App) error
	// Home is where every player starts, in base reality.
	Home() universe.CoordinateVO
}

// game is one player's game, and what the server holds for it.
type game struct {
	mu   sync.Mutex
	id   string // the player's ("" for the one shared game)
	app  *facade.App
	used time.Time
	// con plays the game a line at a time, the two steps of going home
	// among them.
	con *facade.Console
}

// newGame is the game of the player id ("" for the one shared game).
func newGame(id string, app *facade.App) *game {
	return &game{id: id, app: app, con: facade.NewConsole(app)}
}

// Tuning for games held in memory, and new players.
const (
	playerCookie   = "onto_player"
	cookieMaxAge   = 400 * 24 * time.Hour // as long as browsers allow
	gameIdleAfter  = 15 * time.Minute     // a game unused this long leaves memory (it's saved)
	gamesInMemory  = 200                  // at most; the least recently used leave first
	newPlayersHour = 20                   // new players one client may make an hour (ONTO_NEW_PLAYERS_PER_HOUR)
)

// NewPlayersServer builds a Server where each player has a game of their
// own, kept in players.
func NewPlayersServer(players Players) *Server {
	perHour := float64(newPlayersHour)
	if v, err := strconv.Atoi(os.Getenv("ONTO_NEW_PLAYERS_PER_HOUR")); err == nil && v > 0 {
		perHour = float64(v)
	}
	return &Server{
		players:      players,
		home:         players.Home(),
		games:        map[string]*game{},
		newPlayers:   newRateLimiter(perHour/3600, perHour),
		auth:         newAuthLimiter(),
		commands:     newRateLimiter(cmdRatePerSec, cmdBurst),
		maxLocations: maxLocationsFromEnv(),
	}
}

// gameFor is the game the request is for, locked (the caller unlocks it):
// the shared one, or the player's own, making them a player (with a cookie
// to say so) if they aren't one yet. ok=false when it has already answered
// with an error.
func (s *Server) gameFor(w http.ResponseWriter, r *http.Request) (*game, bool) {
	if s.players == nil {
		s.single.mu.Lock()
		return s.single, true
	}
	id := ""
	if c, err := r.Cookie(playerCookie); err == nil {
		id = c.Value
	}
	if !s.players.Known(id) {
		if !s.newPlayers.allow(clientIP(r)) {
			http.Error(w, "Too many new travellers from here; try again later.", http.StatusTooManyRequests)
			return nil, false
		}
		var err error
		if id, err = s.players.New(); err != nil {
			log.Printf("web: new player: %v", err)
			http.Error(w, "Could not start a game.", http.StatusInternalServerError)
			return nil, false
		}
		setPlayerCookie(w, r, id)
	}
	g, err := s.load(id)
	if err != nil {
		log.Printf("web: open game: %v", err)
		http.Error(w, "Could not open your game.", http.StatusInternalServerError)
		return nil, false
	}
	g.mu.Lock()
	return g, true
}

// setPlayerCookie tells the browser who its player is.
func setPlayerCookie(w http.ResponseWriter, r *http.Request, id string) {
	http.SetCookie(w, &http.Cookie{
		Name: playerCookie, Value: id, Path: "/", MaxAge: int(cookieMaxAge.Seconds()),
		HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Secure: r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https",
	})
}

// load is a player's game, from memory or opened from where it is kept.
func (s *Server) load(id string) (*game, error) {
	s.gamesMu.Lock()
	defer s.gamesMu.Unlock()
	now := time.Now()
	if g := s.games[id]; g != nil {
		g.used = now
		return g, nil
	}
	s.sweepLocked(now)
	app, err := s.players.Open(id)
	if err != nil {
		return nil, err
	}
	g := newGame(id, app)
	g.used = now
	s.games[id] = g
	return g, nil
}

// sweepLocked lets go of games unused for a while (they are saved after
// every command, and again on the way out), and of the least recently used
// past the cap. Callers hold s.gamesMu.
func (s *Server) sweepLocked(now time.Time) {
	var oldest *game
	for id, g := range s.games {
		if !g.mu.TryLock() {
			continue
		}
		if now.Sub(g.used) > gameIdleAfter {
			s.keep(g)
			delete(s.games, id)
		} else if oldest == nil || g.used.Before(oldest.used) {
			oldest = g
		}
		g.mu.Unlock()
	}
	if len(s.games) >= gamesInMemory && oldest != nil && oldest.mu.TryLock() {
		s.keep(oldest)
		delete(s.games, oldest.id)
		oldest.mu.Unlock()
	}
}

// keep saves a player's game (nothing for the shared one, saved as before).
// Callers hold g.mu.
func (s *Server) keep(g *game) {
	if s.players == nil || g.id == "" {
		return
	}
	if err := s.players.Keep(g.id, g.app); err != nil {
		log.Printf("web: keep game: %v", err)
	}
}

// keepAll saves every game in memory, on the way out.
func (s *Server) keepAll() error {
	if s.players == nil {
		s.single.mu.Lock()
		defer s.single.mu.Unlock()
		return s.single.app.SaveIfDirty()
	}
	s.gamesMu.Lock()
	defer s.gamesMu.Unlock()
	var errs []error
	for _, g := range s.games {
		g.mu.Lock()
		if err := s.players.Keep(g.id, g.app); err != nil {
			errs = append(errs, err)
		}
		g.mu.Unlock()
	}
	return errors.Join(errs...)
}

// handlePlayer tells a player their recovery code.
func (s *Server) handlePlayer(w http.ResponseWriter, r *http.Request) {
	if s.players == nil {
		writeJSON(w, map[string]any{"shared": true})
		return
	}
	g, ok := s.gameFor(w, r)
	if !ok {
		return
	}
	g.mu.Unlock()
	code, err := s.players.Code(g.id)
	if err != nil {
		http.Error(w, "Could not find your code.", http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"code": code})
}

// handleClaim carries on a game from another device: the player whose
// recovery code it is becomes this browser's.
func (s *Server) handleClaim(w http.ResponseWriter, r *http.Request) {
	if s.players == nil {
		http.Error(w, "This server has one shared game.", http.StatusNotFound)
		return
	}
	var body struct {
		Code string `json:"code"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	id, ok := s.players.Claim(body.Code)
	if !ok {
		http.Error(w, "No traveller has that code.", http.StatusNotFound)
		return
	}
	setPlayerCookie(w, r, id)
	g, err := s.load(id)
	if err != nil {
		http.Error(w, "Could not open that game.", http.StatusInternalServerError)
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	s.writeState(w, g, "Welcome back: you carry on where you left off.")
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("web: encode: %v", err)
	}
}
