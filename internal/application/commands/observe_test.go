package commands_test

import (
	"testing"

	"github.com/petherin/onto/internal/application/commands"
	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/petherin/onto/internal/mocks"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestObserveCommand_ChangesObserverPerspective(t *testing.T) {
	u := mocks.NewTestUniverse()
	loc, _ := u.GetLocation("home")
	sess := exploration.NewEntity("home", loc.Coordinate)

	result, err := (&commands.ObserveCommand{Universe: u, Session: sess, Observer: "Machine"}).Execute()

	require.NoError(t, err)
	assert.Equal(t, "machine", result.Observer, "one spelling, whatever the case typed")
	assert.Equal(t, "home-o-machine", result.Location.ID)
	assert.Equal(t, "machine", sess.Coordinate().Observer)
}

func TestObserveCommand_TheSameObserverHoweverItIsTyped(t *testing.T) {
	u := mocks.NewTestUniverse()
	loc, _ := u.GetLocation("home")
	upper := exploration.NewEntity("home", loc.Coordinate)
	lower := exploration.NewEntity("home", loc.Coordinate)
	_, err := (&commands.ObserveCommand{Universe: u, Session: upper, Observer: "  Bee "}).Execute()
	require.NoError(t, err)
	_, err = (&commands.ObserveCommand{Universe: u, Session: lower, Observer: "bee"}).Execute()
	require.NoError(t, err)
	assert.Equal(t, lower.Coordinate().OntoAddress(), upper.Coordinate().OntoAddress(), "Bee and bee are one reality")
	assert.Equal(t, lower.Location(), upper.Location())

	_, err = (&commands.ObserveCommand{Universe: u, Session: upper, Observer: "BEE"}).Execute()
	assert.ErrorIs(t, err, commands.ErrObserverUnchanged)
	_, err = (&commands.ObserveCommand{Universe: u, Session: upper, Observer: "human"}).Execute()
	require.NoError(t, err)
	assert.Equal(t, loc.Coordinate.OntoAddress(), upper.Coordinate().OntoAddress(), "a human again is home's own reality")
	assert.Equal(t, "home", upper.Location(), "and home itself, not a copy of it")
}

func TestObserveCommand_HumanAgainIsHomeForTheObjective(t *testing.T) {
	u := mocks.NewTestUniverse()
	loc, _ := u.GetLocation("home")
	sess := exploration.NewEntity("home", loc.Coordinate)
	dog := loc.Coordinate
	dog.Observer = "dog"
	sess.SetTargets([]universe.CoordinateVO{dog})
	_, err := (&commands.ObserveCommand{Universe: u, Session: sess, Observer: "dog"}).Execute()
	require.NoError(t, err)
	require.True(t, sess.ReachedTarget(), "the objective is seeing home as a dog")

	_, err = (&commands.ObserveCommand{Universe: u, Session: sess, Observer: "Human"}).Execute()

	require.NoError(t, err)
	assert.Equal(t, "home", sess.Location())
	assert.Equal(t, 1, sess.ObjectiveIndex(), "back home as a human banks the objective")
}

func TestObserveCommand_ReturnsToPreviousPerspective(t *testing.T) {
	u := mocks.NewTestUniverse()
	base, _ := u.GetLocation("home")
	machine := base.Coordinate
	machine.Observer = "Machine"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-o-machine", Coordinate: machine}))
	bat := machine
	bat.Observer = "Bat"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-o-bat", Coordinate: bat}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{
		From:        "home-o-machine",
		To:          "home",
		Mode:        universe.ObserverShift,
		Cost:        universe.ObserverShiftCost,
		Description: "Observer shift back to Human",
	}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{
		From:        "home-o-machine",
		To:          "home-o-bat",
		Mode:        universe.ObserverShift,
		Cost:        universe.ObserverShiftCost,
		Description: "Observer shift to Bat",
	}))
	sess := exploration.NewEntity("home-o-machine", machine)

	result, err := (&commands.ObserveCommand{Universe: u, Session: sess, Back: true}).Execute()

	require.NoError(t, err)
	assert.True(t, result.Reversed)
	assert.Equal(t, "Human", sess.Coordinate().Observer)
}

// TestObserveCommand_BackFollowsTheRecord: a place can carry several observer
// return edges, made by observes in different orders; observe back returns to
// the perspective the last observe was made from, whichever edge comes first.
func TestObserveCommand_BackFollowsTheRecord(t *testing.T) {
	u := mocks.NewTestUniverse()
	base, _ := u.GetLocation("home")
	bat := base.Coordinate
	bat.Observer = "bat"
	// An earlier observe made home-o-bat straight from Human, so its first
	// return edge leads there.
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-o-bat", Name: "Home", Coordinate: bat}))
	require.NoError(t, u.AddEdge(universe.EdgeVO{From: "home-o-bat", To: "home", Mode: universe.ObserverShift,
		Cost: universe.ObserverShiftCost, Description: "Observer shift back to Human"}))
	sess := exploration.NewEntity("home", base.Coordinate)

	for _, o := range []string{"Machine", "Bat"} {
		_, err := (&commands.ObserveCommand{Universe: u, Session: sess, Observer: o}).Execute()
		require.NoError(t, err)
	}
	result, err := (&commands.ObserveCommand{Universe: u, Session: sess, Back: true}).Execute()

	require.NoError(t, err)
	assert.Equal(t, "machine", result.Observer, "back to the perspective Bat was taken from")
	assert.Equal(t, "home-o-machine", sess.Location())
}

func TestObserveCommand_SamePerspectiveReturnsError(t *testing.T) {
	u := mocks.NewTestUniverse()
	loc, _ := u.GetLocation("home")
	sess := exploration.NewEntity("home", loc.Coordinate)

	_, err := (&commands.ObserveCommand{Universe: u, Session: sess, Observer: sess.Coordinate().Observer}).Execute()

	require.ErrorIs(t, err, commands.ErrObserverUnchanged)
}

func TestObserveCommand_BackNoReverseEdge_ReturnsError(t *testing.T) {
	u := mocks.NewTestUniverse()
	base, _ := u.GetLocation("home")
	machine := base.Coordinate
	machine.Observer = "Machine"
	require.NoError(t, u.AddLocation(universe.LocationEntity{ID: "home-o-machine", Coordinate: machine}))
	sess := exploration.NewEntity("home-o-machine", machine)

	_, err := (&commands.ObserveCommand{Universe: u, Session: sess, Back: true}).Execute()

	require.ErrorIs(t, err, commands.ErrNoObserverPathBack)
}
