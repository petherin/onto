package facade

import "strings"

// GoodbyeMessage is what 'exit' says; a Console saves the game on it.
const GoodbyeMessage = "Goodbye."

// Console plays a game a line at a time, as a player types: each command,
// and the two steps going home takes ('home' shows the plan and its cost;
// the next line, 'y', confirms it, anything else cancels). The web view and
// the desktop library both play through one.
type Console struct {
	app          *App
	awaitingHome bool
}

// NewConsole plays app.
func NewConsole(app *App) *Console { return &Console{app: app} }

// App is the game being played.
func (c *Console) App() *App { return c.app }

// AwaitingHomeConfirm reports whether the last line asked to go home and
// the next is to confirm it.
func (c *Console) AwaitingHomeConfirm() bool { return c.awaitingHome }

// Cancel forgets a home plan waiting to be confirmed (a reset, say).
func (c *Console) Cancel() { c.awaitingHome = false }

// Run plays one line, saying what happened ("" for an empty line).
func (c *Console) Run(line string) string {
	line = strings.TrimSpace(line)
	if line == "" {
		return ""
	}
	if c.awaitingHome {
		c.awaitingHome = false
		if strings.EqualFold(line, "y") {
			return c.app.GoHomeConfirm()
		}
		return "Cancelled."
	}
	if strings.Fields(line)[0] == "home" {
		plan := c.app.GoHome()
		c.awaitingHome = NeedsHomeConfirm(plan)
		return plan
	}
	response := c.app.Execute(line)
	if response == GoodbyeMessage {
		if err := c.app.SaveIfDirty(); err != nil {
			return "Warning: failed to save: " + err.Error()
		}
	}
	return response
}
