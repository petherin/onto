package universe

import (
	"fmt"
	"strings"
)

// The dearest realities are the hardest to be in. A simulation two or more
// layers deep glitches under you, so every move made in it costs more, the
// deeper the more; another universe has other physics, under which reality
// tires of you twice as fast; and another mathematics barely holds a walker
// at all: no energy comes back, every move costs more, and reality debt
// builds three times as fast. These are what the higher ranks open on to.

// Strain tuning.
const (
	GlitchPerLayer     = 4.0  // extra cost a move, for each simulation layer past the first
	PhysicsDebtFactor  = 2.0  // reality debt in another universe
	MathsDebtFactor    = 3.0  // reality debt in another mathematics
	MathsSurcharge     = 25.0 // extra cost a move in another mathematics
	glitchFromSimLayer = 2
)

// StrainVO is how hard a reality is to be in: Surcharge more on every move
// made there, reality debt built DebtFactor times as fast, and NoRegen when
// no energy comes back. Text says so ("" for an ordinary reality).
type StrainVO struct {
	Surcharge  float64
	DebtFactor float64
	NoRegen    bool
	Text       string
}

// StrainOf is the strain of the reality coord lies in.
func StrainOf(coord CoordinateVO) StrainVO {
	s := StrainVO{DebtFactor: 1}
	var says []string
	if coord.Simulation >= glitchFromSimLayer {
		g := GlitchPerLayer * float64(coord.Simulation-1)
		s.Surcharge += g
		says = append(says, fmt.Sprintf("the simulation glitches under you: every move here costs %.0f more", g))
	}
	if MathematicsAxis.Level(coord) > 0 {
		s.Surcharge += MathsSurcharge
		s.DebtFactor, s.NoRegen = MathsDebtFactor, true
		says = append(says, fmt.Sprintf("this mathematics barely holds you: no energy comes back, every move costs %.0f more, and reality tires of you three times as fast", MathsSurcharge))
	} else if UniverseAxis.Level(coord) > 0 {
		s.DebtFactor = PhysicsDebtFactor
		says = append(says, "other physics hold here: reality tires of you twice as fast")
	}
	if len(says) > 0 {
		s.Text = strings.ToUpper(says[0][:1]) + says[0][1:]
		for _, x := range says[1:] {
			s.Text += "; " + x
		}
		s.Text += "."
	}
	return s
}
