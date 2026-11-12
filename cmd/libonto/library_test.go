package main

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestLibrary_OpenPlayCloseAndOpenAgain(t *testing.T) {
	t.Setenv("ONTO_UNLOCK_ALL", "1")
	var l library
	field := func(b []byte, key string) any {
		var m map[string]any
		require.NoError(t, json.Unmarshal(b, &m), string(b))
		return m[key]
	}
	require.Contains(t, string(l.state()), "OntoOpen first")
	require.Contains(t, string(l.open("")), "no save folder")

	dir := t.TempDir()
	id := field(l.open(dir), "traveller")
	require.NotEmpty(t, id)
	out := l.run("shift")
	require.Nil(t, field(out, "error"), string(out))
	require.Equal(t, "Q1", field(out, "session").(map[string]any)["Quantum"])
	require.Equal(t, "{}", string(l.close()))
	require.Contains(t, string(l.run("shift")), "OntoOpen first")

	require.Equal(t, id, field(l.open(dir), "traveller"), "the same traveller, from the same folder")
	require.Equal(t, "Q1", field(l.state(), "session").(map[string]any)["Quantum"], "where they were")
	l.close()
}
