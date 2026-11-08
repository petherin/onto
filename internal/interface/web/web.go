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

// Server wraps a *facade.App and serialises access to it. Only one browser
// session is expected, but the mutex keeps concurrent requests (and the
// two-step 'home' confirmation) consistent.
type Server struct {
	app *facade.App
	mu  sync.Mutex

	// awaitingHomeConfirm mirrors the CLI two-step 'home' flow: GoHome
	// shows the plan, and the next 'y' confirms via GoHomeConfirm.
	awaitingHomeConfirm bool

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

// NewServer builds a Server ready to be mounted with Handler.
func NewServer(app *facade.App) *Server {
	return &Server{
		app:          app,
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
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	s := NewServer(app)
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
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.app.SaveIfDirty(); err != nil {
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

func (s *Server) handleState(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.writeState(w, "")
}

func (s *Server) handleExecute(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Command string `json:"command"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.mapFull(body.Command) {
		s.writeState(w, fmt.Sprintf("The map is full (%d places). Press reset map to start again.", s.maxLocations))
		return
	}
	s.writeState(w, s.execute(body.Command))
}

func (s *Server) handleSave(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.app.SaveIfDirty(); err != nil {
		s.writeState(w, "Warning: failed to save: "+err.Error())
		return
	}
	s.writeState(w, "Saved.")
}

// handleReset performs a full server-side reset back to the starting map,
// discarding every branch reality transitions created. It also clears any
// pending home confirmation, since the session is being returned to base.
func (s *Server) handleReset(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.awaitingHomeConfirm = false
	s.writeState(w, s.app.Reset())
}

// execute runs one command line, mirroring the CLI's two-step 'home' flow.
// It never terminates the process; an 'exit' command just saves and reports.
func (s *Server) execute(line string) string {
	line = strings.TrimSpace(line)
	if line == "" {
		return ""
	}
	if s.awaitingHomeConfirm {
		s.awaitingHomeConfirm = false
		if strings.EqualFold(line, "y") {
			return s.app.GoHomeConfirm()
		}
		return "Cancelled."
	}
	fields := strings.Fields(line)
	if fields[0] == cmdHome {
		plan := s.app.GoHome()
		if facade.NeedsHomeConfirm(plan) {
			s.awaitingHomeConfirm = true
		}
		return plan
	}
	response := s.app.Execute(line)
	if response == msgGoodbye {
		if err := s.app.SaveIfDirty(); err != nil {
			return "Warning: failed to save: " + err.Error()
		}
	}
	return response
}

// writeState serialises the current facade state (plus an optional response
// string) to the response writer as JSON. Callers must hold s.mu.
func (s *Server) writeState(w http.ResponseWriter, response string) {
	dto := stateDTO{
		Version:             facade.AppVersion,
		Look:                s.app.Look(),
		Response:            response,
		Dirty:               s.app.IsDirty(),
		AwaitingHomeConfirm: s.awaitingHomeConfirm,
		CanRollQuest:        s.app.CanRollQuest(),
		Game:                s.app.GameMode(),
		Session:             s.app.Snapshot(),
		Graph:               s.app.GraphSnapshot(),
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(dto); err != nil {
		log.Printf("web: encode state: %v", err)
	}
}
