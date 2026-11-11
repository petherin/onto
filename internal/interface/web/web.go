// Package web implements an optional browser-based delivery mechanism for the
// Onto application: a small HTTP server that serves a single-page "Reality
// Map" and exposes the application facade over JSON. Like the CLI package, it
// delegates all command execution and state to *facade.App and contains no
// domain logic of its own.
package web

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/petherin/onto/internal/application/facade"
)

//go:embed static/*
var staticFS embed.FS

const (
	msgGoodbye = "Goodbye."
	cmdHome    = "home"
)

// Server serves the game to browsers: one shared game (NewServer), or a
// game of their own for each player, kept between visits (NewPlayersServer;
// players.go).
type Server struct {
	// single is the one shared game, when there is one.
	single *game

	// players keeps every player's game, when each has their own; games
	// are those in memory (guarded by gamesMu), and newPlayers limits how
	// fast one client can make new players.
	players    Players
	gamesMu    sync.Mutex
	games      map[string]*game
	newPlayers *rateLimiter

	// password, when set, is required (HTTP Basic auth, any username) for
	// everything except /healthz. Empty means the server is open, as for
	// local play with make web.
	password string

	// Defences for running in public (protect.go): the wrong-password
	// lockout, the per-client command rate limit, and the map size cap.
	auth         *authLimiter
	commands     *rateLimiter
	maxLocations int
}

// stateDTO is the JSON payload returned to the browser after every request.
type stateDTO struct {
	Version             string                 `json:"version"`
	Look                string                 `json:"look"`
	Response            string                 `json:"response"`
	Dirty               bool                   `json:"dirty"`
	AwaitingHomeConfirm bool                   `json:"awaitingHomeConfirm"`
	CanRollQuest        bool                   `json:"canRollQuest"`
	Game                bool                   `json:"game"`
	Session             facade.SessionSnapshot `json:"session"`
	Graph               facade.GraphSnapshot   `json:"graph"`
}

// NewServer builds a Server for one shared game, ready to be mounted with
// Handler.
func NewServer(app *facade.App) *Server {
	return &Server{
		single:       &game{app: app},
		auth:         newAuthLimiter(),
		commands:     newRateLimiter(cmdRatePerSec, cmdBurst),
		maxLocations: maxLocationsFromEnv(),
	}
}

// Handler returns the HTTP handler serving the SPA and JSON API.
func (s *Server) Handler() http.Handler {
	sub, err := fs.Sub(staticFS, "static")
	if err != nil {
		log.Fatalf("web: embed static: %v", err)
	}
	// The API routes live on their own mux so the "/" file server can't shadow
	// them: method-in-pattern routing lets ServeMux answer a wrong-method /api
	// request with 405, but only when no catch-all (the file server) also
	// matches the path — hence the dedicated sub-mux mounted at "/api/".
	api := http.NewServeMux()
	api.HandleFunc("GET /api/state", s.handleState)
	api.HandleFunc("POST /api/execute", s.handleExecute)
	api.HandleFunc("POST /api/save", s.handleSave)
	api.HandleFunc("POST /api/reset", s.handleReset)
	api.HandleFunc("GET /api/player", s.handlePlayer)
	api.HandleFunc("POST /api/claim", s.handleClaim)

	mux := http.NewServeMux()
	mux.Handle("/", gzipStatic(sub, http.FileServer(http.FS(sub))))
	mux.Handle("/api/", api)
	// healthz is always open, so a host's health check works without the
	// password; it reveals nothing about the game.
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("ok\n"))
	})
	// Outermost first: security headers on every response, then the password
	// (when set), then the API guards (same-site, JSON, size, rate).
	h := s.protectAPI(mux)
	if s.password != "" {
		h = s.requirePassword(h)
	}
	return securityHeaders(h)
}

// requirePassword wraps next in HTTP Basic auth. The browser shows its own
// sign-in box and then sends the password with every request, including the
// page's own API calls, so the front end needs no changes. Any username is
// accepted; only the password is checked, in constant time (both sides are
// hashed first so their lengths don't leak either). /healthz stays open. After
// authMaxFailures wrong passwords a client is locked out for a while
// (protect.go), so the password can't be guessed by brute force.
func (s *Server) requirePassword(next http.Handler) http.Handler {
	want := sha256.Sum256([]byte(s.password))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" {
			next.ServeHTTP(w, r)
			return
		}
		ip := clientIP(r)
		if wait := s.auth.lockedFor(ip); wait > 0 {
			w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
			http.Error(w, "Too many wrong passwords; try again later.", http.StatusTooManyRequests)
			return
		}
		_, pw, ok := r.BasicAuth()
		got := sha256.Sum256([]byte(pw))
		if ok && subtle.ConstantTimeCompare(got[:], want[:]) == 1 {
			s.auth.succeeded(ip)
			next.ServeHTTP(w, r)
			return
		}
		// A request with no password at all is just the browser asking which
		// password to use; only a wrong one counts towards the lockout.
		if ok {
			s.auth.failed(ip)
		}
		w.Header().Set("WWW-Authenticate", `Basic realm="Onto", charset="UTF-8"`)
		http.Error(w, "Password required.", http.StatusUnauthorized)
	})
}

// passwordFromEnv reads the server password from ONTO_WEB_PASSWORD. When
// ONTO_REQUIRE_PASSWORD is on (fly.toml sets it), a missing password is an
// error, so a public deployment can never start without one by accident.
func passwordFromEnv() (string, error) {
	pw := os.Getenv("ONTO_WEB_PASSWORD")
	switch strings.ToLower(strings.TrimSpace(os.Getenv("ONTO_REQUIRE_PASSWORD"))) {
	case "1", "true", "yes", "on":
		if pw == "" {
			return "", errors.New("ONTO_REQUIRE_PASSWORD is set but ONTO_WEB_PASSWORD is empty: refusing to start without a password")
		}
	}
	return pw, nil
}

