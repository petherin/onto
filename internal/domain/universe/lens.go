package universe

import (
	"fmt"
	"hash/fnv"
	"strings"
	"time"
)

// RealityNoteVO is one line of what a place is like inside a reality: how the
// axis Mode has changed it. Label names the reality ("quantum Q2").
type RealityNoteVO struct {
	Mode  TravelModeVO
	Label string
	Text  string
}

// SceneNotes describes how the place at coord reads from inside its reality:
// one note per axis that has left base reality, in the order name shells are
// listed. Each note is chosen deterministically from the place and the axis
// value, so coming back to the same reality finds it the same way, while each
// branch of the same place differs. Deeper levels stack more changes, so a
// reality reads stranger the further out it is. Base reality has no notes.
func SceneNotes(coord CoordinateVO) []RealityNoteVO {
	var notes []RealityNoteVO
	for _, a := range shellAxes {
		if a.Shell(coord) == "" || a.lens == nil {
			continue
		}
		notes = append(notes, RealityNoteVO{Mode: a.Mode, Label: a.lensLabel(coord), Text: a.lens(coord)})
	}
	return notes
}

// Peek is a one-line glimpse of what a forward move along the axis would find
// from coord: the first change the next level brings. The observer and time
// axes take a chosen value, so theirs is an invitation rather than a glimpse.
func (a *AxisSpec) Peek(coord CoordinateVO) string {
	if !a.IsLevel() || a.lens == nil {
		return a.peekPrompt
	}
	next := a.WithLevel(coord, a.Level(coord)+1)
	text := a.lens(next)
	if i := strings.Index(text, ". "); i >= 0 {
		text = text[:i+1]
	}
	return text
}

// lensLabel names the reality a note describes, e.g. "quantum Q2", "time 1850".
func (a *AxisSpec) lensLabel(coord CoordinateVO) string {
	if a == TimeAxis {
		return fmt.Sprintf("time %d", coord.Time.UTC().Year())
	}
	if a.Name == "" {
		return a.Shell(coord)
	}
	return a.Name + " " + a.Value(coord)
}

// pick returns n distinct entries of pool chosen by a hash of the keys, so
// the same keys always give the same choice.
func pick(pool []string, n int, keys ...string) []string {
	if n > len(pool) {
		n = len(pool)
	}
	h := fnv.New64a()
	for _, k := range keys {
		_, _ = h.Write([]byte(k))
		_, _ = h.Write([]byte{0})
	}
	seed := h.Sum64()
	idx := make([]int, len(pool))
	for i := range idx {
		idx[i] = i
	}
	out := make([]string, 0, n)
	for i := 0; i < n; i++ {
		seed = seed*6364136223846793005 + 1442695040888963407
		j := i + int(seed>>33)%(len(idx)-i)
		idx[i], idx[j] = idx[j], idx[i]
		out = append(out, pool[idx[i]])
	}
	return out
}

// stacked joins up to maxN changes from pool for a level-n reality: one change
// at level 1, more as the level rises.
func stacked(pool []string, level, maxN int, keys ...string) string {
	n := level
	if n < 1 {
		n = 1
	}
	if n > maxN {
		n = maxN
	}
	return strings.Join(pick(pool, n, keys...), " ")
}

// placeOf is the physical place a coordinate is at, for seeding and text.
func placeOf(c CoordinateVO) string {
	if c.Location == "" {
		return "this place"
	}
	return c.Location
}

var quantumDetails = []string{
	"The front door is painted a colour you don't remember.",
	"A tree stands where there was none.",
	"Every clock runs a minute fast.",
	"Someone has moved each chair a little to the left.",
	"A song you have never heard is playing somewhere close.",
	"The street sign spells the name slightly differently.",
	"A dog you don't know greets you by name.",
	"There is one more window than there should be.",
}

var hubbleHistories = []string{
	"Here %s was never built: there is only moorland and wind.",
	"Here %s was flooded centuries ago and is reached by boat.",
	"Here %s stands among the ruins of a war you have never heard of.",
	"Here %s is older, its stone worn smooth by an extra thousand years.",
	"Here %s belongs to a people who write from right to left.",
	"Here the sky over %s holds two moons.",
	"Here %s is a shrine, and strangers leave offerings at the door.",
	"Here %s was abandoned in a hurry; meals still sit on the tables.",
}

var universePhysics = []string{
	"Gravity is lighter: dropped things drift down like leaves.",
	"Light comes in colours you have no names for.",
	"Sound is slow; you hear your footsteps a second late.",
	"Everything casts two shadows.",
	"Water climbs uphill in thin silver threads.",
	"Warm things grow warmer on their own.",
	"Iron here is soft as wax.",
	"The air tastes faintly of electricity.",
}

var mathBreaks = []string{
	"The corners don't add up: the room has five right angles.",
	"The corridor ahead is longer than the building.",
	"Counting the windows gives a different answer each time.",
	"Parallel lines meet just past the doorway.",
	"Each object is made of smaller copies of itself.",
	"The far wall is also right beside you.",
	"Walking in a straight line brings you back where you started.",
	"There is a direction here you have no word for.",
}

