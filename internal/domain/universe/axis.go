package universe

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// AxisSpec describes one reality axis: how its value sits on a coordinate and
// in a location ID, what a move along it costs, the shell it adds to a place name,
// and the words used for its edges and new branches. Every per-axis rule lives
// in that axis's entry below, and the code that handles "every axis" (location
// IDs, names, lowering a context, costs, depth) loops over the entries rather
// than switching on the travel mode.
//
// There are two kinds of axis. The six level axes (mathematics, universe,
// quantum, Hubble volume, consensus, simulation) are numeric ladders: a move goes
// one level deeper, a return one level back, and the level is encoded in the
// location ID. The two token axes (time and observer) are not ladders: a move
// jumps to any value, and a return is defined by the edge that was taken, so the
// enclosing value has to come from the origin the move was made from.
type AxisSpec struct {
	// Mode is the travel mode of this axis's transition edges.
	Mode TravelModeVO
	// ForwardCost is the cost of one move along the axis, and ReverseCost the
	// cost of one step back. They differ only for simulation, which is cheap
	// to enter and dear to leave.
	ForwardCost, ReverseCost float64
	// Name labels the axis in return-home plans ("quantum Q2 → Q1"). The
	// observer axis has none: its values (Bat, Human) read on their own.
	Name string

	// idTag is the marker for the axis in a location ID: "-<tag><level>" for a
	// level axis (e.g. "-q2"), "-<tag>-<token>" for a token axis (e.g. "-o-bat").
	idTag string
	// idLevel / idToken point at the axis's field in a parsed location ID.
	idLevel func(*axisSuffixes) *int
	idToken func(*axisSuffixes) *string

	// Level axes: the coordinate field holding the level. A string field holds
	// base at level 0 and prefix+N above it ("Q0", "Q1"; "Local", "H1"); an int
	// field holds the level itself.
	strField     func(*CoordinateVO) *string
	intField     func(*CoordinateVO) *int
	prefix, base string
	// shellFormat renders a level as the axis's name shell ("Q%d" → "Q2").
	shellFormat string

	// Token axes: the axis's value as a name shell ("" at its default), whether
	// two coordinates sit at different values, and copying the value across.
	tokenShell   func(CoordinateVO) string
	tokenIsShell func(string) bool
	tokenDiffers func(a, b CoordinateVO) bool
	tokenCopy    func(dst *CoordinateVO, src CoordinateVO)
	// tokenValue renders the axis's value for edge descriptions and plans.
	tokenValue func(CoordinateVO) string

	// forwardDesc / reverseDesc format the descriptions of the forward and
	// return transition edges, given the value being moved to.
	forwardDesc, reverseDesc string
	// describe writes the description of a newly branched place.
	describe func(fromName string, dest CoordinateVO) string
	// lens describes how a place reads from inside the axis's reality at a
	// coordinate (see SceneNotes and lens.go); peekPrompt stands in for a
	// glimpse on the token axes, whose next value the traveller chooses.
	lens       func(CoordinateVO) (string, []string)
	peekPrompt string

	shellRe *regexp.Regexp // built from shellFormat for level axes
}

