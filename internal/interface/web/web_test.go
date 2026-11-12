package web

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/bootstrap"
	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// newTestServer builds a *Server backed by an isolated, per-test data file so
// these tests never touch the repo's real data/locations.json, mirroring the
// helper used by the TUI tests.
func newTestServer(t *testing.T, opts ...facade.Option) *Server {
	t.Helper()
	t.Setenv("ONTO_DATA_FILE", filepath.Join(t.TempDir(), "locations.json"))

	state, err := bootstrap.Bootstrap(bootstrap.DefaultConfig())
	require.NoError(t, err)
	app, err := facade.New(
		state.Universe,
		state.Repo,
		state.StartID,
		navigation.NewBFSPathfinder(),
		universe.NewClusterLocationGenerator(),
		opts...,
	)
	require.NoError(t, err)
	return NewServer(app)
}

func getJSON(t *testing.T, url string, out any) {
	t.Helper()
	resp, err := http.Get(url)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, json.NewDecoder(resp.Body).Decode(out))
}

func postJSON(t *testing.T, url, body string, out any) {
	t.Helper()
	resp, err := http.Post(url, "application/json", strings.NewReader(body))
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, json.NewDecoder(resp.Body).Decode(out))
}

// TestBrowsableURL covers the linkification of listen addresses: host-less and
// all-interface addresses become localhost; explicit hosts are preserved.
func TestBrowsableURL(t *testing.T) {
	tests := []struct {
		name string
		addr string
		want string
	}{
		{"host-less all-interfaces", ":8090", "http://localhost:8090"},
		{"explicit all-interfaces v4", "0.0.0.0:8090", "http://localhost:8090"},
		{"explicit all-interfaces v6", "[::]:8090", "http://localhost:8090"},
		{"explicit host preserved", "127.0.0.1:9000", "http://127.0.0.1:9000"},
		{"named host preserved", "localhost:3000", "http://localhost:3000"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, browsableURL(tt.addr))
		})
	}
}

// TestExecute_HomeConfirmHandshake verifies the two-step home flow: from a
// routable location 'home' shows a plan and arms confirmation, then 'y'
// completes the journey back to the start location.
func TestExecute_HomeConfirmHandshake(t *testing.T) {
	s := newTestServer(t)
	start := s.single.app.Snapshot().Location

	s.execute(s.single, "travel station")

	plan := s.execute(s.single, "home")
	require.True(t, s.single.con.AwaitingHomeConfirm(), "home should arm confirmation from a routable location")
	assert.Contains(t, plan, "Route home")
	assert.True(t, facade.NeedsHomeConfirm(plan))

	s.execute(s.single, "y")
	assert.False(t, s.single.con.AwaitingHomeConfirm(), "confirmation flag clears after y")
	assert.Equal(t, start, s.single.app.Snapshot().Location)
}

// TestExecute_HomeCancel confirms answering 'n' cancels the journey without
// moving the traveller.
func TestExecute_HomeCancel(t *testing.T) {
	s := newTestServer(t)
	s.execute(s.single, "travel station")

	s.execute(s.single, "home")
	require.True(t, s.single.con.AwaitingHomeConfirm())

	resp := s.execute(s.single, "n")
	assert.Equal(t, "Cancelled.", resp)
	assert.False(t, s.single.con.AwaitingHomeConfirm())
	assert.Equal(t, "station", s.single.app.Snapshot().Location, "cancelling must not move the traveller")
}

// TestExecute_TerminalHome_NoConfirmPrompt covers the guard that a terminal
// 'home' result — one that is a plain message rather than an actionable plan —
// never arms confirmation. From the start location there is nothing to unwind
// and no walk to make, so GoHome returns "already home" and awaitingHomeConfirm
// must stay false. (The seed world is fully two-way, so a walked-to leaf like
// park now has a route home; the no-route branch is covered at the command layer
// in return_home_test.go.)
func TestExecute_TerminalHome_NoConfirmPrompt(t *testing.T) {
	s := newTestServer(t)

	resp := s.execute(s.single, "home")
	assert.Contains(t, resp, facade.MsgAlreadyHome)
	assert.False(t, s.single.con.AwaitingHomeConfirm())
}

