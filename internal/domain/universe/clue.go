package universe

import "strings"

// Telltales are how a reality can be told apart, for a clue that describes a
// place rather than giving its address: for each axis the coordinate has left
// base reality on, one change its scene notes describe that no other level of
// that axis (from 1 to maxLevel) shows. Where every change is shared, two of
// them are given together. The observer's and the time's notes are
// given whole. They come in the order SceneNotes gives the notes.
func Telltales(coord CoordinateVO, maxLevel int) []string {
	var out []string
	for _, a := range shellAxes {
		if a.Shell(coord) == "" || a.lens == nil {
			continue
		}
		text, visuals := a.lens(coord, "")
		if !a.IsLevel() {
			out = append(out, text)
			continue
		}
		level := a.Level(coord)
		elsewhere := map[string]bool{}
		for l := 1; l <= maxLevel; l++ {
			if l == level {
				continue
			}
			_, vs := a.lens(a.WithLevel(coord, l), "")
			for _, v := range vs {
				elsewhere[v] = true
			}
		}
		told := ""
		for _, v := range visuals {
			if !elsewhere[v] {
				told = changeText(v, coord)
				break
			}
		}
		if told == "" && len(visuals) > 1 {
			// Each change is shown elsewhere too: two of them together tell it.
			told = changeText(visuals[0], coord) + " " + changeText(visuals[1], coord)
		}
		if told == "" {
			told = text
		}
		out = append(out, told)
	}
	return out
}

// changeText is the sentence for the change a reality's notes name by its
// visual, said of the place at coord.
func changeText(visual string, coord CoordinateVO) string {
	for _, pool := range [][]lensLine{quantumDetails, hubbleHistories, universePhysics, mathBreaks, simulationGlitches, consensusDrifts} {
		for _, l := range pool {
			if l.visual == visual {
				return strings.ReplaceAll(l.text, "%s", placeOf(coord))
			}
		}
	}
	return ""
}
