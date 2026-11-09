package universe

import (
	"strings"
	"testing"
)

func TestTelltales_TellARealityFromItsNeighbours(t *testing.T) {
	home := DefaultCoordinateVO()
	if len(Telltales(home, 4)) != 0 {
		t.Fatal("base reality has nothing to tell")
	}
	for level := 1; level <= 4; level++ {
		c := QuantumAxis.WithLevel(home, level)
		tells := Telltales(c, 4)
		if len(tells) != 1 || tells[0] == "" {
			t.Fatalf("Q%d: one telltale, got %q", level, tells)
		}
		notes := SceneNotes(c)[0].Text
		if !strings.Contains(notes, tells[0]) {
			t.Fatalf("Q%d: the telltale %q is one of its notes %q", level, tells[0], notes)
		}
		for other := 1; other <= 4; other++ {
			if other != level && strings.Contains(SceneNotes(QuantumAxis.WithLevel(home, other))[0].Text, tells[0]) && len(strings.Split(notes, ". ")) > 1 {
				t.Fatalf("Q%d's telltale %q is shown at Q%d too", level, tells[0], other)
			}
		}
	}
	both := home
	both.Simulation, both.Observer = 1, "bat"
	if tells := Telltales(both, 4); len(tells) != 2 || !strings.Contains(tells[1], "echo") {
		t.Fatalf("one telltale per axis, the observer's whole: %q", tells)
	}
}
