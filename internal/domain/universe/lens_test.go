package universe

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestSceneNotes_BaseRealityHasNone: nothing is different at home.
func TestSceneNotes_BaseRealityHasNone(t *testing.T) {
	assert.Empty(t, SceneNotes(DefaultCoordinateVO()))
}

// TestSceneNotes_OnePerAxisLeftBase lists a note for each axis away from base,
// in name-shell order, labelled with the reality it comes from.
func TestSceneNotes_OnePerAxisLeftBase(t *testing.T) {
	c := DefaultCoordinateVO()
	c.Quantum = "Q1"
	c.Consensus = 2
	c.Observer = "Bat"
	c.Time = time.Date(1850, 6, 1, 0, 0, 0, 0, time.UTC)

	notes := SceneNotes(c)

	require.Len(t, notes, 4)
	assert.Equal(t, []TravelModeVO{QuantumShift, ConsensusShift, ObserverShift, TimeShift},
		[]TravelModeVO{notes[0].Mode, notes[1].Mode, notes[2].Mode, notes[3].Mode})
	assert.Equal(t, "quantum Q1", notes[0].Label)
	assert.Equal(t, "consensus 2", notes[1].Label)
	assert.Equal(t, "observer Bat", notes[2].Label)
	assert.Equal(t, "time 1850", notes[3].Label)
	for _, n := range notes {
		assert.NotEmpty(t, n.Text)
		assert.NotContains(t, n.Text, "%s", "templates are filled in")
	}
}

// TestSceneNotes_Deterministic: the same reality of the same place always
// reads the same, so coming back finds it as you left it.
func TestSceneNotes_Deterministic(t *testing.T) {
	c := DefaultCoordinateVO()
	c.Quantum = "Q3"
	c.Universe = "U1"
	c.Mathematics = "M2"
	assert.Equal(t, SceneNotes(c), SceneNotes(c))
}

// TestSceneNotes_SameRealitySameChanges: a reality's changes hold in every
// place in it (walking on through the same reality finds the same physics,
// history and glitches), while different realities differ.
func TestSceneNotes_SameRealitySameChanges(t *testing.T) {
	visuals := func(place string, set func(*CoordinateVO)) [][]string {
		c := DefaultCoordinateVO()
		c.Location = place
		set(&c)
		var out [][]string
		for _, n := range SceneNotes(c) {
			out = append(out, n.Visuals)
		}
		return out
	}
	realities := map[string]func(*CoordinateVO){
		"U1":    func(c *CoordinateVO) { c.Universe = "U1" },
		"Q3 H2": func(c *CoordinateVO) { c.Quantum = "Q3"; c.HubbleVolume = "H2" },
		"M2 s2": func(c *CoordinateVO) { c.Mathematics = "M2"; c.Simulation = 2 },
		"c3":    func(c *CoordinateVO) { c.Consensus = 3 },
	}
	for name, set := range realities {
		home := visuals("Home", set)
		for _, place := range []string{"Station", "Park", "The Crooked Bailey", "The Sunken Undercroft"} {
			assert.Equal(t, home, visuals(place, set), "%s at %s changes as at Home", name, place)
		}
	}
	// Different realities don't all read the same.
	seen := map[string]bool{}
	for _, h := range []string{"H1", "H2", "H3", "H4", "H5", "H6"} {
		seen[fmt.Sprint(visuals("Home", func(c *CoordinateVO) { c.HubbleVolume = h }))] = true
	}
	assert.Greater(t, len(seen), 2, "different Hubble volumes have different histories")
}

// TestSceneNotes_DeeperLevelsStackMoreChanges: Q1 has one quantum difference,
// Q3 three.
func TestSceneNotes_DeeperLevelsStackMoreChanges(t *testing.T) {
	sentences := func(level string) int {
		c := DefaultCoordinateVO()
		c.Quantum = level
		return strings.Count(SceneNotes(c)[0].Text, ".")
	}
	assert.Equal(t, 1, sentences("Q1"))
	assert.Equal(t, 3, sentences("Q3"))
	assert.Equal(t, 3, sentences("Q9"), "capped so a note stays readable")
}

