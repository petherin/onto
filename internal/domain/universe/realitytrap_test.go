package universe

import "testing"

func TestRealityTrapOf_SomeRealitiesHoldSnares(t *testing.T) {
	home := DefaultCoordinateVO()
	if RealityTrapOf(home) != NoRealityTrap {
		t.Fatal("base reality holds none")
	}
	seen := map[RealityTrap]int{}
	n := 0
	for q := 1; q <= 40; q++ {
		for s := 0; s <= 3; s++ {
			c := QuantumAxis.WithLevel(home, q)
			c.Simulation = s
			trap := RealityTrapOf(c)
			seen[trap]++
			n++
			other := c
			other.Location = "Park"
			if RealityTrapOf(other) != trap {
				t.Fatal("the same everywhere in a reality")
			}
		}
	}
	held := n - seen[NoRealityTrap]
	if held < n/20 || held > n/3 {
		t.Fatalf("about one reality in seven: %d of %d", held, n)
	}
	for _, trap := range RealityTraps {
		if seen[trap] == 0 {
			t.Fatalf("every kind turns up: none of %s", trap)
		}
	}
}