var (
	// MathematicsAxis is the mathematical structure (Tegmark Level IV): a
	// self-consistent formal system with different rules of mathematics and
	// physics. The dearest move.
	MathematicsAxis = &AxisSpec{
		Mode: MathematicalShift, ForwardCost: MathematicalShiftCost, ReverseCost: MathematicalShiftCost,
		Name: "mathematics", idTag: "m",
		idLevel:  func(a *axisSuffixes) *int { return &a.mathematics },
		strField: func(c *CoordinateVO) *string { return &c.Mathematics },
		prefix:   "M", base: "Classical", shellFormat: "M%d",
		forwardDesc: "Mathematical structure shift to %s", reverseDesc: "Mathematical structure shift back to %s",
		describe: func(fromName string, _ CoordinateVO) string {
			return fmt.Sprintf("A neighbouring mathematical structure of %s. The formal rules of existence here are different — dimensions, logic, or physical law may not match the Classical frame.", fromName)
		},
	}

	// UniverseAxis is the bubble universe (Tegmark Level II): a parallel
	// universe with different physical constants.
	UniverseAxis = &AxisSpec{
		Mode: UniverseShift, ForwardCost: UniverseShiftCost, ReverseCost: UniverseShiftCost,
		Name: "universe", idTag: "u",
		idLevel:  func(a *axisSuffixes) *int { return &a.universe },
		strField: func(c *CoordinateVO) *string { return &c.Universe },
		prefix:   "U", base: "Origin", shellFormat: "U%d",
		forwardDesc: "Universe shift to %s", reverseDesc: "Universe shift back to %s",
		describe: func(fromName string, _ CoordinateVO) string {
			return fmt.Sprintf("A parallel bubble universe of %s. The physical constants here are subtly or radically different.", fromName)
		},
	}

	// QuantumAxis is the quantum branch (Tegmark Level III): an almost
	// identical outcome of the same place.
	QuantumAxis = &AxisSpec{
		Mode: QuantumShift, ForwardCost: QuantumShiftCost, ReverseCost: QuantumShiftCost,
		Name: "quantum", idTag: "q",
		idLevel:  func(a *axisSuffixes) *int { return &a.quantum },
		strField: func(c *CoordinateVO) *string { return &c.Quantum },
		prefix:   "Q", base: "Q0", shellFormat: "Q%d",
		forwardDesc: "Quantum shift to %s", reverseDesc: "Quantum shift back to %s",
		describe: func(fromName string, _ CoordinateVO) string {
			return fmt.Sprintf("A neighbouring quantum branch of %s. The surroundings are almost identical, but something is subtly different.", fromName)
		},
	}

	// HubbleAxis is the Hubble volume (Tegmark Level I). Unlike the quantum,
	// universe and mathematics axes it is not a different kind of reality:
	// another Hubble volume is an ordinary, unfathomably distant region of our
	// own universe, with the same physics but different initial conditions, so
	// its matter is arranged differently and its history has run differently.
	// It lies beyond our cosmic horizon, so no speed closes the gap (and in
	// reality nothing can); the game grants the trip as a dedicated move rather
	// than an extension of travel.
	HubbleAxis = &AxisSpec{
		Mode: HubbleShift, ForwardCost: HubbleShiftCost, ReverseCost: HubbleShiftCost,
		Name: "Hubble volume", idTag: "h",
		idLevel:  func(a *axisSuffixes) *int { return &a.hubble },
		strField: func(c *CoordinateVO) *string { return &c.HubbleVolume },
		prefix:   "H", base: "Local", shellFormat: "H%d",
		forwardDesc: "Hubble volume shift to %s", reverseDesc: "Hubble volume shift back to %s",
		describe: func(fromName string, _ CoordinateVO) string {
			return fmt.Sprintf("A distant Hubble volume where a place like %s exists too: the same physics, but different initial conditions gave it a different history — the differences may be subtle or catastrophic.", fromName)
		},
	}

	// ConsensusAxis is divergence from shared consensus reality.
	ConsensusAxis = &AxisSpec{
		Mode: ConsensusShift, ForwardCost: ConsensusShiftCost, ReverseCost: ConsensusShiftCost,
		Name: "consensus", idTag: "c",
		idLevel:     func(a *axisSuffixes) *int { return &a.consensus },
		intField:    func(c *CoordinateVO) *int { return &c.Consensus },
		shellFormat: "consensus %d",
		forwardDesc: "Drift to consensus divergence %s", reverseDesc: "Align with consensus divergence %s",
		describe: func(_ string, dest CoordinateVO) string {
			return fmt.Sprintf("A reality diverged from shared consensus at depth %d. Its rules may no longer match the world you left behind.", dest.Consensus)
		},
	}

	// SimulationAxis is simulation depth. Entering a layer is cheaper than
	// leaving it (SimulationEntryCost, SimulationExitCost).
	SimulationAxis = &AxisSpec{
		Mode: SimulationEntry, ForwardCost: SimulationEntryCost, ReverseCost: SimulationExitCost,
		Name: "simulation", idTag: "s",
		idLevel:     func(a *axisSuffixes) *int { return &a.simulation },
		intField:    func(c *CoordinateVO) *int { return &c.Simulation },
		shellFormat: "sim:%d",
		forwardDesc: "Simulation entry to depth %s", reverseDesc: "Simulation exit to depth %s",
		describe: func(fromName string, _ CoordinateVO) string {
			return fmt.Sprintf("A nested simulation of %s. The world here is computed — its rules can be rewritten, and the base layer is no longer directly reachable without finding an exit.", fromName)
		},
	}

	// TimeAxis is the temporal coordinate. Time is a location, not a branch:
	// moves re-anchor to the new timestamp rather than stacking.
	TimeAxis = &AxisSpec{
		Mode: TimeShift, ForwardCost: TimeShiftCost, ReverseCost: TimeShiftCost,
		Name: "time", idTag: "at",
		idToken: func(a *axisSuffixes) *string { return &a.time },
		tokenShell: func(c CoordinateVO) string {
			if c.Time.IsZero() {
				return ""
			}
			return c.Time.UTC().Format(time.RFC3339)
		},
		tokenIsShell: func(text string) bool { _, err := time.Parse(time.RFC3339, text); return err == nil },
		tokenDiffers: func(a, b CoordinateVO) bool { return !a.Time.Equal(b.Time) },
		tokenCopy:    func(dst *CoordinateVO, src CoordinateVO) { dst.Time = src.Time },
		tokenValue:   func(c CoordinateVO) string { return c.Time.UTC().Format(time.RFC3339) },
		forwardDesc:  "Time shift to %s", reverseDesc: "Time shift back to %s",
		describe: func(_ string, dest CoordinateVO) string {
			return fmt.Sprintf("The same reality at %s.", dest.Time.UTC().Format(time.RFC3339))
		},
	}

	// ObserverAxis is the observer perspective the reality is perceived
	// through (Human by default).
	ObserverAxis = &AxisSpec{
		Mode: ObserverShift, ForwardCost: ObserverShiftCost, ReverseCost: ObserverShiftCost,
		idTag:   "o",
		idToken: func(a *axisSuffixes) *string { return &a.observer },
		tokenShell: func(c CoordinateVO) string {
			if c.Observer == "" || c.Observer == DefaultCoordinateVO().Observer {
				return ""
			}
			return "observer " + c.Observer
		},
		tokenIsShell: regexp.MustCompile(`^observer .+$`).MatchString,
		tokenDiffers: func(a, b CoordinateVO) bool { return a.Observer != b.Observer },
		tokenCopy:    func(dst *CoordinateVO, src CoordinateVO) { dst.Observer = src.Observer },
		tokenValue:   func(c CoordinateVO) string { return c.Observer },
		forwardDesc:  "Observer shift to %s", reverseDesc: "Observer shift back to %s",
		describe: func(_ string, dest CoordinateVO) string {
			return fmt.Sprintf("The same reality as perceived through %s.", dest.Observer)
		},
	}
)

