package facade

import (
	"time"

	"github.com/petherin/onto/internal/domain/universe"
)

// sceneMaxLevel bounds the levels SceneAt takes; a reality reads no stranger
// far below it.
const sceneMaxLevel = 999

// SceneVO is how a reality reads, without any game being played in it: its
// scene notes, and each change they describe by its visual name.
type SceneVO struct {
	Address string // the short onto address of the reality
	Notes   []universe.RealityNoteVO
	Changes map[string]string
}

// SceneAt describes the reality reached from base (a place in base reality) by
// the given levels (by travel mode), observer and time, on the
// given journey (see universe.SceneNotesOn). It reads and changes no session, so a view
// with a game of its own can use it.
func SceneAt(base universe.CoordinateVO, levels map[universe.TravelModeVO]int, observer string, at time.Time, journey string) SceneVO {
	c := base
	for mode, level := range levels {
		if a, ok := universe.AxisFor(mode); ok && a.IsLevel() {
			c = a.WithLevel(c, min(max(level, 0), sceneMaxLevel))
		}
	}
	if o := universe.CanonicalObserver(observer); o != "" {
		c.Observer = o
	}
	if !at.IsZero() {
		c.Time = at
	}

	scene := SceneVO{Address: c.ShortOntoAddress(), Notes: universe.SceneNotesOn(c, journey), Changes: map[string]string{}}
	texts := map[string]string{}
	for _, o := range universe.Oddities() {
		texts[o.Visual] = o.Text
	}
	for _, n := range scene.Notes {
		for _, v := range n.Visuals {
			if text, ok := texts[v]; ok {
				scene.Changes[v] = text
			}
		}
	}
	return scene
}