// TestHandlers exercises the JSON API over httptest: state is served, execute
// requires POST, and a posted command is reflected in the returned session.
func TestHandlers(t *testing.T) {
	s := newTestServer(t)
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()

	var initial stateDTO
	getJSON(t, srv.URL+"/api/state", &initial)
	require.NotEmpty(t, initial.Session.Location)

	resp, err := http.Get(srv.URL + "/api/execute")
	require.NoError(t, err)
	_ = resp.Body.Close()
	assert.Equal(t, http.StatusMethodNotAllowed, resp.StatusCode)

	var moved stateDTO
	postJSON(t, srv.URL+"/api/execute", `{"command":"travel station"}`, &moved)
	assert.Equal(t, "station", moved.Session.Location)
}

// TestReset_RestoresStartingMap covers the full server-side reset: after a
// reality transition has grown the graph and moved the session off base
// reality, POST /api/reset rebuilds the starting map (only the six starter
// nodes) and returns the session home in base reality.
func TestReset_RestoresStartingMap(t *testing.T) {
	s := newTestServer(t)
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()

	starterIDs := s.single.app.GraphSnapshot().Nodes
	require.Len(t, starterIDs, 6, "the starter map has six nodes")

	// Grow the graph with a reality transition; the branch adds new locations.
	postJSON(t, srv.URL+"/api/execute", `{"command":"shift"}`, &stateDTO{})
	grown := s.single.app.GraphSnapshot()
	require.Greater(t, len(grown.Nodes), len(starterIDs), "shift must branch new locations onto the map")

	var reset stateDTO
	postJSON(t, srv.URL+"/api/reset", `{}`, &reset)

	assert.Len(t, reset.Graph.Nodes, 6, "reset restores only the starter nodes")
	assert.Equal(t, "home", reset.Session.Location, "reset returns the session home")
	assert.Equal(t, "Q0", reset.Session.Quantum, "reset returns to base reality")
	assert.Equal(t, 0.0, reset.Session.CumulativeCost, "reset clears the journey cost")
	assert.True(t, reset.Dirty, "reset diverges from the saved map, so it is dirty")

	// A non-POST request is rejected, mirroring the other mutating endpoints.
	resp, err := http.Get(srv.URL + "/api/reset")
	require.NoError(t, err)
	_ = resp.Body.Close()
	assert.Equal(t, http.StatusMethodNotAllowed, resp.StatusCode)
}

// nodesByID indexes a graph snapshot's nodes for direct lookup in assertions.
func nodesByID(g facade.GraphSnapshot) map[string]facade.NodeSnapshot {
	m := make(map[string]facade.NodeSnapshot, len(g.Nodes))
	for _, n := range g.Nodes {
		m[n.ID] = n
	}
	return m
}

// TestGraphSnapshot_Reachability covers the reachability flag the web UI colours
// nodes by: from the start location every physically-connected node is reachable
// and the current node itself is not, edges expose their travel mode, and the
// flag recomputes for the new location after a move. The seed world is fully
// two-way, so after walking to 'park' you can still reach everywhere you came
// from — proving the flag recomputes per location rather than being baked in once.
func TestGraphSnapshot_Reachability(t *testing.T) {
	s := newTestServer(t)
	start := s.single.app.Snapshot().Location

	g := s.single.app.GraphSnapshot()
	nodes := nodesByID(g)
	require.Contains(t, nodes, start, "start location must appear in the graph")
	assert.False(t, nodes[start].Reachable, "the current location is never marked reachable")
	assert.True(t, nodes["station"].Reachable, "station is one physical hop from home")
	assert.True(t, nodes["park"].Reachable, "park is one physical hop from home")
	assert.True(t, nodes["city-centre"].Reachable, "city-centre is reachable via the rail hop from station")

	modes := map[string]bool{}
	require.NotEmpty(t, g.Edges, "edges must be exposed for the map to draw")
	for _, e := range g.Edges {
		modes[e.Mode] = true
	}
	assert.True(t, modes["walk"], "walk edges are exposed with their mode string")
	assert.True(t, modes["rail"], "rail edges are exposed with their mode string")

	// Reachability is relative to the current location: after moving to park the
	// current node stops being reachable while everywhere it connects back to
	// stays reachable, proving the flag recomputes per location rather than being
	// baked in once. The seed edges are now two-way, so park routes back to home
	// and on to station and city-centre.
	s.execute(s.single, "travel park")
	nodes = nodesByID(s.single.app.GraphSnapshot())
	assert.False(t, nodes["park"].Reachable, "the new current location is not reachable")
	for _, id := range []string{start, "station", "city-centre"} {
		assert.Truef(t, nodes[id].Reachable, "%s is reachable back from park now the seed world is two-way", id)
	}
}

