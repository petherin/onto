package facade

import (
	"testing"
	"time"

	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/assert"
)

func TestSceneAt_BaseRealityHasNoNotes(t *testing.T) {
	assert.Empty(t, SceneAt(nil, "", time.Time{}).Notes)
}

// The street view asks three finds for each move it unlocks, so drifting must
// be able to turn up every consensus change.
func TestSceneAt_DriftingShowsEveryConsensusChange(t *testing.T) {
	seen := map[string]bool{}
	for level := 1; level <= 12; level++ {
		scene := SceneAt(map[universe.TravelModeVO]int{universe.ConsensusShift: level}, "", time.Time{})
		for visual, text := range scene.Changes {
			assert.NotEmpty(t, text)
			seen[visual] = true
		}
	}
	assert.Len(t, seen, 7)
}

func TestSceneAt_DescendingShowsEverySimulationGlitch(t *testing.T) {
	seen := map[string]bool{}
	for level := 1; level <= 12; level++ {
		for visual := range SceneAt(map[universe.TravelModeVO]int{universe.SimulationEntry: level}, "", time.Time{}).Changes {
			seen[visual] = true
		}
	}
	assert.Len(t, seen, 8)
}
