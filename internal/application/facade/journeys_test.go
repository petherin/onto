package facade

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func journeyKinds(a *App) map[JourneyKind]bool {
	opts, _ := a.JourneyOptions(a.univ.EdgesFrom(a.session.Location()))
	kinds := map[JourneyKind]bool{}
	for _, o := range opts {
		kinds[o.Kind] = true
	}
	return kinds
}

// The journey list must offer every return the commands would actually carry
// out — not only the reverse of the most recent transition. `shift back`
// still works after a later `hubble`, and `align` after a later `observe`.
func TestJourneyOptions_ListEveryWorkingReturn(t *testing.T) {
	a := newGameApp(t)
	a.Execute("shift")
	a.Execute("hubble")
	kinds := journeyKinds(a)
	assert.True(t, kinds[JourneyShiftBack], "shift back is offered after a later hubble")
	assert.True(t, kinds[JourneyHubbleBack])

	a.Execute("drift")
	a.Execute("observe Bat")
	kinds = journeyKinds(a)
	assert.True(t, kinds[JourneyAlign], "align is offered after a later observe")
	assert.True(t, kinds[JourneyObserveBack])
	assert.True(t, kinds[JourneyShiftBack])

	// And the listed return really works.
	out := a.Execute("shift back")
	assert.Contains(t, out, "Quantum branch exited")
	assert.Equal(t, 0, a.session.QuantumLevel())
}

func TestJourneyOptions_NoReturnsAtBase(t *testing.T) {
	kinds := journeyKinds(newGameApp(t))
	for _, k := range []JourneyKind{JourneyShiftBack, JourneyHubbleBack, JourneyUniverseBack, JourneyMathematicalBack, JourneySimulateBack, JourneyAlign, JourneyObserveBack} {
		assert.False(t, kinds[k], "no return offered at base reality (kind %d)", k)
	}
}

// observe back must work (and be listed) after another axis is stepped back
// under it, the same as the numeric back commands.
func TestObserveBack_AfterAlignUnderneath(t *testing.T) {
	a := newGameApp(t)
	a.Execute("drift")
	a.Execute("observe Bat")
	a.Execute("align")
	assert.True(t, journeyKinds(a)[JourneyObserveBack], "observe back is still offered")
	out := a.Execute("observe back")
	assert.NotContains(t, out, "Cannot")
	assert.Equal(t, "Human", a.session.Coordinate().Observer)
	assert.Equal(t, 0, a.session.ConsensusLevel())
	loc, _ := a.univ.GetLocation(a.session.Location())
	assert.Equal(t, "Home", loc.Name, "named for its own reality")
}