// TestState_JSONKeysMatchFrontend locks the JSON contract the browser relies on.
// The snapshot structs carry no json tags, so Go emits the exported field names
// verbatim; the front-end reads exactly these keys, so if a tag is ever added this
// test fails before the UI silently breaks. Decoding into maps asserts the keys, not
// just that the typed structs happen to round-trip.
func TestState_JSONKeysMatchFrontend(t *testing.T) {
	s := newTestServer(t)
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()

	resp, err := http.Get(srv.URL + "/api/state")
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	var payload struct {
		Session map[string]any `json:"session"`
		Graph   struct {
			Nodes []map[string]any `json:"Nodes"`
			Edges []map[string]any `json:"Edges"`
		} `json:"graph"`
	}
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&payload))

	for _, key := range []string{"Location", "Quantum", "ShortOntoAddress", "Place", "Scene", "Peeks", "Previews"} {
		assert.Containsf(t, payload.Session, key, "session JSON must expose %q for the HUD", key)
	}
	require.NotEmpty(t, payload.Graph.Nodes, "graph must expose nodes")
	for _, key := range []string{"ID", "Name", "Mathematics", "Universe", "HubbleVolume", "Quantum", "Simulation", "Consensus", "Observer", "Location", "Depth", "Reachable"} {
		assert.Containsf(t, payload.Graph.Nodes[0], key, "node JSON must expose %q for colouring and deterministic layout", key)
	}
	require.NotEmpty(t, payload.Graph.Edges, "graph must expose edges")
	for _, key := range []string{"From", "To", "Mode"} {
		assert.Containsf(t, payload.Graph.Edges[0], key, "edge JSON must expose %q for mode styling", key)
	}
}

// TestState_GameMode: the state says whether game mode is on, for the header's
// game button, and follows the game command.
func TestState_GameMode(t *testing.T) {
	s := newTestServer(t, facade.WithEnergy(100, 5))
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()
	game := func(resp *http.Response) bool {
		t.Helper()
		defer func() { _ = resp.Body.Close() }()
		var payload struct {
			Game    bool `json:"game"`
			Session struct{ HasEnergy bool }
		}
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&payload))
		assert.Equal(t, payload.Game, payload.Session.HasEnergy, "the energy pool follows game mode")
		return payload.Game
	}

	resp, err := http.Get(srv.URL + "/api/state")
	require.NoError(t, err)
	assert.True(t, game(resp))

	resp, err = http.Post(srv.URL+"/api/execute", "application/json", strings.NewReader(`{"command":"game off"}`))
	require.NoError(t, err)
	assert.False(t, game(resp))
}

// TestScenePicture_DrawsEveryVisual: the scene picture (static/look.js)
// knows every visual a scene note can carry and has a drawing for every place
// on the starting map, so no change the words describe is missing from the
// picture.
func TestScenePicture_DrawsEveryVisual(t *testing.T) {
	src, err := staticFS.ReadFile("static/look.js")
	require.NoError(t, err)
	look := string(src)
	for _, v := range universe.Visuals() {
		assert.Truef(t, strings.Contains(look, `"`+v+`"`), "look.js VISUALS must list %q", v)
	}

	s := newTestServer(t)
	for _, n := range s.single.app.GraphSnapshot().Nodes {
		assert.Truef(t, strings.Contains(look, `"`+n.ID+`"`), "look.js PLACES must have a drawing for %q", n.ID)
	}
}