var simulationGlitches = []string{
	"The same passer-by walks past again. And again.",
	"Faraway textures sharpen a moment after you look.",
	"Look closely and the brickwork repeats.",
	"Under everything, a faint hum, like a cooling fan.",
	"For an instant the sky shows a grid.",
	"A sign reads PLACEHOLDER.",
	"Your reflection is a frame behind you.",
	"Doors you haven't looked at yet aren't there.",
}

var consensusDrifts = []string{
	"Two people argue about whether there is a fountain here. You can see it; they can't.",
	"The map on the wall disagrees with the street.",
	"People keep calling %s by another name.",
	"Some things are only there while someone is looking.",
	"The way you came in no longer matches the way out.",
	"Everyone agrees it has always been like this. It hasn't.",
	"A plaque commemorates an event nobody else remembers.",
}

// observerSenses describes a place through some well-known perspectives; any
// other observer gets observerFallback.
var observerSenses = map[string]string{
	"bat":           "You see by echo: hard walls ring back, soft things swallow your calls, and the open air above is a vast quiet.",
	"dog":           "The place is a map of smells: who passed, when, and what they ate. Colours have faded to blues and yellows.",
	"cat":           "Every high ledge is an invitation. Small movements at the edge of sight demand attention.",
	"bee":           "Flowers blaze with ultraviolet runways. You feel the sun's direction like a compass.",
	"eagle":         "Detail sharpens to impossible distances; a mouse moves in a field far away.",
	"owl":           "The dark is bright enough to read by, and every rustle has a direction.",
	"snake":         "Warm bodies glow against the cold ground. You taste the air to know what is near.",
	"octopus":       "You taste with your skin. Each surface you touch tells you what it is made of.",
	"dolphin":       "Sound passes through things: you can hear the hollows inside the walls.",
	"mantis shrimp": "Colours you never knew existed split the world into a dozen more.",
	"spider":        "Every vibration in the floor is a message. You know where everyone is standing.",
	"machine":       "The place resolves into signals: heat, current, and the chatter of radio.",
	"alien":         "Nothing is where your instincts expect it; meaning is somewhere else entirely.",
	"child":         "Everything is taller, louder and full of possibility.",
}

const observerFallback = "You perceive %s through %s's senses: familiar shapes, unfamiliar meanings."

// eraOf describes the period a time coordinate falls in.
func eraOf(t time.Time) string {
	switch y := t.UTC().Year(); {
	case y < 1000:
		return "Before almost everything you know: no roads, only tracks, and woodsmoke on the wind."
	case y < 1800:
		return "Horses, candlelight and mud. People stare at your clothes."
	case y < 1900:
		return "Gas lamps, coal smoke and the clatter of carts."
	case y < 1970:
		return "Trams, wirelesses and hats. Everything is a little smaller."
	case y < 2030:
		return "Much as you know it, give or take a fashion."
	case y < 2200:
		return "Quieter streets, strange vehicles, and plants growing on every roof."
	default:
		return "So far ahead that the place is barely recognisable, though the hills are the same."
	}
}

func init() {
	QuantumAxis.lens = func(c CoordinateVO) string {
		return stacked(quantumDetails, QuantumAxis.Level(c), 3, placeOf(c), c.Quantum)
	}
	HubbleAxis.lens = func(c CoordinateVO) string {
		return fmt.Sprintf(pick(hubbleHistories, 1, placeOf(c), c.HubbleVolume)[0], placeOf(c))
	}
	UniverseAxis.lens = func(c CoordinateVO) string {
		return stacked(universePhysics, UniverseAxis.Level(c), 3, placeOf(c), c.Universe)
	}
	MathematicsAxis.lens = func(c CoordinateVO) string {
		return stacked(mathBreaks, MathematicsAxis.Level(c), 3, placeOf(c), c.Mathematics)
	}
	SimulationAxis.lens = func(c CoordinateVO) string {
		return stacked(simulationGlitches, c.Simulation, 4, placeOf(c), SimulationAxis.Value(c))
	}
	ConsensusAxis.lens = func(c CoordinateVO) string {
		text := stacked(consensusDrifts, c.Consensus, 3, placeOf(c), ConsensusAxis.Value(c))
		return strings.ReplaceAll(text, "%s", placeOf(c))
	}
	ObserverAxis.lens = func(c CoordinateVO) string {
		if s, ok := observerSenses[strings.ToLower(c.Observer)]; ok {
			return s
		}
		return fmt.Sprintf(observerFallback, placeOf(c), c.Observer)
	}
	TimeAxis.lens = func(c CoordinateVO) string {
		return fmt.Sprintf("It is %d. %s", c.Time.UTC().Year(), eraOf(c.Time))
	}
	ObserverAxis.peekPrompt = "Choose another way of perceiving this place."
	TimeAxis.peekPrompt = "Choose a moment to visit."
}
