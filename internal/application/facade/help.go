package facade

import "strings"

// Help returns the usage text listing all available commands.
func (a *App) Help() string {
	return strings.Join([]string{
		"Usage",
		"",
		"where                  Show your current reality coordinate",
		"look                   Describe your current location",
		"ls                     List nearby connected locations",
		"route <destination>    Plan a route to a known place",
		"travel <destination>   Move to a known place",
		"home                   Return home: unwind every reality change, then travel back (asks to confirm)",
		"cost                   Show travel cost information",
		"observe <observer>     Change observer perspective",
		"observe back           Return to the previous observer perspective",
		"drift                  Enter the next consensus divergence",
		"align                  Return one level toward shared consensus",
		"simulate               Enter the next nested simulation layer",
		"simulate back          Exit one simulation layer toward base reality",
		"shift                  Jump forward to the next quantum branch",
		"shift back             Return to the previous quantum branch",
		"time <RFC3339>         Move to a temporal location",
		"jump                   Jump drive: thread a wormhole to the next timeline's Hubble volume",
		"jump back              Return to the previous timeline's Hubble volume",
		"universe               Shift forward to the next bubble universe",
		"universe back          Return to the previous bubble universe",
		"mathematical           Shift forward to the next mathematical structure",
		"mathematical back      Return to the previous mathematical structure",
		"save                   Persist the current universe graph to disk",
		"quest                  Roll a new random quest (needs an objective pool: ONTO_OBJECTIVES)",
		"<number>               Take a numbered possible journey",
		"help                   Show this list",
		"exit                   Leave the app",
		"",
		"Objective:",
		"When a game is in force, you start with a regenerating energy pool that every",
		"move spends against (see the per-command costs above and in 'ls'). Each",
		"successful move then refills a flat amount (capped at the pool max), so cheap",
		"moves recover and expensive ones require saving. A move you cannot afford is",
		"refused and costs nothing. Your goal is a quest chain of round trips: reach",
		"each target coordinate in order and return home after each; the last return",
		"home wins. 'where' shows your remaining energy, the objective checklist, the",
		"par (optimal cost), and, once you win, a 1-3 star rating for how close to par",
		"you played. Returning home is always allowed even if it overspends energy.",
		"",
		"Example destinations:",
		"home, station, park, city-centre",
		"",
		"Example commands:",
		"route station",
		"travel station",
		"route park",
	}, "\n")
}

// CommandInfo holds the name and one-line description of a command.
type CommandInfo struct {
	Name        string
	Description string
}

// Commands returns the full list of commands supported by the App.
func (a *App) Commands() []CommandInfo {
	return []CommandInfo{
		{Name: "where", Description: "Show the current reality coordinate"},
		{Name: "look", Description: "Inspect the current location"},
		{Name: "ls", Description: "List connected locations"},
		{Name: "route", Description: "Plan a route to a destination"},
		{Name: "travel", Description: "Travel to a destination"},
		{Name: "home", Description: "Return home, unwinding every reality change, then travelling back"},
		{Name: "cost", Description: "Show travel cost information"},
		{Name: "observe", Description: "Change observer perspective"},
		{Name: "drift", Description: "Enter the next consensus divergence"},
		{Name: "align", Description: "Return one level toward shared consensus"},
		{Name: "simulate", Description: "Enter the next nested simulation layer"},
		{Name: "shift", Description: "Jump to the next quantum branch of your current location"},
		{Name: "time", Description: "Move to a temporal location at an RFC3339 timestamp"},
		{Name: "jump", Description: "Jump drive: thread a wormhole to a distant Hubble volume sharing your location's geography but not its history"},
		{Name: "universe", Description: "Shift to the next bubble universe of your current location"},
		{Name: "mathematical", Description: "Shift to the next mathematical structure of your current location"},
		{Name: "save", Description: "Persist the current universe graph to disk"},
		{Name: "quest", Description: "Roll a new random quest (needs an objective pool: ONTO_OBJECTIVES)"},
		{Name: "exit", Description: "Exit the app"},
	}
}