// TestState_GameFieldsSerialized covers the game HUD contract: with energy and
// target in force, /api/state must expose every game field the front-end reads
// (renderGame), and those fields must track win progression — energy draws
// down as moves are spent, the objective flips to reached at the target, and to
// won once home again. A non-game server omits the game state, so only a
// game-enabled server proves the fields.
func TestState_GameFieldsSerialized(t *testing.T) {
	s := newTestServer(t,
		facade.WithEnergy(facade.DefaultEnergyMax, facade.DefaultRegenPerMove),
		facade.WithTargets(facade.DefaultQuestChain(universe.DefaultCoordinateVO())[0]),
	)
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()

	// Decode the raw JSON into a map so the assertions check the wire keys the
	// browser reads, not just that the typed struct round-trips.
	resp, err := http.Get(srv.URL + "/api/state")
	require.NoError(t, err)
	var keyed struct {
		Session map[string]any `json:"session"`
	}
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&keyed))
	_ = resp.Body.Close()
	for _, key := range []string{"HasEnergy", "EnergyMax", "Energy", "RemainingEnergy", "RegenPerMove", "HasTarget", "TargetAddress", "TargetShortAddress", "ReachedTarget", "Won", "ObjectiveCount", "ObjectivesDone", "Objectives", "Par", "Stars", "Quest", "Carrying", "CarryingKind", "ArtefactHere", "SearchCost"} {
		assert.Containsf(t, keyed.Session, key, "session JSON must expose %q for the game HUD", key)
	}

	var initial stateDTO
	getJSON(t, srv.URL+"/api/state", &initial)
	assert.True(t, initial.Session.HasEnergy)
	assert.Equal(t, facade.DefaultEnergyMax, initial.Session.EnergyMax)
	assert.Equal(t, facade.DefaultEnergyMax, initial.Session.RemainingEnergy)
	assert.True(t, initial.Session.HasTarget)
	assert.False(t, initial.Session.ReachedTarget)
	assert.False(t, initial.Session.Won)
	// Par is the optimal round trip to the Q2 objective (2 shifts out + 2 back);
	// no stars are awarded until the objective is complete. This server runs a
	// single-objective quest, so the chain has one waypoint, none yet reached.
	assert.Equal(t, 80.0, initial.Session.Par)
	assert.Equal(t, 0, initial.Session.Stars)
	assert.Equal(t, 1, initial.Session.ObjectiveCount)
	assert.Equal(t, 0, initial.Session.ObjectivesDone)

	// Two quantum shifts reach the Q2 objective: reached but not yet won, and the
	// budget has drawn down below its start.
	postJSON(t, srv.URL+"/api/execute", `{"command":"shift"}`, &stateDTO{})
	var reached stateDTO
	postJSON(t, srv.URL+"/api/execute", `{"command":"shift"}`, &reached)
	assert.True(t, reached.Session.ReachedTarget, "arriving at the target marks it reached")
	assert.False(t, reached.Session.Won, "reaching the target is not a win until home again")
	assert.Less(t, reached.Session.RemainingEnergy, facade.DefaultEnergyMax, "shifts spend energy")

	// Shifting back to home after reaching wins.
	postJSON(t, srv.URL+"/api/execute", `{"command":"shift back"}`, &stateDTO{})
	var won stateDTO
	postJSON(t, srv.URL+"/api/execute", `{"command":"shift back"}`, &won)
	assert.True(t, won.Session.Won, "reached target and returned home wins")
	assert.Equal(t, "home", won.Session.Location)
	// The four-shift run is optimal (cost equals par), so it earns full marks.
	assert.Equal(t, 3, won.Session.Stars, "an at-par win earns three stars")
}