// The axes are listed in three fixed orders. Each is part of a saved format
// (location IDs and place names in a save file), so changing one would rename
// existing places.
var (
	// idAxes is the canonical order of axis suffixes in a location ID, so the
	// same coordinate reached by different sequences of moves gets the same ID.
	idAxes = []*AxisSpec{MathematicsAxis, UniverseAxis, QuantumAxis, HubbleAxis, ConsensusAxis, SimulationAxis, TimeAxis, ObserverAxis}
	// idParseAxes is the order suffixes are tried when stripping them off an
	// ID. Observer comes first: its token may contain hyphens, so it greedily
	// takes everything after its marker.
	idParseAxes = []*AxisSpec{ObserverAxis, TimeAxis, QuantumAxis, HubbleAxis, ConsensusAxis, SimulationAxis, UniverseAxis, MathematicsAxis}
	// shellAxes is the order missing name shells are appended in.
	shellAxes = []*AxisSpec{QuantumAxis, HubbleAxis, UniverseAxis, MathematicsAxis, ConsensusAxis, SimulationAxis, ObserverAxis, TimeAxis}
)

// idSuffixRe matches each axis's suffix at the end of a location ID.
var idSuffixRe = map[*AxisSpec]*regexp.Regexp{}

func init() {
	for _, a := range idAxes {
		if a.IsLevel() {
			idSuffixRe[a] = regexp.MustCompile(`-` + a.idTag + `(\d+)$`)
			a.shellRe = regexp.MustCompile(`^` + strings.ReplaceAll(regexp.QuoteMeta(a.shellFormat), "%d", `\d+`) + `$`)
		}
	}
	idSuffixRe[TimeAxis] = regexp.MustCompile(`-at-([0-9tz]+)$`)
	idSuffixRe[ObserverAxis] = regexp.MustCompile(`-o-(.+)$`)
}

