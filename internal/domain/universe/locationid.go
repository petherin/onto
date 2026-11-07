package universe

import (
	"strconv"
	"strings"
)

// axisSuffixes captures the reality-branch axes encoded in a location ID's
// suffix. The zero value represents "no branch on this axis".
type axisSuffixes struct {
	mathematics int    // 0 = no mathematics suffix
	universe    int    // 0 = no universe suffix
	quantum     int    // 0 = no quantum suffix
	hubble      int    // 0 = no Hubble-volume suffix
	consensus   int    // 0 = no consensus suffix
	simulation  int    // 0 = no simulation suffix
	time        string // "" = no time suffix; otherwise the raw timestamp token
	observer    string // "" = no observer suffix; otherwise the raw observer token
}

// parseLocationID splits a location ID into its stable base (the physical
// anchor, e.g. "home", or an opaque nearby-location ID such as "home-1") and
// the reality-branch axes encoded in its suffix. It repeatedly strips known
// axis suffixes from the end of the string, so it recognizes suffixes
// regardless of the order they were appended in — this lets canonical
// reassembly correct for legacy, order-dependent IDs (e.g. "home-c1-q1").
//
// Observer suffixes are always the outermost segment (matched last, greedily
// consuming everything remaining) since observer-perspective nesting order is
// semantically meaningful and intentionally left un-reordered.
func parseLocationID(id string) (base string, ax axisSuffixes) {
	base = id
	for stripped := true; stripped; {
		stripped = false
		for _, a := range idParseAxes {
			m := idSuffixRe[a].FindStringSubmatch(base)
			if m == nil || a.hasSuffix(ax) {
				continue
			}
			a.setSuffix(&ax, m[1])
			base = base[:len(base)-len(m[0])]
			stripped = true
			break
		}
	}
	return base, ax
}

// buildLocationID reassembles a base and its axes into a canonical location
// ID. The axis order is always mathematics, universe, quantum, Hubble volume,
// consensus, simulation, time, observer — regardless of the order the
// branches were actually taken in — so that reaching the same logical
// coordinate via a different sequence of shifts always produces the same ID.
func buildLocationID(base string, ax axisSuffixes) string {
	id := base
	for _, a := range idAxes {
		id += a.suffix(ax)
	}
	return id
}

// ParseLocationID exposes parseLocationID for consumers outside this package
// (e.g. scripts/validate_locations.go) that need to check ID/coordinate
// consistency without duplicating the suffix grammar.
func ParseLocationID(id string) (base string, mathematics, universeLvl, quantum, hubble, consensus, simulation int, time, observer string) {
	b, ax := parseLocationID(id)
	return b, ax.mathematics, ax.universe, ax.quantum, ax.hubble, ax.consensus, ax.simulation, ax.time, ax.observer
}

// CanonicalLocationID rebuilds id so its reality-axis suffixes are taken from
// coord and appear in canonical order, while the physical anchor (the base
// place name plus any numeric nearby indices) is preserved in its original
// order. The ID's own time/observer tokens are kept verbatim, since those
// axes are edge-defined rather than level-encoded.
//
// It repairs IDs whose axis suffixes drifted out of canonical position — most
// importantly a nearby location generated inside a reality branch, where a bare
// "-<index>" was appended after an axis suffix (e.g. "park-u1-1"), leaving the
// ID's encoded axes disagreeing with its coordinate and breaking every *back /
// return-home step. Such an ID is rebuilt to "park-1-u1". A healthy, already
// canonical ID is returned unchanged, so callers can detect corruption simply
// by comparing the result to the original.
func CanonicalLocationID(id string, coord CoordinateVO) string {
	_, ax := parseLocationID(id)
	for _, a := range idAxes {
		if a.IsLevel() {
			*a.idLevel(&ax) = a.Level(coord)
		}
	}
	return buildLocationID(physicalAnchor(id), ax)
}

// LocationIDIsMalformed reports whether id carries a reality-axis segment buried
// where parseLocationID cannot strip it — the corruption class that breaks *back
// navigation. It is true precisely when the physical anchor (axes removed from
// anywhere) differs from the base parseLocationID recovers by stripping only
// canonical trailing suffixes. A nearby location spawned inside a branch, whose
// bare "-<index>" was appended after an axis suffix (e.g. "park-u1-1"), is
// malformed: parse stops at the trailing "-1" leaving "-u1" stranded in the
// base. An ID that merely omits axis suffixes it could carry (e.g. a hand-seeded
// "base" whose coordinate is on HubbleVolume H3) is NOT malformed, so load-time
// repair leaves it untouched rather than renaming a legitimate place. An
// order-shuffled but fully strippable ID (e.g. "home-q2-u1") is likewise not
// malformed — parse recovers its axes regardless of order, so it navigates fine.
func LocationIDIsMalformed(id string) bool {
	base, _ := parseLocationID(id)
	return physicalAnchor(id) != base
}

