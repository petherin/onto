package facade

import (
	"fmt"
	"strings"
	"time"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// Collapsing realities: an unstable reality (universe.IsUnstable) starts to
// come apart as you arrive (game.Collapse: its rifts close one by one, the
// far-reaching first and the ways back last). Whoever is still there at the
// end is thrown home, dropping what they carried. Ordinary travel goes on to
// the end, and home is always open.

// CollapseTime is how long a collapse takes at the lowest rank.
const CollapseTime = game.CollapseTime

// collapseLength is how long a collapse takes for the traveller: longer at
// each rank (game.CollapseBonus).
func (a *App) collapseLength() time.Duration {
	if a.rules.unlocks && a.rules.ranks && !a.play.gameOff {
		return CollapseTime + game.CollapseBonus(a.learnedCount())
	}
	return CollapseTime
}

// liveCollapse is the collapse under way where the traveller is, or nil.
func (a *App) liveCollapse() *game.Collapse {
	if a.play.collapsing != nil && realityOf(a.session.Coordinate()) != a.play.collapsing.Reality {
		a.play.collapsing = nil
	}
	return a.play.collapsing
}

// collapseHold refuses a rift that has closed ("" when it is open).
func (a *App) collapseHold(cmd, args string) string {
	c := a.liveCollapse()
	key := game.RiftKey(cmd, args)
	if c == nil || key == "" || !c.Closed(key, a.today()) {
		return ""
	}
	return fmt.Sprintf("That rift has closed: this reality is coming apart. %s", a.collapseLeft(c))
}

// collapseLeft says how long is left, and which rifts are still open.
func (a *App) collapseLeft(c *game.Collapse) string {
	now := a.today()
	left := c.End().Sub(now).Round(time.Second)
	open := c.Open(now)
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
	if c := a.play.collapsing; c != nil && c.Reality != now {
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
	a.play.collapsing = &game.Collapse{Reality: now, Start: a.today(), Length: a.collapseLength()}
	return fmt.Sprintf("\n\nThe ground shudders: this reality is coming apart! Its rifts will close one by one, the furthest-reaching first, and in %s it will be gone. Get out — or go home.", a.play.collapsing.Span())
}

// collapseDue throws the traveller home if the reality they are in has come
// apart; it reports what happened ("" if nothing).
func (a *App) collapseDue() string {
	c := a.liveCollapse()
	if c == nil || !c.Over(a.today()) {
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
	out := &CollapseSnapshot{Now: a.today().UnixMilli(), StartAt: c.Start.UnixMilli(), EndsAt: c.End().UnixMilli(), Closes: map[string]int64{}}
	for _, k := range game.CollapseOrder {
		out.Closes[k] = c.ClosesAt(k).UnixMilli()
	}
	return out
}
