package commands

import (
	"errors"
	"strings"
	"unicode"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

var (
	// ErrObserverUnchanged reports an observer shift to the current perspective.
	ErrObserverUnchanged = errors.New("already using that observer perspective")
	// ErrNoObserverPathBack reports that no reverse observer edge is available.
	ErrNoObserverPathBack = errors.New("no observer path back from here")
)

// ObserveResult is the value returned by a successful ObserveCommand execution.
type ObserveResult struct {
	Observer string
	Location universe.LocationEntity
	Edges    []universe.EdgeVO
	History  []string
	Reversed bool
}

// ObserveCommand changes the session's observer perspective, or returns to
// the preceding perspective when Back is true.
type ObserveCommand struct {
	Universe *universe.Aggregate
	Session  *exploration.Entity
	Observer string
	Back     bool
}

// Execute runs the command.
func (c *ObserveCommand) Execute() (*ObserveResult, error) {
	if c.Back {
		return c.observeBack()
	}
	// One spelling for each observer, whatever case it was typed in, so a
	// bee is the same reality however it is asked for.
	observer := universe.CanonicalObserver(c.Observer)
	if strings.EqualFold(observer, c.Session.Coordinate().Observer) {
		return nil, ErrObserverUnchanged
	}

	// Seeing as a human again is the place itself, not a copy of it with a
	// human observer marked on: home seen as a human is home.
	token := observerID(observer)
	if observer == universe.DefaultCoordinateVO().Observer {
		token = ""
	}
	destID := c.Session.NextObserverID(token)
	if err := universe.BranchObserver(c.Universe, c.Session.Location(), c.Session.Coordinate(), locationName(c.Universe, c.Session.Location()), destID, observer); err != nil {
		return nil, err
	}
	return c.completeObserve(destID, observer, false)
}

func (c *ObserveCommand) observeBack() (*ObserveResult, error) {
	// The way back is to the observer the most recent outstanding observe was
	// made from, at the place you are now. A place can have several observer
	// return edges (from observes made there in different orders), so the
	// session's record decides which perspective is the previous one, not
	// whichever edge comes first.
	if originID, ok := ObserverReturnOrigin(c.Session); ok {
		destID, err := universe.EnsureContextualReturn(c.Universe, c.Session.Location(), originID, universe.ObserverShift)
		if err == nil {
			if dest, ok := c.Universe.GetLocation(destID); ok {
				return c.completeObserve(dest.ID, dest.Coordinate.Observer, true)
			}
		}
	}
	// No record (a session saved before observer changes were recorded):
	// follow the return edge, if there is one.
	for _, edge := range c.Universe.EdgesFrom(c.Session.Location()) {
		if !edge.IsObserverReturn() {
			continue
		}
		if dest, ok := c.Universe.GetLocation(edge.To); ok {
			return c.completeObserve(dest.ID, dest.Coordinate.Observer, true)
		}
	}
	return nil, ErrNoObserverPathBack
}

// ObserverReturnOrigin returns the location the most recent still-outstanding
// observer change was made from, if any — the anchor `observe back` returns
// toward.
func ObserverReturnOrigin(s *exploration.Entity) (string, bool) {
	stack := s.ContextTransitions()
	for i := len(stack) - 1; i >= 0; i-- {
		if stack[i].Mode == universe.ObserverShift {
			return stack[i].OriginID, true
		}
	}
	return "", false
}

func (c *ObserveCommand) completeObserve(destID, observer string, reversed bool) (*ObserveResult, error) {
	loc, _ := c.Universe.GetLocation(destID)
	c.Session.TransitionTo(loc, universe.ObserverShiftCost, universe.ObserverShift, reversed)
	result := &ObserveResult{
		Observer: observer,
		Location: loc,
		Edges:    c.Universe.EdgesFrom(destID),
		History:  c.Session.History(),
		Reversed: reversed,
	}
	return result, nil
}

func observerID(observer string) string {
	var b strings.Builder
	lastHyphen := false
	for _, r := range strings.ToLower(observer) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			lastHyphen = false
		} else if !lastHyphen && b.Len() > 0 {
			b.WriteByte('-')
			lastHyphen = true
		}
	}
	return strings.Trim(b.String(), "-")
}
