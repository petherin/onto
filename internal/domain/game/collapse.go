package game

import "time"

// A collapsing reality: an unstable one starts to come apart as you arrive.
// Its rifts close one by one, the far-reaching first and the ways back
// last, over the collapse's length (CollapseTime, longer at higher ranks:
// CollapseBonus); whoever is still there at the end is thrown home.

// Collapse timing, for the standard length; a longer collapse stretches it.
const (
	CollapseTime  = 60 * time.Second // from arrival to the end
	CollapseFirst = 12 * time.Second // when the first rift closes
	CollapseLast  = 54 * time.Second // when the last does
)

// CollapseOrder is the order a collapsing reality's rifts close in (by the
// command that takes each): the far-reaching first, the ways back last.
var CollapseOrder = []string{
	"mathematical", "universe", "hubble", "time", "simulate", "shift", "drift", "observe",
	"mathematical back", "universe back", "hubble back", "simulate back", "shift back", "align", "observe back",
}

// Collapse is a reality coming apart round the traveller: which reality,
// when it began, and how long it takes (0: CollapseTime).
type Collapse struct {
	Reality string
	Start   time.Time
	Length  time.Duration
}

// Span is how long the collapse takes from arrival to the end.
func (c Collapse) Span() time.Duration {
	if c.Length > 0 {
		return c.Length
	}
	return CollapseTime
}

// at scales a moment of the standard collapse to this one's length.
func (c Collapse) at(d time.Duration) time.Duration {
	return time.Duration(float64(d) * float64(c.Span()) / float64(CollapseTime))
}

// End is when the reality is gone.
func (c Collapse) End() time.Time { return c.Start.Add(c.Span()) }

// Over reports whether the reality is gone by now.
func (c Collapse) Over(now time.Time) bool { return !now.Before(c.End()) }

// ClosesAt is when the rift a command takes (as CollapseOrder names it)
// closes; the end, for one not in the order.
func (c Collapse) ClosesAt(key string) time.Time {
	for i, k := range CollapseOrder {
		if k == key {
			step := (c.at(CollapseLast) - c.at(CollapseFirst)) / time.Duration(len(CollapseOrder)-1)
			return c.Start.Add(c.at(CollapseFirst) + step*time.Duration(i))
		}
	}
	return c.End()
}

// Closed reports whether the rift key names has closed by now.
func (c Collapse) Closed(key string, now time.Time) bool { return !now.Before(c.ClosesAt(key)) }

// Open lists the rifts still open now, in the order they will close.
func (c Collapse) Open(now time.Time) []string {
	var out []string
	for _, k := range CollapseOrder {
		if !c.Closed(k, now) {
			out = append(out, k)
		}
	}
	return out
}

// RiftKey is the rift a command takes, as CollapseOrder names it ("" for
// none: travel, home and the rest).
func RiftKey(cmd, args string) string {
	if !IsRealityMove(cmd) {
		return ""
	}
	if args == "back" {
		return cmd + " back"
	}
	return cmd
}

// IsRealityMove reports whether cmd is a reality move (not ordinary
// travel).
func IsRealityMove(cmd string) bool {
	switch cmd {
	case "shift", "hubble", "universe", "mathematical", "simulate", "drift", "align", "observe", "time":
		return true
	}
	return false
}
