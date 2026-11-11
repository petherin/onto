package universe

import "testing"

func TestStrainOf_TheDearestRealitiesAreHardest(t *testing.T) {
	home := DefaultCoordinateVO()
	if s := StrainOf(home); s.Text != "" || s.Surcharge != 0 || s.DebtFactor != 1 || s.NoRegen {
		t.Fatalf("home is easy: %+v", s)
	}
	sim1 := SimulationAxis.WithLevel(home, 1)
	if StrainOf(sim1).Text != "" {
		t.Fatal("one layer down holds steady")
	}
	sim3 := SimulationAxis.WithLevel(home, 3)
	if s := StrainOf(sim3); s.Surcharge != 2*GlitchPerLayer || s.Text == "" {
		t.Fatalf("deeper glitches harder: %+v", s)
	}
	if s := StrainOf(UniverseAxis.WithLevel(home, 1)); s.DebtFactor != PhysicsDebtFactor || s.Surcharge != 0 {
		t.Fatalf("other physics: %+v", s)
	}
	m := StrainOf(MathematicsAxis.WithLevel(UniverseAxis.WithLevel(sim3, 1), 1))
	if !m.NoRegen || m.DebtFactor != MathsDebtFactor || m.Surcharge != MathsSurcharge+2*GlitchPerLayer {
		t.Fatalf("mathematics barely holds, and a glitching simulation on top: %+v", m)
	}
}

func TestCanonicalObserver_OneSpellingEach(t *testing.T) {
	for in, want := range map[string]string{"Bee": "bee", " BAT ": "bat", "bee": "bee", "human": "Human", "HUMAN": "Human", "A Tired Giraffe": "a tired giraffe"} {
		if got := CanonicalObserver(in); got != want {
			t.Errorf("CanonicalObserver(%q) = %q, want %q", in, got, want)
		}
	}
}
