package commands

import (
	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/universe"
)

// levelMove is the result of moveAlongLevel: the place moved to, the
// coordinate the move reached, and whether it was a step back.
type levelMove struct {
	Location universe.LocationEntity
	Coord    universe.CoordinateVO
	Edges    []universe.EdgeVO
	History  []string
	Reversed bool
}

// moveAlongLevel moves the session one level along a level axis (quantum,
// Hubble volume, universe, mathematics, consensus, simulation). Forward, it
// branches one level deeper, creating the place if it does not exist yet. Back,
// it returns one level, backfilling the lower context if a place spawned inside
// the branch has no way back; errAtBase is returned when already at the axis's
// base, errNoPath when no lower context can be found or made. The six level
// commands are thin wrappers that pick their own field out of the result.
func moveAlongLevel(u *universe.Aggregate, s *exploration.Entity, a *universe.AxisSpec, back bool, errAtBase, errNoPath error) (*levelMove, error) {
	from := s.Coordinate()
	var dest universe.LocationEntity
	var coord universe.CoordinateVO
	cost := a.ForwardCost
	if !back {
		coord = a.WithLevel(from, a.Level(from)+1)
		destID := a.NextLevelID(s.Location(), from)
		if err := a.Branch(u, s.Location(), from, locationName(u, s.Location()), destID, coord); err != nil {
			return nil, err
		}
		dest, _ = u.GetLocation(destID)
	} else {
		if a.Level(from) == 0 {
			return nil, errAtBase
		}
		destID, err := universe.EnsureLowerContext(u, s.Location(), a.Mode)
		if err != nil {
			return nil, errNoPath
		}
		var ok bool
		if dest, ok = u.GetLocation(destID); !ok {
			return nil, errNoPath
		}
		coord = dest.Coordinate
		cost = a.ReverseCost
	}
	s.TransitionTo(dest, cost, a.Mode, back)
	return &levelMove{
		Location: dest,
		Coord:    coord,
		Edges:    u.EdgesFrom(dest.ID),
		History:  s.History(),
		Reversed: back,
	}, nil
}

// locationName is the display name of the place id, or the ID itself.
func locationName(u *universe.Aggregate, id string) string {
	if loc, ok := u.GetLocation(id); ok && loc.Name != "" {
		return loc.Name
	}
	return id
}