// shutdownGrace bounds how long a shutdown waits for in-flight requests before
// saving. It is kept well inside the few seconds a host such as Fly.io allows
// between its stop signal and a hard kill.
const shutdownGrace = 3 * time.Second

// Run starts the server on addr and blocks until it fails or the process is
// told to stop (SIGINT or SIGTERM — how Ctrl+C, Docker and Fly.io's
// auto-stop all end it). On a stop it finishes in-flight requests and then
// saves any unsaved progress, so an idle machine being stopped never loses the
// game.
func Run(app *facade.App, addr string) error {
	pw, err := passwordFromEnv()
	if err != nil {
		return err
	}
	return start(NewServer(app), pw, addr)
}

// RunPlayers is Run with a game of their own for each player, kept in
// players.
func RunPlayers(players Players, addr string) error {
	pw, err := passwordFromEnv()
	if err != nil {
		return err
	}
	return start(NewPlayersServer(players), pw, addr)
}

// start serves s on addr until the process is told to stop.
func start(s *Server, pw, addr string) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	s.password = pw
	if pw != "" {
		log.Print("Password protection is on (ONTO_WEB_PASSWORD)")
	}
	log.Printf("Onto web running at %s", browsableURL(addr))
	return serve(ctx, s, ln)
}

// serve runs s on ln until ctx is cancelled, then shuts down gracefully and
// saves unsaved mutations (SaveIfDirty). It returns a serve error, or a save
// error, if either happens.
func serve(ctx context.Context, s *Server, ln net.Listener) error {
	// Timeouts and a header cap stop slow or oversized requests from holding
	// connections open.
	srv := &http.Server{
		Handler:           s.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}
	errCh := make(chan error, 1)
	go func() { errCh <- srv.Serve(ln) }()
	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownGrace)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown: %v", err)
	}
	if err := s.keepAll(); err != nil {
		return fmt.Errorf("saving on shutdown: %w", err)
	}
	log.Print("Onto web stopped; progress saved")
	return nil
}

// browsableURL turns a net/http listen address into a clickable URL. A
// host-less address such as ":8090" (or "0.0.0.0:8090") listens on all
// interfaces, but terminals can't linkify it, so we substitute "localhost".
func browsableURL(addr string) string {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return "http://" + addr
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "localhost"
	}
	return "http://" + net.JoinHostPort(host, port)
}

func (s *Server) handleState(w http.ResponseWriter, r *http.Request) {
	g, ok := s.gameFor(w, r)
	if !ok {
		return
	}
	defer g.mu.Unlock()
	s.writeState(w, g, "")
}

func (s *Server) handleExecute(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Command string `json:"command"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	g, ok := s.gameFor(w, r)
	if !ok {
		return
	}
	defer g.mu.Unlock()
	if s.mapFull(g, body.Command) {
		s.writeState(w, g, fmt.Sprintf("The map is full (%d places). Press reset map to start again.", s.maxLocations))
		return
	}
	response := s.execute(g, body.Command)
	s.keep(g)
	s.writeState(w, g, response)
}

func (s *Server) handleSave(w http.ResponseWriter, r *http.Request) {
	g, ok := s.gameFor(w, r)
	if !ok {
		return
	}
	defer g.mu.Unlock()
	if err := g.app.SaveIfDirty(); err != nil {
		s.writeState(w, g, "Warning: failed to save: "+err.Error())
		return
	}
	s.keep(g)
	s.writeState(w, g, "Saved.")
}

// handleReset performs a full server-side reset back to the starting map,
// discarding every branch reality transitions created. It also clears any
// pending home confirmation, since the session is being returned to base.
func (s *Server) handleReset(w http.ResponseWriter, r *http.Request) {
	g, ok := s.gameFor(w, r)
	if !ok {
		return
	}
	defer g.mu.Unlock()
	g.awaitingHomeConfirm = false
	response := g.app.Reset()
	s.keep(g)
	s.writeState(w, g, response)
}

// execute runs one command line, mirroring the CLI's two-step 'home' flow.
// It never terminates the process; an 'exit' command just saves and reports.
// Callers hold g.mu.
func (s *Server) execute(g *game, line string) string {
	line = strings.TrimSpace(line)
	if line == "" {
		return ""
	}
	if g.awaitingHomeConfirm {
		g.awaitingHomeConfirm = false
		if strings.EqualFold(line, "y") {
			return g.app.GoHomeConfirm()
		}
		return "Cancelled."
	}
	fields := strings.Fields(line)
	if fields[0] == cmdHome {
		plan := g.app.GoHome()
		if facade.NeedsHomeConfirm(plan) {
			g.awaitingHomeConfirm = true
		}
		return plan
	}
	response := g.app.Execute(line)
	if response == msgGoodbye {
		if err := g.app.SaveIfDirty(); err != nil {
			return "Warning: failed to save: " + err.Error()
		}
	}
	return response
}

// writeState serialises the game's current state (plus an optional response
// string) to the response writer as JSON. Callers must hold g.mu.
func (s *Server) writeState(w http.ResponseWriter, g *game, response string) {
	app := g.app
	dto := stateDTO{
		Version:             facade.AppVersion,
		Look:                app.Look(),
		Response:            response,
		Dirty:               app.IsDirty() && s.players == nil,
		AwaitingHomeConfirm: g.awaitingHomeConfirm,
		CanRollQuest:        app.CanRollQuest(),
		Game:                app.GameMode(),
		Session:             app.Snapshot(),
		Graph:               app.GraphSnapshot(),
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(dto); err != nil {
		log.Printf("web: encode state: %v", err)
	}
}
