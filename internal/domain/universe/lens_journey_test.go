package universe_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/petherin/onto/internal/domain/universe"
)

func TestSceneNotesOn_JourneysDifferAndHoldSteady(t *testing.T) {
	coord := universe.DefaultCoordinateVO()
	coord.Consensus = 3

	seen := map[string]bool{}
	for _, journey := range []string{"1", "2", "3", "4", "5", "6"} {
		first := universe.SceneNotesOn(coord, journey)
		assert.Equal(t, first, universe.SceneNotesOn(coord, journey), "the same all through a journey")
		seen[strings.Join(first[0].Visuals, " ")] = true
	}
	assert.Greater(t, len(seen), 1)
	assert.Equal(t, universe.SceneNotes(coord), universe.SceneNotesOn(coord, ""))
}