// physicalAnchor strips every reality-axis segment from id wherever it appears,
// leaving only the base place name and any numeric nearby indices in their
// original order. Unlike parseLocationID (which only strips canonical trailing
// suffixes), this tolerates axis suffixes interleaved with nearby indices, so a
// corrupt "park-u1-1" reduces to the anchor "park-1". An observer marker ("o")
// and everything after it are dropped, since the observer token may itself
// contain hyphens; a time marker ("at") drops the single token that follows.
func physicalAnchor(id string) string {
	parts := strings.Split(id, "-")
	if len(parts) == 0 {
		return id
	}
	anchor := []string{parts[0]}
	for i := 1; i < len(parts); i++ {
		seg := parts[i]
		switch {
		case seg == "o":
			return strings.Join(anchor, "-")
		case seg == "at":
			i++ // skip the timestamp token that follows the marker
		case isNumericAxisSegment(seg):
			// drop a level-encoded axis suffix (m/u/q/h/c/s + digits)
		default:
			anchor = append(anchor, seg) // base word part or numeric nearby index
		}
	}
	return strings.Join(anchor, "-")
}

// isNumericAxisSegment reports whether seg is a level-encoded axis suffix token
// (one of the m/u/q/h/c/s axis letters followed by one or more digits).
func isNumericAxisSegment(seg string) bool {
	for _, a := range idAxes {
		if !a.IsLevel() || !strings.HasPrefix(seg, a.idTag) || len(seg) == len(a.idTag) {
			continue
		}
		digits := true
		for _, r := range seg[len(a.idTag):] {
			if r < '0' || r > '9' {
				digits = false
			}
		}
		if digits {
			return true
		}
	}
	return false
}

// canonicalIDWithLevel parses currentID, overrides one level axis, and
// reassembles the ID in canonical order, so IDs never depend on the order
// branches were taken in.
func canonicalIDWithLevel(currentID string, a *AxisSpec, level int) string {
	base, ax := parseLocationID(currentID)
	*a.idLevel(&ax) = level
	return buildLocationID(base, ax)
}

// canonicalIDWithToken is canonicalIDWithLevel for a token axis.
func canonicalIDWithToken(currentID string, a *AxisSpec, token string) string {
	base, ax := parseLocationID(currentID)
	*a.idToken(&ax) = token
	return buildLocationID(base, ax)
}

// The CanonicalIDWith* functions are the single choke point every
// branch-generating command uses to name its destination: each overrides one
// axis of currentID and reassembles it canonically.

// CanonicalIDWithSimulation overrides the simulation axis of currentID.
func CanonicalIDWithSimulation(currentID string, level int) string {
	return canonicalIDWithLevel(currentID, SimulationAxis, level)
}

// CanonicalIDWithMathematics overrides the mathematics axis of currentID.
func CanonicalIDWithMathematics(currentID string, level int) string {
	return canonicalIDWithLevel(currentID, MathematicsAxis, level)
}

// CanonicalIDWithUniverse overrides the universe axis of currentID.
func CanonicalIDWithUniverse(currentID string, level int) string {
	return canonicalIDWithLevel(currentID, UniverseAxis, level)
}

// CanonicalIDWithQuantum overrides the quantum axis of currentID.
func CanonicalIDWithQuantum(currentID string, level int) string {
	return canonicalIDWithLevel(currentID, QuantumAxis, level)
}

// CanonicalIDWithHubbleVolume overrides the Hubble-volume axis of currentID.
func CanonicalIDWithHubbleVolume(currentID string, level int) string {
	return canonicalIDWithLevel(currentID, HubbleAxis, level)
}

// CanonicalIDWithConsensus overrides the consensus axis of currentID.
func CanonicalIDWithConsensus(currentID string, level int) string {
	return canonicalIDWithLevel(currentID, ConsensusAxis, level)
}

// CanonicalIDWithTime overrides the time axis of currentID.
func CanonicalIDWithTime(currentID, token string) string {
	return canonicalIDWithToken(currentID, TimeAxis, token)
}

// CanonicalIDWithObserver overrides the observer axis of currentID.
func CanonicalIDWithObserver(currentID, token string) string {
	return canonicalIDWithToken(currentID, ObserverAxis, token)
}

func atoiSafe(s string) int {
	n, _ := strconv.Atoi(s)
	return n
}
