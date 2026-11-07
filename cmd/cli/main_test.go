package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/petherin/onto/internal/infrastructure/persistence"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// runMainEnv makes the test binary run main() instead of the tests, so a test
// can start the real program as a subprocess.
const runMainEnv = "ONTO_TEST_RUN_MAIN"

func TestMain(m *testing.M) {
	if os.Getenv(runMainEnv) == "1" {
		main()
		os.Exit(0)
	}
	os.Exit(m.Run())
}

// runCLI starts the real program (bootstrap, facade and CLI wired as in
// production) with the script on stdin and extra environment variables, and
// returns what it printed. The save file and readline history go to a temp
// directory.
func runCLI(t *testing.T, script string, env ...string) (output, dataFile string) {
	t.Helper()
	dir := t.TempDir()
	dataFile = filepath.Join(dir, "locations.json")
	cmd := exec.Command(os.Args[0], "-test.run=^$")
	cmd.Env = append(os.Environ(), runMainEnv+"=1", "ONTO_DATA_FILE="+dataFile, "TMPDIR="+dir)
	cmd.Env = append(cmd.Env, env...)
	cmd.Stdin = strings.NewReader(script)
	out, err := cmd.CombinedOutput()
	require.NoError(t, err, "the CLI should exit cleanly:\n%s", out)
	return string(out), dataFile
}

// TestCLI_PlaysAndSaves plays a short session through the real program: it
// welcomes you at home, makes a reality move, saves and exits, and the save
// file holds the branch it made.
func TestCLI_PlaysAndSaves(t *testing.T) {
	out, dataFile := runCLI(t, "where\nshift\nsave\nexit\n", "ONTO_GAME=0")

	assert.Contains(t, out, "Current Position")
	assert.Contains(t, out, "Quantum branch entered")
	assert.Contains(t, out, "Saved.")
	assert.Contains(t, out, "Goodbye.")

	u, err := persistence.NewJSONRepository(dataFile).Load()
	require.NoError(t, err)
	_, ok := u.GetLocation("home-q1")
	assert.True(t, ok, "the saved map holds the quantum branch")
}

// TestCLI_GameModeShowsObjective starts in game mode by default, with energy
// and the built-in quest.
func TestCLI_GameModeShowsObjective(t *testing.T) {
	out, _ := runCLI(t, "where\nexit\n")

	assert.Contains(t, out, "Energy")
	assert.Contains(t, out, "Objective")
}

// TestCLI_StartLocationFromEnvironment honours ONTO_START_LOCATION.
func TestCLI_StartLocationFromEnvironment(t *testing.T) {
	out, _ := runCLI(t, "exit\n", "ONTO_GAME=0", "ONTO_START_LOCATION=station")

	assert.Contains(t, out, "Location : Station")
}
