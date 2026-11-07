package cli

import (
	"bytes"
	"errors"
	"strings"
	"testing"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/petherin/onto/internal/mocks"
	"github.com/stretchr/testify/assert"
	testifymock "github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// runScript plays input through the plain REPL of a CLI over the mocks test
// universe (home and a station a walk apart) and returns everything it
// printed. The mock repository fails the test on any Save it was not told to
// expect, so a script that should not save proves it did not.
func runScript(t *testing.T, input string, expect func(app *App, repo *mocks.MockRepository)) (string, *App) {
	t.Helper()
	repo := mocks.NewMockRepository(t)
	f, err := facade.New(mocks.NewTestUniverse(), repo, "home", navigation.NewBFSPathfinder(), universe.NewClusterLocationGenerator())
	require.NoError(t, err)
	var out bytes.Buffer
	app := &App{app: f, in: strings.NewReader(input), out: &out}
	if expect != nil {
		expect(app, repo)
	}
	app.runPlain()
	return out.String(), app
}

// allowSave lets a script save on the way out: travelling to the test station
// generates the places around it, which leaves unsaved changes.
func allowSave(app *App, repo *mocks.MockRepository) {
	repo.EXPECT().Save(app.app.Aggregate()).Return(nil).Maybe()
}

// TestREPL_RunsCommandsUntilExit prints a prompt before every command, prints
// each response, and stops reading at exit: commands after it never run.
func TestREPL_RunsCommandsUntilExit(t *testing.T) {
	out, app := runScript(t, "where\ntravel station\nexit\nshift\n", allowSave)

	assert.Contains(t, out, "[Leeds/Home] > ", "the prompt names where you are")
	assert.Contains(t, out, "Reality Coordinate", "where's response is printed")
	assert.Contains(t, out, "[Leeds/Station] > ", "the prompt follows the traveller")
	assert.True(t, strings.HasSuffix(out, msgGoodbye+"\n"), "exit says goodbye last")
	assert.Equal(t, "station", app.app.Snapshot().Location)
	assert.NotContains(t, out, "Quantum branch entered", "nothing runs after exit")
}

// TestREPL_BlankLinesPrintNothing re-prompts on a blank line without printing
// a response for it.
func TestREPL_BlankLinesPrintNothing(t *testing.T) {
	out, _ := runScript(t, "\n   \nexit\n", nil)

	assert.Equal(t, strings.Repeat("[Leeds/Home] > ", 3)+msgGoodbye+"\n", out)
}

// TestREPL_HomeConfirmed reads the next line as the answer to the home plan:
// "y" carries out the return.
func TestREPL_HomeConfirmed(t *testing.T) {
	out, app := runScript(t, "travel station\nhome\ny\nexit\n", allowSave)

	assert.Contains(t, out, "Proceed? [y/N]:", "the plan asks for confirmation")
	assert.Contains(t, out, "You are home.")
	assert.Equal(t, "home", app.app.Snapshot().Location, "confirming takes you home")
	assert.NotContains(t, out, "Cancelled.")
}

// TestREPL_HomeCancelled treats anything but "y" as no: the plan is
// cancelled, you stay put, and the answer is not run as a command.
func TestREPL_HomeCancelled(t *testing.T) {
	for _, answer := range []string{"n", "", "where"} {
		t.Run("answer "+answer, func(t *testing.T) {
			out, app := runScript(t, "travel station\nhome\n"+answer+"\nexit\n", allowSave)

			assert.Contains(t, out, "Cancelled.")
			assert.Equal(t, "station", app.app.Snapshot().Location, "cancelling leaves you where you were")
			assert.NotContains(t, out, "Reality Coordinate", "the answer is not run as a command")
		})
	}
}

// TestREPL_HomeAlreadyHomeAsksNothing asks no question when you are already
// home, so the next line runs as an ordinary command.
func TestREPL_HomeAlreadyHomeAsksNothing(t *testing.T) {
	out, _ := runScript(t, "home\nwhere\nexit\n", nil)

	assert.Contains(t, out, "already home")
	assert.NotContains(t, out, "Cancelled.")
	assert.Contains(t, out, "Reality Coordinate", "the line after home runs as a command")
}

// TestREPL_ExitSavesUnsavedChanges saves a dirty session before saying
// goodbye, and leaves a clean one unsaved.
func TestREPL_ExitSavesUnsavedChanges(t *testing.T) {
	t.Run("dirty", func(t *testing.T) {
		out, app := runScript(t, "shift\nexit\n", func(app *App, repo *mocks.MockRepository) {
			repo.EXPECT().Save(app.app.Aggregate()).Return(nil).Once()
		})
		assert.False(t, app.app.IsDirty())
		assert.NotContains(t, out, "Warning")
	})
	t.Run("clean", func(t *testing.T) {
		out, _ := runScript(t, "where\nexit\n", nil)
		assert.NotContains(t, out, "Warning")
	})
}

// TestREPL_EndOfInputSavesUnsavedChanges treats the input running out (Ctrl-D,
// or the end of a piped script) like exit: unsaved changes are saved.
func TestREPL_EndOfInputSavesUnsavedChanges(t *testing.T) {
	out, app := runScript(t, "shift\n", func(app *App, repo *mocks.MockRepository) {
		repo.EXPECT().Save(app.app.Aggregate()).Return(nil).Once()
	})

	assert.False(t, app.app.IsDirty())
	assert.NotContains(t, out, msgGoodbye, "running out of input is not an exit command")
}

// TestREPL_SaveFailureOnExitWarns reports a failed save on the way out rather
// than losing it silently, and still exits.
func TestREPL_SaveFailureOnExitWarns(t *testing.T) {
	for _, script := range []string{"shift\nexit\n", "shift\n"} {
		out, app := runScript(t, script, func(_ *App, repo *mocks.MockRepository) {
			repo.EXPECT().Save(testifymock.Anything).Return(errors.New("disk full")).Once()
		})

		assert.Contains(t, out, "Warning: failed to save before exit: disk full", "script %q", script)
		assert.True(t, app.app.IsDirty(), "the changes are still unsaved")
	}
}

// TestREPL_WelcomeBanner opens with the version, a hint and where you are.
func TestREPL_WelcomeBanner(t *testing.T) {
	var out bytes.Buffer
	app := newTestApp(t)
	app.out = &out

	app.printWelcome()

	banner := out.String()
	assert.True(t, strings.HasPrefix(banner, AppVersion+"\n"))
	assert.Contains(t, banner, "Type 'help'")
	assert.Contains(t, banner, "Current Position\n")
	assert.Contains(t, banner, "Reality Coordinate")
}

// TestRunCommand_OnlyExitStops reports that the REPL should stop only for the
// goodbye response.
func TestRunCommand_OnlyExitStops(t *testing.T) {
	var out bytes.Buffer
	app := newTestApp(t)
	app.out = &out

	assert.False(t, app.runCommand("where"))
	assert.False(t, app.runCommand("nonsense"))
	assert.True(t, app.runCommand("exit"))
	assert.True(t, strings.HasSuffix(out.String(), msgGoodbye+"\n"))
}
