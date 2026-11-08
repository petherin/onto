package facade

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// TestLook_DescribesWhatIsDifferent adds the reality notes to look once you
// have left base reality, and leaves base reality's look as it was.
func TestLook_DescribesWhatIsDifferent(t *testing.T) {
	app := newGameApp(t)
	assert.NotContains(t, app.Look(), "What's different here")

	app.Execute("shift")

	look := app.Look()
	assert.Contains(t, look, "What's different here")
	assert.Contains(t, look, "quantum Q1: ")
}
