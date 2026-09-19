package commands_test

import (
	"testing"
	"time"

	"github.com/petherin/onto/internal/application/commands"
	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
	"github.com/petherin/onto/internal/mocks"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTimeCommand_MovesToTemporalLocationWithoutStacking(t *testing.T) {
	u := mocks.NewTestUniverse()
	home, _ := u.GetLocation("home")
	session := exploration.NewEntity("home", home.Coordinate)
	target := time.Date(2042, 1, 2, 3, 4, 5, 0, time.UTC)

	result, err := (&commands.TimeCommand{Universe: u, Session: session, Target: target.Format(time.RFC3339)}).Execute()

	require.NoError(t, err)
	assert.Equal(t, target, result.Time)
	assert.Equal(t, "home-at-20420102t030405z", session.Location())
	assert.Equal(t, universe.TimeShiftCost, session.CumulativeCost())
	assert.Empty(t, session.ContextTransitions(), "time moves must not push a branch stack entry")
}

func TestTimeCommand_SuccessiveMovesDoNotStack(t *testing.T) {
	u := mocks.NewTestUniverse()
	home, _ := u.GetLocation("home")
	session := exploration.NewEntity("home", home.Coordinate)
	first := time.Date(2042, 1, 2, 3, 4, 5, 0, time.UTC)
	second := time.Date(2043, 5, 6, 7, 8, 9, 0, time.UTC)

	_, err := (&commands.TimeCommand{Universe: u, Session: session, Target: first.Format(time.RFC3339)}).Execute()
	require.NoError(t, err)
	_, err = (&commands.TimeCommand{Universe: u, Session: session, Target: second.Format(time.RFC3339)}).Execute()
	require.NoError(t, err)

	assert.Equal(t, "home-at-20430506t070809z", session.Location())
	assert.Empty(t, session.ContextTransitions(), "time moves must not stack")
	assert.Equal(t, 2*universe.TimeShiftCost, session.CumulativeCost())

	// Returning is just another move to the earlier temporal location.
	_, err = (&commands.TimeCommand{Universe: u, Session: session, Target: first.Format(time.RFC3339)}).Execute()
	require.NoError(t, err)
	assert.Equal(t, "home-at-20420102t030405z", session.Location())
	assert.Empty(t, session.ContextTransitions())
}

func TestTimeCommand_RejectsInvalidTimestamp(t *testing.T) {
	u := mocks.NewTestUniverse()
	home, _ := u.GetLocation("home")
	session := exploration.NewEntity("home", home.Coordinate)

	_, err := (&commands.TimeCommand{Universe: u, Session: session, Target: "tomorrow"}).Execute()

	require.ErrorIs(t, err, commands.ErrInvalidTimeTarget)
}

func TestTimeCommand_SameTimeReturnsError(t *testing.T) {
	u := mocks.NewTestUniverse()
	home, _ := u.GetLocation("home")
	session := exploration.NewEntity("home", home.Coordinate)

	_, err := (&commands.TimeCommand{Universe: u, Session: session, Target: home.Coordinate.Time.Format(time.RFC3339)}).Execute()

	require.ErrorIs(t, err, commands.ErrTimeUnchanged)
}
