package universe

import (
	"fmt"
	"regexp"
	"strings"
	"time"
)

// ContextualTransitionSpec defines how one non-spatial transition creates a
// coordinate-matched branch of the physical graph.
type ContextualTransitionSpec struct {
	Mode               TravelModeVO
	Cost               float64
	ReverseCost        float64 // if zero, reverse edges use Cost
	ForwardDescription string
	ReverseDescription string
}

func (s ContextualTransitionSpec) reverseCost() float64 {
	if s.ReverseCost != 0 {
		return s.ReverseCost
	}
	return s.Cost
}

// BranchContextual creates the branch root and materializes every
// reachable physical location in the destination context. Existing branches
// are backfilled, so saved graphs from older versions gain contextual routes.
// Names describe the coordinate (see BranchName): moving along an axis
// replaces that axis's shell rather than adding another, so a repeated move
// leaves a single suffix (e.g. "Home (Q2)", never "Home (Q1) (Q2)"), matching
// the location IDs and the coordinate shown by `where`. Shells for all other
// axes are kept, so combined contexts still read e.g.
// "Home (Q1) (2042-01-02T03:04:05Z)".
func BranchContextual(
	u *Aggregate,
	fromID string,
	destCoord CoordinateVO,
	fromName, destID, destinationDescription string,
	spec ContextualTransitionSpec,
) error {
	if _, exists := u.GetLocation(destID); !exists {
		if err := u.AddLocation(LocationEntity{
			ID:          destID,
			Name:        BranchName(fromName, destCoord),
			Description: destinationDescription,
			Coordinate:  destCoord,
		}); err != nil {
			return err
		}
	}
	return materializePhysicalBranch(u, fromID, destID, destCoord, spec)
}

var reTrailingShell = regexp.MustCompile(` \(([^()]*)\)$`)

// shellAxis reports which axis a shell's text labels, or nil when the text is
// not a reality shell (so it is part of the place's own name).
func shellAxis(text string) *AxisSpec {
	for _, a := range shellAxes {
		if a.isShell(text) {
			return a
		}
	}
	return nil
}

// BranchName returns a location's display name with its reality shells made
// to match coord exactly: every trailing " (shell)" for a reality axis is
// checked against the coordinate, a shell whose axis is now at a different
// value (or back at base) is dropped, a duplicate shell for the same axis is
// dropped, and a shell is appended for any non-base axis that has none. Shells
// that are still true keep their order, so names read in the order the
// realities were entered. Parenthesised text that is not a reality shell is
// part of the place's own name and is left alone. This is what keeps a name
// from claiming a quantum branch, consensus level, universe or anything else
// the place is not in — including after stepping back down an axis.
func BranchName(name string, coord CoordinateVO) string {
	type shell struct {
		axis *AxisSpec
		text string
	}
	var found []shell
	base := name
	for {
		m := reTrailingShell.FindStringSubmatchIndex(base)
		if m == nil {
			break
		}
		text := base[m[2]:m[3]]
		axis := shellAxis(text)
		if axis == nil {
			break
		}
		found = append([]shell{{axis, text}}, found...)
		base = base[:m[0]]
	}
	want := make(map[*AxisSpec]string, len(shellAxes))
	for _, axis := range shellAxes {
		want[axis] = axis.Shell(coord)
	}
	var b strings.Builder
	b.WriteString(base)
	kept := make(map[*AxisSpec]bool, len(shellAxes))
	for _, sh := range found {
		if kept[sh.axis] || want[sh.axis] != sh.text {
			continue
		}
		kept[sh.axis] = true
		fmt.Fprintf(&b, " (%s)", sh.text)
	}
	for _, axis := range shellAxes {
		if !kept[axis] && want[axis] != "" {
			fmt.Fprintf(&b, " (%s)", want[axis])
		}
	}
	return b.String()
}

// materializePhysicalBranch copies the physical graph reachable from fromID
// into the destination reality context. Each copied location's ID is
// canonicalized onto the SAME axis that fromID→destID just changed (rather
// than string-concatenated), so neighbor IDs stay consistent and correctly
// ordered even if fromID or a neighbor already carries other reality-branch
// suffixes.
func materializePhysicalBranch(
	u *Aggregate,
	fromID, destID string,
	destCoord CoordinateVO,
	spec ContextualTransitionSpec,
) error {
	if destID == fromID {
		return nil
	}
	_, destAxes := parseLocationID(destID)

	ids := map[string]string{fromID: destID}
	queue := []string{fromID}
	for len(queue) > 0 {
		currentID := queue[0]
		queue = queue[1:]
		currentBranchID := ids[currentID]

		if err := addEdgeOnce(u, EdgeVO{
			From:        currentID,
			To:          currentBranchID,
			Mode:        spec.Mode,
			Cost:        spec.Cost,
			Description: spec.ForwardDescription,
		}); err != nil {
			return err
		}
		if err := addEdgeOnce(u, EdgeVO{
			From:        currentBranchID,
			To:          currentID,
			Mode:        spec.Mode,
			Cost:        spec.reverseCost(),
			Description: spec.ReverseDescription,
		}); err != nil {
			return err
		}

		var err error
		queue, err = mirrorPhysicalNeighbors(u, currentID, currentBranchID, queue, ids, spec, destAxes, destCoord)
		if err != nil {
			return err
		}
	}
	return nil
}

