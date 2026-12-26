package universe

import (
	"fmt"
	"hash/fnv"
	"sort"
	"strings"
	"time"
)

// RealityNoteVO is one line of what a place is like inside a reality: how the
// axis Mode has changed it. Label names the reality ("quantum Q2"). Visuals
// names, for each change Text describes and in the same order, the visual a
// picture of the place should show for it ("two-moons", "sky-grid"), so a
// picture can agree with the words. Visuals lists every name in use.
type RealityNoteVO struct {
	Mode    TravelModeVO
	Label   string
	Text    string
	Visuals []string
}

// lensLine is one change a reality can make to a place: the sentence that
// describes it and the visual a picture shows for it.
type lensLine struct {
	text, visual string
}

// SceneNotes describes how the place at coord reads from inside its reality:
// one note per axis that has left base reality, in the order name shells are
// listed. Each note is chosen deterministically from the place and the axis
// value, so coming back to the same reality finds it the same way, while each
// branch of the same place differs. Deeper levels stack more changes, so a
// reality reads stranger the further out it is. Base reality has no notes.
func SceneNotes(coord CoordinateVO) []RealityNoteVO {
	return SceneNotesOn(coord, "")
}

// SceneNotesOn is SceneNotes on one journey: the same reality picks different
// changes on a different journey, and the same ones all through one. It is for
// views that keep realities of their own. No journey is SceneNotes.
func SceneNotesOn(coord CoordinateVO, journey string) []RealityNoteVO {
	var notes []RealityNoteVO
	for _, a := range shellAxes {
		if a.Shell(coord) == "" || a.lens == nil {
			continue
		}
		text, visuals := a.lens(coord, journey)
		notes = append(notes, RealityNoteVO{Mode: a.Mode, Label: a.lensLabel(coord), Text: text, Visuals: visuals})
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
	text, _ := a.lens(next, "")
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
func pick(pool []lensLine, n int, keys ...string) []lensLine {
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
	out := make([]lensLine, 0, n)
	for i := 0; i < n; i++ {
		seed = seed*6364136223846793005 + 1442695040888963407
		j := i + int(seed>>33)%(len(idx)-i)
		idx[i], idx[j] = idx[j], idx[i]
		out = append(out, pool[idx[i]])
	}
	return out
}

// stacked joins up to maxN changes from pool for a level-n reality: one change
// at level 1, more as the level rises. It returns the text and the visual of
// each change.
func stacked(pool []lensLine, level, maxN int, keys ...string) (string, []string) {
	n := level
	if n < 1 {
		n = 1
	}
	if n > maxN {
		n = maxN
	}
	return join(pick(pool, n, keys...))
}

// join is the text and visuals of lines, in order.
func join(lines []lensLine) (string, []string) {
	texts := make([]string, len(lines))
	visuals := make([]string, len(lines))
	for i, l := range lines {
		texts[i], visuals[i] = l.text, l.visual
	}
	return strings.Join(texts, " "), visuals
}

// keys are what a choice of changes is made from: the axis value and, when
// there is one, the journey.
func keys(value, journey string) []string {
	if journey == "" {
		return []string{value}
	}
	return []string{value, journey}
}

// placeOf is the physical place a coordinate is at, for the text.
func placeOf(c CoordinateVO) string {
	if c.Location == "" {
		return "this place"
	}
	return c.Location
}

var quantumDetails = []lensLine{
	{"The front door is painted a colour you don't remember.", "door-colour"},
	{"A tree stands where there was none.", "extra-tree"},
	{"Every clock runs a minute fast.", "clock-fast"},
	{"Someone has moved each chair a little to the left.", "chairs-shifted"},
	{"A song you have never heard is playing somewhere close.", "music"},
	{"The street sign spells the name slightly differently.", "sign-misspelt"},
	{"A dog you don't know greets you by name.", "strange-dog"},
	{"There is one more window than there should be.", "extra-window"},
}

var hubbleHistories = []lensLine{
	{"Here %s was never built: there is only moorland and wind.", "never-built"},
	{"Here %s was flooded centuries ago and is reached by boat.", "flooded"},
	{"Here %s stands among the ruins of a war you have never heard of.", "war-ruins"},
	{"Here %s is older, its stone worn smooth by an extra thousand years.", "ancient-stone"},
	{"Here %s belongs to a people who write from right to left.", "foreign-script"},
	{"Here the sky over %s holds two moons.", "two-moons"},
	{"Here %s is a shrine, and strangers leave offerings at the door.", "shrine"},
	{"Here %s was abandoned in a hurry; meals still sit on the tables.", "abandoned"},
}

var universePhysics = []lensLine{
	{"Gravity is lighter: dropped things drift down like leaves.", "low-gravity"},
	{"Light comes in colours you have no names for.", "unnamed-colours"},
	{"Sound is slow; you hear your footsteps a second late.", "slow-sound"},
	{"Everything casts two shadows.", "two-shadows"},
	{"Water climbs uphill in thin silver threads.", "water-uphill"},
	{"Warm things grow warmer on their own.", "heat-shimmer"},
	{"Iron here is soft as wax.", "soft-iron"},
	{"The air tastes faintly of electricity.", "electric-air"},
}

var mathBreaks = []lensLine{
	{"The corners don't add up: the room has five right angles.", "five-angles"},
	{"The corridor ahead is longer than the building.", "long-corridor"},
	{"Counting the windows gives a different answer each time.", "window-count"},
	{"Parallel lines meet just past the doorway.", "parallel-meet"},
	{"Each object is made of smaller copies of itself.", "fractal"},
	{"The far wall is also right beside you.", "near-far"},
	{"Walking in a straight line brings you back where you started.", "loop"},
	{"There is a direction here you have no word for.", "extra-direction"},
}

var simulationGlitches = []lensLine{
	{"The same passer-by walks past again. And again.", "repeat-walker"},
	{"Faraway textures sharpen a moment after you look.", "texture-pop"},
	{"Look closely and the brickwork repeats.", "brick-repeat"},
	{"Under everything, a faint hum, like a cooling fan.", "fan-hum"},
	{"For an instant the sky shows a grid.", "sky-grid"},
	{"A sign reads PLACEHOLDER.", "placeholder"},
	{"Your reflection is a frame behind you.", "reflection-lag"},
	{"Doors you haven't looked at yet aren't there.", "missing-doors"},
}

var consensusDrifts = []lensLine{
	{"Two people argue about whether there is a fountain here. You can see it; they can't.", "fountain"},
	{"The map on the wall disagrees with the street.", "map-wrong"},
	{"People keep calling %s by another name.", "renamed"},
	{"Some things are only there while someone is looking.", "unobserved"},
	{"The way you came in no longer matches the way out.", "mismatched-exit"},
	{"Everyone agrees it has always been like this. It hasn't.", "always-been"},
	{"A plaque commemorates an event nobody else remembers.", "plaque"},
}

// observerSenses describes a place through some well-known perspectives; any
// other observer gets observerFallback.
var observerSenses = map[string]lensLine{
	"bat":           {"You see by echo: hard walls ring back, soft things swallow your calls, and the open air above is a vast quiet.", "echo"},
	"dog":           {"The place is a map of smells: who passed, when, and what they ate. Colours have faded to blues and yellows.", "smell"},
	"cat":           {"Every high ledge is an invitation. Small movements at the edge of sight demand attention.", "ledges"},
	"bee":           {"Flowers blaze with ultraviolet runways. You feel the sun's direction like a compass.", "ultraviolet"},
	"eagle":         {"Detail sharpens to impossible distances; a mouse moves in a field far away.", "far-sight"},
	"owl":           {"The dark is bright enough to read by, and every rustle has a direction.", "night-sight"},
	"snake":         {"Warm bodies glow against the cold ground. You taste the air to know what is near.", "thermal"},
	"octopus":       {"You taste with your skin. Each surface you touch tells you what it is made of.", "touch"},
	"dolphin":       {"Sound passes through things: you can hear the hollows inside the walls.", "sonar"},
	"mantis shrimp": {"Colours you never knew existed split the world into a dozen more.", "hyper-colour"},
	"spider":        {"Every vibration in the floor is a message. You know where everyone is standing.", "vibration"},
	"machine":       {"The place resolves into signals: heat, current, and the chatter of radio.", "signals"},
	"alien":         {"Nothing is where your instincts expect it; meaning is somewhere else entirely.", "alien"},
	"child":         {"Everything is taller, louder and full of possibility.", "child"},
}

const observerFallback = "You perceive %s through %s's senses: familiar shapes, unfamiliar meanings."

// observerFallbackVisual is the visual for an observer with no description.
const observerFallbackVisual = "other-senses"

// eras describes the period a time coordinate falls in: the first era whose
// before year is later than the coordinate's year.
var eras = []struct {
	before int
	line   lensLine
}{
	{1000, lensLine{"Before almost everything you know: no roads, only tracks, and woodsmoke on the wind.", "era-prehistory"}},
	{1800, lensLine{"Horses, candlelight and mud. People stare at your clothes.", "era-candlelight"}},
	{1900, lensLine{"Gas lamps, coal smoke and the clatter of carts.", "era-gaslight"}},
	{1970, lensLine{"Trams, wirelesses and hats. Everything is a little smaller.", "era-trams"}},
	{2030, lensLine{"Much as you know it, give or take a fashion.", "era-present"}},
	{2200, lensLine{"Quieter streets, strange vehicles, and plants growing on every roof.", "era-green-future"}},
	{1 << 30, lensLine{"So far ahead that the place is barely recognisable, though the hills are the same.", "era-far-future"}},
}

// eraOf describes the period a time coordinate falls in.
func eraOf(t time.Time) lensLine {
	y := t.UTC().Year()
	for _, e := range eras {
		if y < e.before {
			return e.line
		}
	}
	return eras[len(eras)-1].line
}

// Visuals lists every visual name a scene note can carry, so a picture of a
// scene can be checked to draw them all.
func Visuals() []string {
	var out []string
	for _, pool := range [][]lensLine{quantumDetails, hubbleHistories, universePhysics, mathBreaks, simulationGlitches, consensusDrifts} {
		for _, l := range pool {
			out = append(out, l.visual)
		}
	}
	for _, l := range observerSenses {
		out = append(out, l.visual)
	}
	out = append(out, observerFallbackVisual)
	for _, e := range eras {
		out = append(out, e.line.visual)
	}
	return out
}

// Each lens chooses its changes by the reality alone, never the place: what a
// reality is (its physics, its mathematics, its history, its glitches) holds
// in every place in it, so walking from one place to the next in the same
// reality finds the same changes. Only the wording names the place.
func init() {
	QuantumAxis.lens = func(c CoordinateVO, journey string) (string, []string) {
		return stacked(quantumDetails, QuantumAxis.Level(c), 3, keys(c.Quantum, journey)...)
	}
	HubbleAxis.lens = func(c CoordinateVO, journey string) (string, []string) {
		l := pick(hubbleHistories, 1, keys(c.HubbleVolume, journey)...)[0]
		return fmt.Sprintf(l.text, placeOf(c)), []string{l.visual}
	}
	UniverseAxis.lens = func(c CoordinateVO, journey string) (string, []string) {
		return stacked(universePhysics, UniverseAxis.Level(c), 3, keys(c.Universe, journey)...)
	}
	MathematicsAxis.lens = func(c CoordinateVO, journey string) (string, []string) {
		return stacked(mathBreaks, MathematicsAxis.Level(c), 3, keys(c.Mathematics, journey)...)
	}
	SimulationAxis.lens = func(c CoordinateVO, journey string) (string, []string) {
		return stacked(simulationGlitches, c.Simulation, 4, keys(SimulationAxis.Value(c), journey)...)
	}
	ConsensusAxis.lens = func(c CoordinateVO, journey string) (string, []string) {
		text, visuals := stacked(consensusDrifts, c.Consensus, 3, keys(ConsensusAxis.Value(c), journey)...)
		return strings.ReplaceAll(text, "%s", placeOf(c)), visuals
	}
	ObserverAxis.lens = func(c CoordinateVO, journey string) (string, []string) {
		if l, ok := observerSenses[strings.ToLower(c.Observer)]; ok {
			return l.text, []string{l.visual}
		}
		return fmt.Sprintf(observerFallback, placeOf(c), c.Observer), []string{observerFallbackVisual}
	}
	TimeAxis.lens = func(c CoordinateVO, journey string) (string, []string) {
		era := eraOf(c.Time)
		return fmt.Sprintf("It is %d. %s", c.Time.UTC().Year(), era.text), []string{era.visual}
	}
	ObserverAxis.peekPrompt = "Choose another way of perceiving this place."
	TimeAxis.peekPrompt = "Choose a moment to visit."
}

// OddityVO is one change a reality can show (a scene note's line): the move
// whose realities show it, its visual name, and its sentence (said of "this
// place").
type OddityVO struct {
	Mode   TravelModeVO
	Visual string
	Text   string
}

// Oddities lists every change a reality can show, worth noting, by the move
// whose realities show it (not the present day, which is no oddity, nor an
// undescribed observer's senses).
func Oddities() []OddityVO {
	var out []OddityVO
	add := func(mode TravelModeVO, pool []lensLine) {
		for _, l := range pool {
			out = append(out, OddityVO{Mode: mode, Visual: l.visual, Text: strings.ReplaceAll(l.text, "%s", "this place")})
		}
	}
	add(QuantumShift, quantumDetails)
	add(HubbleShift, hubbleHistories)
	add(UniverseShift, universePhysics)
	add(MathematicalShift, mathBreaks)
	add(SimulationEntry, simulationGlitches)
	add(ConsensusShift, consensusDrifts)
	names := make([]string, 0, len(observerSenses))
	for n := range observerSenses {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, n := range names {
		out = append(out, OddityVO{Mode: ObserverShift, Visual: observerSenses[n].visual, Text: observerSenses[n].text})
	}
	for _, e := range eras {
		if e.line.visual != "era-present" {
			out = append(out, OddityVO{Mode: TimeShift, Visual: e.line.visual, Text: e.line.text})
		}
	}
	return out
}
