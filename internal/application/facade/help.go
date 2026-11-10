package facade

import "strings"

// helpObjective is Help's account of the game, under its heading.
var helpObjective = strings.Join([]string{
	"Objective:",
	"Each game is an expedition: recover two or three artefacts, one at a time,",
	"carrying each home before setting out for the next; the last one home wins.",
	"'daily' starts the day's expedition (your best each day is kept); 'quest' a",
	"random one. Where each lies is a clue: the place, and what its reality is",
	"like. Work out the reality from the scene notes and the rifts' glimpses; there",
	"is no beacon until you arrive in it. 'hint' gives it away (25). In the walk",
	"view the artefact is hidden about the place: walk up to it ('take'); elsewhere",
	"'search' finds it (30).",
	"",
	"Every move spends energy from a pool that refills a little after each move; a",
	"move you can't afford is refused and costs nothing. Par is the cheapest way",
	"round: at par, three stars; within twice par, two. Home is always allowed.",
	"",
	"Reality debt builds with every move away from home (faster while carrying):",
	"past 50 no energy comes back, past 75 moves cost 10 more, at 100 reality throws",
	"you home and you drop what you carry. Home clears it.",
	"",
	"You start knowing travel, shift and time; drift, observe, simulate and hubble",
	"are learned in turn by finding a shard of each rift ('moves' says where).",
	"Some realities hold snares (an observer lock, a time eddy, consensus collapse,",
	"a σ leak), never on the way to what you're after; home always gets you out.",
	"Some realities are unstable: as you arrive their rifts start closing, one by",
	"one, over a minute; get out in time, or be thrown home without what you carry.",
	"'photograph' notes a reality's oddities in your field journal ('journal').",
	"",
	"(A quest from ONTO_QUEST or ONTO_OBJECTIVES is a chain of coordinates to reach",
	"instead, returning home after each. 'game off' lifts every limit.)",
}, "\n")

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
		"shift                  Move forward to the next quantum branch",
		"shift back             Return to the previous quantum branch",
		"time <RFC3339>         Move to a temporal location",
		"hubble                 Travel to the same place in the next, more distant Hubble volume",
		"hubble back            Return to the previous Hubble volume",
		"universe               Shift forward to the next bubble universe",
		"universe back          Return to the previous bubble universe",
		"mathematical           Shift forward to the next mathematical structure",
		"mathematical back      Return to the previous mathematical structure",
		"save                   Persist the current universe graph to disk",
		"daily                  Set out on today's expedition (the same for everyone today)",
		"quest                  Set out on a new random expedition (or quest, from ONTO_OBJECTIVES)",
		"take [shard|artefact]  Pick up what you have found (the walk view does this)",
		"search                 Search the place for its artefact (costs 30)",
		"bests                  List your personal bests on the daily expeditions",
		"hint                   Give away the reality the current clue describes (costs 25)",
		"moves                  List the reality moves you know, and where to learn the next",
		"photograph             Photograph the oddities here for your field journal",
		"journal                Read your field journal and achievements",
		"game on|off            Turn the energy limit and objectives on or off",
		"<number>               Take a numbered possible journey",
		"help                   Show this list",
		"exit                   Leave the app",
		"",
		helpObjective,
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
		{Name: "shift", Description: "Move to the next quantum branch of your current location"},
		{Name: "time", Description: "Move to a temporal location at an RFC3339 timestamp"},
		{Name: "hubble", Description: "Travel to a distant Hubble volume (Tegmark Level I): same place and physics, different history"},
		{Name: "universe", Description: "Shift to the next bubble universe of your current location"},
		{Name: "mathematical", Description: "Shift to the next mathematical structure of your current location"},
		{Name: "save", Description: "Persist the current universe graph to disk"},
		{Name: "daily", Description: "Set out on today's expedition, the same for everyone today"},
		{Name: "quest", Description: "Set out on a new random expedition (or quest, from ONTO_OBJECTIVES)"},
		{Name: "take", Description: "Pick up the artefact you have found (the walk view does this when you reach it)"},
		{Name: "search", Description: "Search the place for its artefact, for 30"},
		{Name: "bests", Description: "List your personal bests on the daily expeditions"},
		{Name: "hint", Description: "Give away the reality the current clue describes, for 25"},
		{Name: "moves", Description: "List the reality moves you know, and where the shard of the next lies"},
		{Name: "photograph", Description: "Photograph the oddities here for your field journal"},
		{Name: "journal", Description: "Read your field journal and achievements"},
		{Name: "game", Description: "Turn game mode (the energy limit and objectives) on or off"},
		{Name: "exit", Description: "Exit the app"},
	}
}
