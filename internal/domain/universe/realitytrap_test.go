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

func TestIsUnstable_SomeRealitiesComeApart(t *testing.T) {
	home := DefaultCoordinateVO()
	if IsUnstable(home) {
		t.Fatal("base reality holds")
	}
	n, unstable := 0, 0
	for q := 1; q <= 40; q++ {
		for s := 0; s <= 3; s++ {
			c := QuantumAxis.WithLevel(home, q)
			c.Simulation = s
			n++
			if IsUnstable(c) {
				unstable++
				if RealityTrapOf(c) != NoRealityTrap {
					t.Fatal("never a snared one too")
				}
				other := c
				other.Location = "Park"
				if !IsUnstable(other) {
					t.Fatal("the whole reality")
				}
			}
		}
	}
	if unstable < n/30 || unstable > n/4 {
		t.Fatalf("about one in ten: %d of %d", unstable, n)
	}
}

func TestOtherSelfOf_FarRealitiesHoldAnotherYou(t *testing.T) {
	home := DefaultCoordinateVO()
	if OtherSelfOf(QuantumAxis.WithLevel(home, 1)) != NoOtherSelf {
		t.Fatal("not one level out")
	}
	seen := map[OtherSelf]int{}
	n := 0
	for q := 1; q <= 30; q++ {
		for s := 1; s <= 3; s++ {
			c := QuantumAxis.WithLevel(home, q)
			c.Simulation = s
			n++
			o := OtherSelfOf(c)
			seen[o]++
			if o != NoOtherSelf && (RealityTrapOf(c) != NoRealityTrap || IsUnstable(c)) {
				t.Fatal("never where a snare or a collapse is")
			}
		}
	}
	met := n - seen[NoOtherSelf]
	if met < n/12 || met > n/3 {
		t.Fatalf("about one in five: %d of %d", met, n)
	}
	for _, k := range []OtherSelf{SelfHint, SelfGift, SelfAnchor, SelfWarning} {
		if seen[k] == 0 {
			t.Fatalf("every kind turns up: none of %s", k)
		}
	}
}
