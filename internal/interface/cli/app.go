// Package cli is the readline delivery mechanism for the Onto application. It
// owns the interactive terminal run loop and tab-completion. All application
// logic lives in internal/application/facade; this package only handles I/O.
package cli

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/chzyer/readline"
	"github.com/petherin/onto/internal/application/facade"
)

// App is the CLI delivery wrapper. It holds a facade.App and owns the
// readline/bufio run loop; it has no application logic of its own.
type App struct {
	app *facade.App
	// in and out are where the plain REPL reads commands and everything is
	// printed: the terminal in production, a script and a buffer in tests.
	in  io.Reader
	out io.Writer
}

// New wraps a fully-wired facade.App in the CLI delivery mechanism, reading
// from stdin and printing to stdout.
func New(app *facade.App) *App {
	return &App{app: app, in: os.Stdin, out: os.Stdout}
}

// Execute delegates to the facade.
func (a *App) Execute(input string) string { return a.app.Execute(input) }

// GoHome delegates to the facade.
func (a *App) GoHome() string { return a.app.GoHome() }

// GoHomeConfirm delegates to the facade.
func (a *App) GoHomeConfirm() string { return a.app.GoHomeConfirm() }

// SaveIfDirty delegates to the facade.
func (a *App) SaveIfDirty() error { return a.app.SaveIfDirty() }

func (a *App) warnIfSaveBeforeExitFails() {
	if err := a.app.SaveIfDirty(); err != nil {
		a.say(fmt.Sprintf(fmtExitSaveWarning, err))
	}
}

// handleHome runs the two-step 'home' confirmation flow shared by both REPLs.
// readConfirm reads the user's y/n answer; the two loops differ only in how they
// read it (readline vs bufio), so that is passed in as a closure.
func (a *App) handleHome(readConfirm func() string) {
	plan := a.app.GoHome()
	a.say(plan)
	if !facade.NeedsHomeConfirm(plan) {
		return
	}
	if strings.ToLower(strings.TrimSpace(readConfirm())) == "y" {
		a.say(a.app.GoHomeConfirm())
	} else {
		a.say("Cancelled.")
	}
}

// runCommand executes one command line and prints its response. It returns true
// when the REPL should exit (the user asked to quit).
func (a *App) runCommand(trimmed string) bool {
	response := a.app.Execute(trimmed)
	if response == msgGoodbye {
		a.warnIfSaveBeforeExitFails()
		a.say(response)
		return true
	}
	if response != "" {
		a.say(response)
	}
	return false
}

// Run starts the interactive readline REPL. Falls back to plain bufio when
// stdout is not a TTY (e.g. in tests or pipes).
func (a *App) Run() {
	a.printWelcome()

	rl, err := readline.NewEx(&readline.Config{
		Prompt:          a.Prompt(),
		AutoComplete:    NewCompleter(a),
		HistoryFile:     os.TempDir() + "/onto_history",
		InterruptPrompt: "^C",
		EOFPrompt:       "exit",
	})
	if err != nil {
		a.runPlain()
		return
	}
	defer func() { _ = rl.Close() }()

	for {
		rl.SetPrompt(a.Prompt())
		line, err := rl.Readline()
		if err != nil {
			a.warnIfSaveBeforeExitFails()
			break
		}
		trimmed := strings.TrimSpace(line)

		if fields := strings.Fields(trimmed); len(fields) > 0 && fields[0] == "home" {
			a.handleHome(func() string {
				rl.SetPrompt("")
				confirm, _ := rl.Readline()
				return confirm
			})
			continue
		}

		if a.runCommand(trimmed) {
			break
		}
	}
}

// runPlain is the non-readline fallback REPL, used when readline cannot start.
// It reads commands line by line from a.in.
func (a *App) runPlain() {
	reader := bufio.NewReader(a.in)
	for {
		a.write(a.Prompt())
		input, err := reader.ReadString('\n')
		if err != nil {
			a.warnIfSaveBeforeExitFails()
			break
		}
		trimmed := strings.TrimSpace(input)

		if fields := strings.Fields(trimmed); len(fields) > 0 && fields[0] == "home" {
			a.handleHome(func() string {
				confirm, _ := reader.ReadString('\n')
				return confirm
			})
			continue
		}

		if a.runCommand(trimmed) {
			break
		}
	}
}

func (a *App) printWelcome() {
	a.say(AppVersion)
	a.say()
	a.say("Type 'help' to see the available commands. Press Tab to complete commands and destinations.")
	a.say()
	a.say("Current Position")
	a.say(a.app.Where())
	a.say()
}

// say prints a line of output, and write prints text with no newline. A
// failed write to the terminal has nowhere to be reported, so it is ignored.
func (a *App) say(args ...any) { _, _ = fmt.Fprintln(a.out, args...) }

func (a *App) write(s string) { _, _ = fmt.Fprint(a.out, s) }
