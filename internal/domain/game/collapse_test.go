package game

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestCollapse_RiftsCloseFarthestFirstOverItsLength(t *testing.T) {
	start := time.Date(2026, 11, 11, 12, 0, 0, 0, time.UTC)
	for _, length := range []time.Duration{0, 2 * time.Minute} {
		c := Collapse{Reality: "r", Start: start, Length: length}
		span := CollapseTime
		if length > 0 {
			span = length
		}
		require.Equal(t, span, c.Span())
		require.Equal(t, start.Add(span), c.End())
		require.False(t, c.Over(start.Add(span-time.Second)))
		require.True(t, c.Over(start.Add(span)))
		prev := start
		for _, k := range CollapseOrder {
			at := c.ClosesAt(k)
			require.True(t, at.After(prev), "%s closes after the one before", k)
			require.True(t, at.Before(c.End()), "and before the end")
			prev = at
		}
		require.Len(t, c.Open(start), len(CollapseOrder), "all open at first")
		require.Equal(t, []string{"observe back"}, c.Open(c.ClosesAt("align")), "the last way back, last")
		require.Empty(t, c.Open(c.End()))
		require.Equal(t, c.End(), c.ClosesAt("travel"), "a walk is never closed off until the end")
	}
	require.Equal(t, "shift back", RiftKey("shift", "back"))
	require.Equal(t, "drift", RiftKey("drift", ""))
	require.Empty(t, RiftKey("travel", "park"))
}
