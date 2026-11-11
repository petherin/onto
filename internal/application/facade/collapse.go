package facade

import (
	"fmt"
	"strings"
	"time"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Collapsing realities: an unstable reality (universe.IsUnstable) starts to
// come apart as you arrive. Its rifts close one by one, the far-reaching
// first and the ways back last, over CollapseTime of real time; whoever is
// still there at the end is thrown home, dropping what they carried.
// Ordinary travel goes on to the end, and home is always open.

// Collapse timing.
const (
	CollapseTime  = 60 * time.Second // from arrival to the end
	CollapseFirst = 12 * time.Second // when the first rift closes
	CollapseLast  = 54 * time.Second // when the last does
)

// collapseOrder is the order a collapsing reality's rifts close in (by the
// command that takes each): the far-reaching first, the ways back last.
var collapseOrder = []string{
	"mathematical", "universe", "hubble", "time", "simulate", "shift", "drift", "observe",
	"mathematical back", "universe back", "hubble back", "simulate back", "shift back", "align", "observe back",
}

// collapse is a reality coming apart round the traveller.
type collapse struct {
	reality string        // the reality coming apart (realityOf)
	start   time.Time     // when it began
	length  time.Duration // how long it takes (0: CollapseTime)
}

// span is how long the collapse takes from arrival to the end.
func (c *collapse) span() time.Duration {
	if c.length > 0 {
		return c.length
	}
	return CollapseTime
}

// at scales a moment of the standard collapse (CollapseFirst, say) to this
// one's length.
func (c *collapse) at(d time.Duration) time.Duration {
	return time.Duration(float64(d) * float64(c.span()) / float64(CollapseTime))
}

// collapseLength is how long a collapse takes for the traveller: longer at
// each rank (game.CollapseBonus).
func (a *App) collapseLength() time.Duration {
	if a.rules.unlocks && a.rules.ranks && !a.play.gameOff {
		return CollapseTime + game.CollapseBonus(a.learnedCount())
	}
	return CollapseTime
}

// closesAt is when the rift a command takes closes.
func (c *collapse) closesAt(key string) time.Time {
	for i, k := range collapseOrder {
		if k == key {
			step := (c.at(CollapseLast) - c.at(CollapseFirst)) / time.Duration(len(collapseOrder)-1)
			return c.start.Add(c.at(CollapseFirst) + step*time.Duration(i))
		}
	}
	return c.start.Add(c.span())
}

// riftKey is the rift a command takes, as collapseOrder names it ("" for
// none: travel, home and the rest).
func riftKey(cmd, args string) string {
	if !isRealityMove(cmd) {
		return ""
	}
	if args == "back" {
		return cmd + " back"
	}
	return cmd
}

// liveCollapse is the collapse under way where the traveller is, or nil.
func (a *App) liveCollapse() *collapse {
	if a.play.collapsing != nil && realityOf(a.session.Coordinate()) != a.play.collapsing.reality {
		a.play.collapsing = nil
	}
	return a.play.collapsing
}

// collapseHold refuses a rift that has closed ("" when it is open).
func (a *App) collapseHold(cmd, args string) string {
	c := a.liveCollapse()
	key := riftKey(cmd, args)
	if c == nil || key == "" || a.today().Before(c.closesAt(key)) {
		return ""
	}
	return fmt.Sprintf("That rift has closed: this reality is coming apart. %s", a.collapseLeft(c))
}

// collapseLeft says how long is left, and which rifts are still open.
func (a *App) collapseLeft(c *collapse) string {
	now := a.today()
	left := c.start.Add(c.span()).Sub(now).Round(time.Second)
	var open []string
	for _, k := range collapseOrder {
		if now.Before(c.closesAt(k)) {
			open = append(open, k)
		}
	}
	if len(open) == 0 {
		return fmt.Sprintf("Every rift is closed: %s left. Go home!", left)
	}
	return fmt.Sprintf("%s left; still open: %s. (Or go home.)", left, strings.Join(open, ", "))
}

// collapseNews starts a collapse on arriving in an unstable reality, ends
// one on leaving it, and, past its end, throws the traveller home.
func (a *App) collapseNews(realityBefore string) string {
	s := a.session
	now := realityOf(s.Coordinate())
	if c := a.play.collapsing; c != nil && c.reality != now {
		a.play.collapsing = nil
		return "\n\nYou're out, and behind you the reality folds away." + a.award("escaped")
	}
	if a.play.collapsing != nil || now == realityBefore || !a.rules.snares || a.play.gameOff || a.play.snare != nil {
		return ""
	}
	unstable := universe.IsUnstable(s.Coordinate())
	if a.rules.unstableRule != nil {
		unstable = a.rules.unstableRule(s.Coordinate())
	}
	if !unstable || s.Coordinate().NestingDepth() == 0 {
		return ""
	}
	a.play.collapsing = &collapse{reality: now, start: a.today(), length: a.collapseLength()}
	return fmt.Sprintf("\n\nThe ground shudders: this reality is coming apart! Its rifts will close one by one, the furthest-reaching first, and in %s it will be gone. Get out — or go home.", a.play.collapsing.span())
}

// collapseDue throws the traveller home if the reality they are in has come
// apart; it reports what happened ("" if nothing).
func (a *App) collapseDue() string {
	c := a.liveCollapse()
	if c == nil || a.today().Before(c.start.Add(c.span())) {
		return ""
	}
	a.play.collapsing = nil
	dropped := a.session.Drop()
	msg := "The reality comes apart round you, and you are thrown home."
	if dropped != "" {
		msg += fmt.Sprintf(" %s slips from your grasp; it's back where you found it.", capitalise(dropped))
	}
	return msg + "\n\n" + a.GoHomeConfirm() + a.award("thrown")
}

// WithUnstableRule decides which realities are unstable instead of
// universe.IsUnstable (for tests).
func WithUnstableRule(rule func(universe.CoordinateVO) bool) Option {
	return func(a *App) { a.rules.snares, a.rules.unstableRule = true, rule }
}

// CollapseSnapshot is a collapse under way: when it began and when it ends,
// and when each rift closes (by the command that takes it), as Unix
// milliseconds, with the server's time now, so a view can count down in
// step (and know how far through it is, however long it takes).
type CollapseSnapshot struct {
	Now     int64
	StartAt int64
	EndsAt  int64
	Closes  map[string]int64
}

func (a *App) collapseSnapshot() *CollapseSnapshot {
	c := a.liveCollapse()
	if c == nil {
		return nil
	}
	out := &CollapseSnapshot{Now: a.today().UnixMilli(), StartAt: c.start.UnixMilli(), EndsAt: c.start.Add(c.span()).UnixMilli(), Closes: map[string]int64{}}
	for _, k := range collapseOrder {
		out.Closes[k] = c.closesAt(k).UnixMilli()
	}
	return out
}
