package native_test

import (
	"encoding/json"
	"path/filepath"
	"sync"
	"testing"

	"github.com/petherin/onto/internal/bootstrap"
	"github.com/petherin/onto/internal/interface/native"
	"github.com/stretchr/testify/require"
)

func lobby(t *testing.T, dir string) *bootstrap.Lobby {
	t.Helper()
	cfg := bootstrap.Config{StartLocation: "home", Game: true, DBFile: filepath.Join(dir, "onto.db"), UnlockAll: true}
	l, err := bootstrap.NewLobby(cfg)
	require.NoError(t, err)
	return l
}

// decoder reads the state a call returns, failing t on an error.
func decoder(t *testing.T) func([]byte, error) native.State {
	return func(b []byte, err error) native.State {
		t.Helper()
		require.NoError(t, err)
		var s native.State
		require.NoError(t, json.Unmarshal(b, &s))
		return s
	}
}

func TestGame_PlayedInProcessAndKeptBetweenRuns(t *testing.T) {
	dir := t.TempDir()
	decode := decoder(t)
	l := lobby(t, dir)
	g, err := native.Open(l, "")
	require.NoError(t, err)
	id := g.Traveller()
	require.NotEmpty(t, id)

	s := decode(g.State())
	require.Equal(t, "Q0", s.Session.Quantum)
	require.NotEmpty(t, s.Graph.Nodes)
	s = decode(g.Run("shift"))
	require.Equal(t, "Q1", s.Session.Quantum)
	require.Contains(t, s.Response, "Q1")

	// Going home takes two steps, as at the command line.
	s = decode(g.Run("home"))
	require.True(t, s.AwaitingHomeConfirm)
	s = decode(g.Run("n"))
	require.Equal(t, "Cancelled.", s.Response)
	require.Equal(t, "Q1", s.Session.Quantum)

	require.NoError(t, g.Close())
	_, err = g.Run("shift")
	require.ErrorIs(t, err, native.ErrClosed)
	require.NoError(t, l.Close())

	// Opened again from the same folder: where it was left.
	l = lobby(t, dir)
	defer func() { _ = l.Close() }()
	again, err := native.Open(l, id)
	require.NoError(t, err)
	require.Equal(t, id, again.Traveller())
	require.Equal(t, "Q1", decode(again.State()).Session.Quantum)
}

func TestGame_OneLineAtATime(t *testing.T) {
	decode := decoder(t)
	l := lobby(t, t.TempDir())
	defer func() { _ = l.Close() }()
	g, err := native.Open(l, "")
	require.NoError(t, err)
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := g.Run("observe bat")
			require.NoError(t, err)
			_, err = g.Run("observe back")
			require.NoError(t, err)
		}()
	}
	wg.Wait()
	require.Equal(t, "Human", decode(g.State()).Session.Observer)
}