// AxisFor returns the axis whose transitions use mode, or false for a physical
// (or unknown) mode.
func AxisFor(mode TravelModeVO) (*AxisSpec, bool) {
	for _, a := range idAxes {
		if a.Mode == mode {
			return a, true
		}
	}
	return nil, false
}

// IsLevel reports whether the axis is a numeric ladder (as opposed to the time
// and observer token axes).
func (a *AxisSpec) IsLevel() bool { return a.idLevel != nil }

// Level returns the axis's level on coord (0 at base). A string field reads
// base or "" as 0 and prefix+N as N; anything else reads as 0.
func (a *AxisSpec) Level(c CoordinateVO) int {
	if a.intField != nil {
		return *a.intField(&c)
	}
	if a.strField == nil {
		return 0
	}
	v := *a.strField(&c)
	if v == a.base || v == "" {
		return 0
	}
	if len(v) > len(a.prefix) && strings.HasPrefix(v, a.prefix) {
		if n, err := strconv.Atoi(v[len(a.prefix):]); err == nil {
			return n
		}
	}
	return 0
}

// WithLevel returns coord with the axis set to level (base at level 0).
func (a *AxisSpec) WithLevel(c CoordinateVO, level int) CoordinateVO {
	switch {
	case a.intField != nil:
		*a.intField(&c) = level
	case a.strField != nil && level == 0:
		*a.strField(&c) = a.base
	case a.strField != nil:
		*a.strField(&c) = fmt.Sprintf("%s%d", a.prefix, level)
	}
	return c
}

// Value renders the axis's value on coord as it appears in edge descriptions
// and return plans: the raw field ("Q2", "Local"), the level of an int axis,
// the observer, or the RFC3339 time.
func (a *AxisSpec) Value(c CoordinateVO) string {
	switch {
	case a.tokenValue != nil:
		return a.tokenValue(c)
	case a.intField != nil:
		return strconv.Itoa(*a.intField(&c))
	default:
		return *a.strField(&c)
	}
}

// Shell returns the name shell coord carries for the axis ("Q2", "sim:1",
// "observer Bat"), or "" at the axis's base value, which never appears in names.
func (a *AxisSpec) Shell(c CoordinateVO) string {
	if a.tokenShell != nil {
		return a.tokenShell(c)
	}
	level := a.Level(c)
	if level <= 0 {
		return ""
	}
	return fmt.Sprintf(a.shellFormat, level)
}

// isShell reports whether text is a name shell for this axis.
func (a *AxisSpec) isShell(text string) bool {
	if a.tokenIsShell != nil {
		return a.tokenIsShell(text)
	}
	return a.shellRe.MatchString(text)
}

// Differs reports whether two coordinates sit at different values of the axis.
func (a *AxisSpec) Differs(x, y CoordinateVO) bool {
	if a.tokenDiffers != nil {
		return a.tokenDiffers(x, y)
	}
	return a.Level(x) != a.Level(y)
}