// mirrorPhysicalNeighbors mirrors every physical edge leaving currentID into the
// branched reality: each not-yet-seen neighbor is cloned into the destination
// context (new ID, labelled name, rewritten coordinate) and enqueued, then the
// edge is reproduced in both directions between the branched endpoints. It
// returns the queue with any newly discovered neighbors appended.
func mirrorPhysicalNeighbors(
	u *Aggregate,
	currentID, currentBranchID string,
	queue []string,
	ids map[string]string,
	spec ContextualTransitionSpec,
	destAxes axisSuffixes,
	destCoord CoordinateVO,
) ([]string, error) {
	for _, edge := range u.EdgesFrom(currentID) {
		if !edge.Mode.IsPhysical() {
			continue
		}

		targetID, exists := ids[edge.To]
		if !exists {
			targetID = neighborBranchID(edge.To, spec.Mode, destAxes)
			ids[edge.To] = targetID
			queue = append(queue, edge.To)

			if target, ok := u.GetLocation(edge.To); ok {
				if _, alreadyExists := u.GetLocation(targetID); !alreadyExists {
					target.ID = targetID
					target.Coordinate = withRealityContext(target.Coordinate, destCoord)
					target.Name = BranchName(target.Name, target.Coordinate)
					if err := u.AddLocation(target); err != nil {
						return queue, err
					}
				}
			}
		}

		if err := addEdgeOnce(u, EdgeVO{
			From:        currentBranchID,
			To:          targetID,
			Mode:        edge.Mode,
			Distance:    edge.Distance,
			Cost:        edge.Cost,
			Description: edge.Description,
		}); err != nil {
			return queue, err
		}
		if err := addEdgeOnce(u, EdgeVO{
			From:        targetID,
			To:          currentBranchID,
			Mode:        edge.Mode,
			Distance:    edge.Distance,
			Cost:        edge.Cost,
			Description: fmt.Sprintf("Return via %s", edge.Description),
		}); err != nil {
			return queue, err
		}
	}
	return queue, nil
}

// neighborBranchID computes a physically-reachable neighbor's ID in the
// destination reality context: it parses the neighbor's own base/axes and
// overwrites just the axis this branch operation changed (spec.Mode) with
// the destination's value for that axis, then reassembles canonically. This
// mirrors withRealityContext, which overwrites the same single axis on the
// neighbor's Coordinate.
func neighborBranchID(neighborID string, mode TravelModeVO, destAxes axisSuffixes) string {
	base, ax := parseLocationID(neighborID)
	if a, ok := AxisFor(mode); ok {
		a.copySuffix(&ax, destAxes)
	}
	return buildLocationID(base, ax)
}

func withRealityContext(coord, context CoordinateVO) CoordinateVO {
	coord.Meta = context.Meta
	coord.Mathematics = context.Mathematics
	coord.Universe = context.Universe
	coord.HubbleVolume = context.HubbleVolume
	coord.Quantum = context.Quantum
	coord.Simulation = context.Simulation
	coord.Consensus = context.Consensus
	coord.Observer = context.Observer
	coord.Time = context.Time
	return coord
}

func addEdgeOnce(u *Aggregate, edge EdgeVO) error {
	for _, existing := range u.EdgesFrom(edge.From) {
		if existing.To == edge.To && existing.Mode == edge.Mode {
			return nil
		}
	}
	return u.AddEdge(edge)
}

// The Branch* functions create the place destID one move along an axis from
// fromID (see Axis.Branch), given the new value for that axis.

// BranchQuantum branches into quantum branch nextQ ("Q2").
func BranchQuantum(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID, nextQ string) error {
	dest := fromCoord
	dest.Quantum = nextQ
	return QuantumAxis.Branch(u, fromID, fromCoord, fromName, destID, dest)
}

// BranchHubbleVolume branches into Hubble volume nextH ("H2"). See HubbleAxis
// for why another Hubble volume is a dedicated move rather than travel.
func BranchHubbleVolume(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID, nextH string) error {
	dest := fromCoord
	dest.HubbleVolume = nextH
	return HubbleAxis.Branch(u, fromID, fromCoord, fromName, destID, dest)
}

// BranchUniverse branches into bubble universe nextU ("U2").
func BranchUniverse(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID, nextU string) error {
	dest := fromCoord
	dest.Universe = nextU
	return UniverseAxis.Branch(u, fromID, fromCoord, fromName, destID, dest)
}

// BranchMathematics branches into mathematical structure nextM ("M2").
func BranchMathematics(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID, nextM string) error {
	dest := fromCoord
	dest.Mathematics = nextM
	return MathematicsAxis.Branch(u, fromID, fromCoord, fromName, destID, dest)
}

// BranchConsensus branches into consensus divergence nextLevel.
func BranchConsensus(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID string, nextLevel int) error {
	dest := fromCoord
	dest.Consensus = nextLevel
	return ConsensusAxis.Branch(u, fromID, fromCoord, fromName, destID, dest)
}

// BranchSimulation branches into simulation depth nextDepth.
func BranchSimulation(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID string, nextDepth int) error {
	dest := fromCoord
	dest.Simulation = nextDepth
	return SimulationAxis.Branch(u, fromID, fromCoord, fromName, destID, dest)
}

// BranchObserver branches into the perspective of observer.
func BranchObserver(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID, observer string) error {
	dest := fromCoord
	dest.Observer = observer
	return ObserverAxis.Branch(u, fromID, fromCoord, fromName, destID, dest)
}

// BranchTime materializes the temporal location at target. Time is a
// location, not a branch: moves re-anchor to the new timestamp and do not
// stack, so the destination ID overwrites (rather than appends) the time axis.
func BranchTime(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID string, target time.Time) error {
	dest := fromCoord
	dest.Time = target.UTC()
	return TimeAxis.Branch(u, fromID, fromCoord, fromName, destID, dest)
}