// TestSceneNotes_Observer describes a known perspective in its own terms and
// any other through a general line naming it.
func TestSceneNotes_Observer(t *testing.T) {
	c := DefaultCoordinateVO()
	c.Observer = "Bat"
	assert.Contains(t, SceneNotes(c)[0].Text, "echo")

	c.Observer = "Ghost"
	assert.Contains(t, SceneNotes(c)[0].Text, "Ghost")
}

// TestSceneNotes_TimeNamesTheEra names the year and the period it falls in.
func TestSceneNotes_TimeNamesTheEra(t *testing.T) {
	c := DefaultCoordinateVO()
	c.Time = time.Date(1600, 1, 1, 0, 0, 0, 0, time.UTC)
	assert.Contains(t, SceneNotes(c)[0].Text, "It is 1600. Horses, candlelight")
	c.Time = time.Date(2150, 1, 1, 0, 0, 0, 0, time.UTC)
	assert.Contains(t, SceneNotes(c)[0].Text, "It is 2150.")
}

// TestPeek_TellsTheTruth: a level axis's peek is the first change you find on
// arrival, so a glimpse never promises something the reality doesn't have.
func TestPeek_TellsTheTruth(t *testing.T) {
	from := DefaultCoordinateVO()
	from.Location = "Station"
	for _, a := range Axes() {
		if !a.IsLevel() {
			continue
		}
		peek := a.Peek(from)
		arrived := SceneNotes(a.WithLevel(from, 1))
		require.Len(t, arrived, 1, string(a.Mode))
		assert.True(t, strings.HasPrefix(arrived[0].Text, peek), "%s: peek %q, arrival %q", a.Mode, peek, arrived[0].Text)
	}
}

// TestPeek_TokenAxesInvite: observe and time take a chosen value, so their
// peek invites a choice instead of describing one.
func TestPeek_TokenAxesInvite(t *testing.T) {
	assert.Contains(t, ObserverAxis.Peek(DefaultCoordinateVO()), "perceiving")
	assert.Contains(t, TimeAxis.Peek(DefaultCoordinateVO()), "moment")
}

// TestSceneNotes_OneVisualPerChange: each note names a visual for every change
// it describes, so a picture of the scene can show what the words say.
func TestSceneNotes_OneVisualPerChange(t *testing.T) {
	c := DefaultCoordinateVO()
	c.Location = "Station"
	c.Quantum = "Q3"
	c.HubbleVolume = "H2"
	c.Simulation = 2
	c.Observer = "Bat"
	c.Time = time.Date(1850, 6, 1, 0, 0, 0, 0, time.UTC)

	known := map[string]bool{}
	for _, v := range Visuals() {
		known[v] = true
	}
	notes := SceneNotes(c)
	require.Len(t, notes, 5)
	assert.Len(t, notes[0].Visuals, 3, "Q3 stacks three quantum changes")
	assert.Len(t, notes[2].Visuals, 2, "sim:2 stacks two glitches")
	assert.Equal(t, []string{"echo"}, notes[3].Visuals)
	assert.Equal(t, []string{"era-gaslight"}, notes[4].Visuals)
	for _, n := range notes {
		for _, v := range n.Visuals {
			assert.True(t, known[v], "%s: %q is listed in Visuals()", n.Mode, v)
		}
	}

	c.Observer = "Ghost"
	assert.Equal(t, []string{"other-senses"}, SceneNotes(c)[3].Visuals)
}

// TestVisuals_EachNamedOnce: every change has its own visual, so no two
// sentences share a picture.
func TestVisuals_EachNamedOnce(t *testing.T) {
	seen := map[string]bool{}
	for _, v := range Visuals() {
		assert.NotEmpty(t, v)
		assert.False(t, seen[v], "%q is used twice", v)
		seen[v] = true
	}
}

// TestEraOf_Boundaries: each era starts at its year.
func TestEraOf_Boundaries(t *testing.T) {
	year := func(y int) string { return eraOf(time.Date(y, 1, 1, 0, 0, 0, 0, time.UTC)).visual }
	assert.Equal(t, "era-prehistory", year(999))
	assert.Equal(t, "era-candlelight", year(1000))
	assert.Equal(t, "era-present", year(2026))
	assert.Equal(t, "era-green-future", year(2030))
	assert.Equal(t, "era-far-future", year(3000))
}