// isLower reports whether to sits one or more steps back along the axis from
// from: a lower level on a level axis, or simply a different value on a token
// axis (whose returns are defined by the edge taken).
func (a *AxisSpec) isLower(from, to CoordinateVO) bool {
	if a.tokenDiffers != nil {
		return a.tokenDiffers(from, to)
	}
	return a.Level(to) < a.Level(from)
}

// StepCost is the minimal cost of moving along the axis from one coordinate's
// value to another's: per-level steps on a level axis (ForwardCost going
// deeper, ReverseCost coming back), one flat move on a token axis.
func (a *AxisSpec) StepCost(from, to CoordinateVO) float64 {
	if !a.IsLevel() {
		if a.Differs(from, to) {
			return a.ForwardCost
		}
		return 0
	}
	f, t := a.Level(from), a.Level(to)
	if t >= f {
		return float64(t-f) * a.ForwardCost
	}
	return float64(f-t) * a.ReverseCost
}

// ForwardDescription is the description of the transition edge into dest.
func (a *AxisSpec) ForwardDescription(dest CoordinateVO) string {
	return fmt.Sprintf(a.forwardDesc, a.Value(dest))
}

// ReverseDescription is the description of the return edge back to from.
func (a *AxisSpec) ReverseDescription(from CoordinateVO) string {
	return fmt.Sprintf(a.reverseDesc, a.Value(from))
}

// Branch creates the place destID at destCoord one move along the axis from
// fromID, with its transition edges and a coordinate-matched copy of the
// physical graph reachable from fromID (see BranchContextual).
func (a *AxisSpec) Branch(u *Aggregate, fromID string, fromCoord CoordinateVO, fromName, destID string, destCoord CoordinateVO) error {
	return BranchContextual(u, fromID, destCoord, fromName, destID,
		a.describe(fromName, destCoord),
		ContextualTransitionSpec{
			Mode:               a.Mode,
			Cost:               a.ForwardCost,
			ReverseCost:        a.ReverseCost,
			ForwardDescription: a.ForwardDescription(destCoord),
			ReverseDescription: a.ReverseDescription(fromCoord),
		},
	)
}

// NextLevelID is the canonical ID of the place one level deeper along a level
// axis from the place id at coord.
func (a *AxisSpec) NextLevelID(id string, coord CoordinateVO) string {
	return canonicalIDWithLevel(id, a, a.Level(coord)+1)
}

// suffix renders the axis's part of a location ID ("-q2", "-o-bat"), or ""
// when the ID carries no branch on the axis.
func (a *AxisSpec) suffix(ax axisSuffixes) string {
	if a.IsLevel() {
		if n := *a.idLevel(&ax); n > 0 {
			return "-" + a.idTag + strconv.Itoa(n)
		}
		return ""
	}
	if tok := *a.idToken(&ax); tok != "" {
		return "-" + a.idTag + "-" + tok
	}
	return ""
}

// hasSuffix reports whether a parsed ID already carries a branch on the axis.
func (a *AxisSpec) hasSuffix(ax axisSuffixes) bool {
	if a.IsLevel() {
		return *a.idLevel(&ax) != 0
	}
	return *a.idToken(&ax) != ""
}

// setSuffix stores a matched ID suffix (the level digits or the token).
func (a *AxisSpec) setSuffix(ax *axisSuffixes, matched string) {
	if a.IsLevel() {
		*a.idLevel(ax) = atoiSafe(matched)
	} else {
		*a.idToken(ax) = matched
	}
}

// copySuffix copies the axis's ID suffix from src into dst.
func (a *AxisSpec) copySuffix(dst *axisSuffixes, src axisSuffixes) {
	if a.IsLevel() {
		*a.idLevel(dst) = *a.idLevel(&src)
	} else {
		*a.idToken(dst) = *a.idToken(&src)
	}
}

// Axes lists every reality axis, in canonical ID order.
func Axes() []*AxisSpec { return append([]*AxisSpec(nil), idAxes...) }
