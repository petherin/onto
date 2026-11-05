// Package web implements an optional browser-based delivery mechanism for the
// Onto application: a small HTTP server that serves a single-page "Reality
// Map" and exposes the application facade over JSON. Like the CLI package, it
// delegates all command execution and state to *facade.App and contains no
// domain logic of its own.
package web

import (
	"context"
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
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
}

// stateDTO is the JSON payload returned to the browser after every request.
type stateDTO struct {
	Version             string                 `json:"version"`
	Look                string                 `json:"look"`
	Response            string                 `json:"response"`
	Dirty               bool                   `json:"dirty"`
	AwaitingHomeConfirm bool                   `json:"awaitingHomeConfirm"`
	CanRollQuest        bool                   `json:"canRollQuest"`
	Session             facade.SessionSnapshot `json:"session"`
	Graph               facade.GraphSnapshot   `json:"graph"`
}

// NewServer builds a Server ready to be mounted with Handler.
func NewServer(app *facade.App) *Server { return &Server{app: app} }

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
	mux.Handle("/", http.FileServer(http.FS(sub)))
	mux.Handle("/api/", api)
	return mux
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
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	log.Printf("Onto web running at %s", browsableURL(addr))
	return serve(ctx, NewServer(app), ln)
}

// serve runs s on ln until ctx is cancelled, then shuts down gracefully and
// saves unsaved mutations (SaveIfDirty). It returns a serve error, or a save
// error, if either happens.
func serve(ctx context.Context, s *Server, ln net.Listener) error {
	srv := &http.Server{Handler: s.Handler(), ReadHeaderTimeout: 10 * time.Second}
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
		Session:             s.app.Snapshot(),
		Graph:               s.app.GraphSnapshot(),
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(dto); err != nil {
		log.Printf("web: encode state: %v", err)
	}
}