// TestServe_SavesOnShutdown covers the graceful stop a host sends (SIGINT /
// SIGTERM cancel the context in Run): serve finishes, then writes unsaved
// progress to the data file, so stopping an idle machine never loses the game.
func TestServe_SavesOnShutdown(t *testing.T) {
	s := newTestServer(t)
	dataFile := os.Getenv("ONTO_DATA_FILE")
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- serve(ctx, s, ln) }()

	var st stateDTO
	postJSON(t, "http://"+ln.Addr().String()+"/api/execute", `{"command":"shift"}`, &st)
	require.True(t, st.Dirty, "a shift leaves unsaved changes")
	_, statErr := os.Stat(dataFile)
	require.True(t, os.IsNotExist(statErr), "nothing is written before the stop")

	cancel()
	select {
	case err := <-done:
		require.NoError(t, err)
	case <-time.After(5 * time.Second):
		t.Fatal("serve did not stop")
	}
	data, err := os.ReadFile(dataFile)
	require.NoError(t, err)
	assert.Contains(t, string(data), "Q1", "the shifted-to branch was saved")
	assert.False(t, s.single.app.IsDirty())
}

// TestPassword_ProtectsEverythingButHealthz: with a password set, the page and
// the API need it (any username), a wrong or missing one gets 401 with a
// sign-in challenge, and /healthz stays open for the host's health check.
func TestPassword_ProtectsEverythingButHealthz(t *testing.T) {
	s := newTestServer(t)
	s.password = "correct horse"
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()

	get := func(path, user, pw string) *http.Response {
		req, err := http.NewRequest(http.MethodGet, srv.URL+path, nil)
		require.NoError(t, err)
		if user != "" || pw != "" {
			req.SetBasicAuth(user, pw)
		}
		resp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		_ = resp.Body.Close()
		return resp
	}

	for _, path := range []string{"/", "/api/state"} {
		resp := get(path, "", "")
		assert.Equal(t, http.StatusUnauthorized, resp.StatusCode, path)
		assert.Contains(t, resp.Header.Get("WWW-Authenticate"), "Basic", path)
		assert.Equal(t, http.StatusUnauthorized, get(path, "me", "wrong").StatusCode, path)
		assert.Equal(t, http.StatusOK, get(path, "anyone", "correct horse").StatusCode, path)
	}
	assert.Equal(t, http.StatusOK, get("/healthz", "", "").StatusCode)

	// A POST without the password can't change the game.
	resp, err := http.Post(srv.URL+"/api/execute", "application/json", strings.NewReader(`{"command":"shift"}`))
	require.NoError(t, err)
	_ = resp.Body.Close()
	assert.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	assert.False(t, s.single.app.IsDirty(), "the rejected request did nothing")
}

// TestPassword_OpenWhenUnset: with no password (local play) everything is open.
func TestPassword_OpenWhenUnset(t *testing.T) {
	srv := httptest.NewServer(newTestServer(t).Handler())
	defer srv.Close()
	resp, err := http.Get(srv.URL + "/api/state")
	require.NoError(t, err)
	_ = resp.Body.Close()
	assert.Equal(t, http.StatusOK, resp.StatusCode)
}

// TestPasswordFromEnv: ONTO_REQUIRE_PASSWORD (set in fly.toml) refuses to run
// without a password, so a deployment can't go live open by accident.
func TestPasswordFromEnv(t *testing.T) {
	t.Setenv("ONTO_WEB_PASSWORD", "")
	t.Setenv("ONTO_REQUIRE_PASSWORD", "")
	pw, err := passwordFromEnv()
	require.NoError(t, err)
	assert.Empty(t, pw, "open by default for local play")

	t.Setenv("ONTO_REQUIRE_PASSWORD", "1")
	_, err = passwordFromEnv()
	assert.Error(t, err, "required but missing")

	t.Setenv("ONTO_WEB_PASSWORD", "s3cret")
	pw, err = passwordFromEnv()
	require.NoError(t, err)
	assert.Equal(t, "s3cret", pw)
}
