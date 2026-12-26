package web

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/petherin/onto/internal/bootstrap"
)

// browser is a client with cookies of its own: a player's browser.
type browser struct {
	t   *testing.T
	c   *http.Client
	url string
}

func newBrowser(t *testing.T, url string) *browser {
	jar, _ := cookiejar.New(nil)
	return &browser{t: t, c: &http.Client{Jar: jar}, url: url}
}

func (b *browser) post(path string, body any) (*http.Response, stateDTO) {
	b.t.Helper()
	data, _ := json.Marshal(body)
	req, _ := http.NewRequest(http.MethodPost, b.url+path, bytes.NewReader(data))
	req.Header.Set("Content-Type", "application/json")
	resp, err := b.c.Do(req)
	require.NoError(b.t, err)
	defer func() { _ = resp.Body.Close() }()
	var st stateDTO
	_ = json.NewDecoder(resp.Body).Decode(&st)
	return resp, st
}

func (b *browser) run(cmd string) stateDTO {
	b.t.Helper()
	_, st := b.post("/api/execute", map[string]string{"command": cmd})
	return st
}

func (b *browser) code() string {
	b.t.Helper()
	resp, err := b.c.Get(b.url + "/api/player")
	require.NoError(b.t, err)
	defer func() { _ = resp.Body.Close() }()
	var out struct{ Code string }
	require.NoError(b.t, json.NewDecoder(resp.Body).Decode(&out))
	return out.Code
}

func playersServer(t *testing.T, db string) (*httptest.Server, *bootstrap.Lobby) {
	t.Helper()
	t.Setenv("ONTO_NEW_PLAYERS_PER_HOUR", "100")
	cfg := bootstrap.Config{StartLocation: "home", Game: true, DBFile: db}
	lobby, err := bootstrap.NewLobby(cfg)
	require.NoError(t, err)
	srv := httptest.NewServer(NewPlayersServer(lobby).Handler())
	return srv, lobby
}

func TestPlayers_EachHasTheirOwnGameKeptBetweenVisits(t *testing.T) {
	db := filepath.Join(t.TempDir(), "onto.db")
	srv, lobby := playersServer(t, db)
	alice, bob := newBrowser(t, srv.URL), newBrowser(t, srv.URL)

	require.Equal(t, 1, alice.run("drift").Session.Consensus)
	require.Equal(t, 0, bob.run("where").Session.Consensus, "Bob's game is his own")
	require.Equal(t, 1, alice.run("where").Session.Consensus)
	aliceDebt := alice.run("where").Session.Debt
	require.NotEmpty(t, alice.code())
	require.NotEqual(t, alice.code(), bob.code())

	// The server restarts: everyone's game is where they left it.
	srv.Close()
	require.NoError(t, lobby.Close())
	srv, lobby = playersServer(t, db)
	defer srv.Close()
	defer func() { _ = lobby.Close() }()
	alice.url, bob.url = srv.URL, srv.URL
	st := alice.run("where")
	require.Equal(t, 1, st.Session.Consensus, "kept")
	require.Equal(t, aliceDebt, st.Session.Debt)
	require.Equal(t, 0, bob.run("where").Session.Consensus)

	// On another device, Alice's code carries her game over.
	phone := newBrowser(t, srv.URL)
	require.Equal(t, 0, phone.run("where").Session.Consensus, "a new traveller to begin with")
	resp, claimed := phone.post("/api/claim", map[string]string{"code": alice.code()})
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, 1, claimed.Session.Consensus)
	require.Equal(t, 1, phone.run("where").Session.Consensus, "and stays this browser's")
	resp, _ = phone.post("/api/claim", map[string]string{"code": "AAAAA-AAAAA"})
	require.Equal(t, http.StatusNotFound, resp.StatusCode)

	// Resetting the map is Alice's alone.
	alice.post("/api/reset", map[string]string{})
	require.Equal(t, 0, alice.run("where").Session.Consensus)
	require.Len(t, bob.run("where").Graph.Nodes, len(alice.run("where").Graph.Nodes), "both on the starter map again")
}

func TestPlayers_NewTravellersAreRateLimited(t *testing.T) {
	db := filepath.Join(t.TempDir(), "onto.db")
	t.Setenv("ONTO_NEW_PLAYERS_PER_HOUR", "2")
	lobby, err := bootstrap.NewLobby(bootstrap.Config{StartLocation: "home", Game: true, DBFile: db})
	require.NoError(t, err)
	defer func() { _ = lobby.Close() }()
	srv := httptest.NewServer(NewPlayersServer(lobby).Handler())
	defer srv.Close()
	for i := 0; i < 2; i++ {
		resp, err := http.Get(srv.URL + "/api/state")
		require.NoError(t, err)
		_ = resp.Body.Close()
		require.Equal(t, http.StatusOK, resp.StatusCode)
	}
	resp, err := http.Get(srv.URL + "/api/state")
	require.NoError(t, err)
	_ = resp.Body.Close()
	require.Equal(t, http.StatusTooManyRequests, resp.StatusCode, "a cookie-less client can't make travellers without end")
}

// The scene is nobody's game, so it must answer where each has their own.
func TestPlayers_SceneIsDescribedFromHome(t *testing.T) {
	srv, lobby := playersServer(t, filepath.Join(t.TempDir(), "onto.db"))
	defer func() { _ = lobby.Close() }()
	defer srv.Close()

	resp, err := http.Get(srv.URL + "/api/scene?consensus=1")
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	var scene struct{ Address string }
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&scene))
	assert.Contains(t, scene.Address, "cons:1")
	assert.Contains(t, scene.Address, lobby.Home().Location)
}
