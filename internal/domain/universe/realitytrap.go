package universe

import "hash/fnv"

// RealityTrap is a snare a whole reality can hold, sprung when you arrive in
// it: unlike the trap places (TrapType), which are wired into the map's
// edges, these change what your moves do while you are there. Which reality
// holds which is seeded from the reality itself (not the place), so it is the
// same each time and everywhere in it. Base reality holds none.
type RealityTrap string

const (
	// NoRealityTrap marks an ordinary reality.
	NoRealityTrap RealityTrap = ""
	// ObserverLock pulls you into a creature's senses as you arrive; no rift
	// will take you until you have walked somewhere else and stepped back
	// into your own (observe back).
	ObserverLock RealityTrap = "observer-lock"
	// TimeEddy turns time in circles here: no rift opens until you have
	// walked the circle round (three journeys).
	TimeEddy RealityTrap = "time-eddy"
	// ConsensusCollapse means nobody agrees where the rifts go, so each one you
	// take from here leaves you drifted a level further from consensus too.
	ConsensusCollapse RealityTrap = "consensus-collapse"
	// SigmaLeak means reality leaks away round you: your reality debt jumps as you
	// arrive, and builds three times as fast while you stay.
	SigmaLeak RealityTrap = "sigma-leak"
)

// RealityTraps are the snares, in no particular order.
var RealityTraps = []RealityTrap{ObserverLock, TimeEddy, ConsensusCollapse, SigmaLeak}

// RealityTrapChance is how likely a reality away from base is to hold a snare.
const RealityTrapChance = 0.15

// LockCreatures are the senses an observer lock can pull you into.
var LockCreatures = []string{"bat", "dog", "owl", "snake", "bee"}

// realityKey is the reality c is in, whatever the place.
func realityKey(c CoordinateVO) uint64 {
	c.Location = ""
	h := fnv.New64a()
	_, _ = h.Write([]byte("onto snare " + c.OntoAddress()))
	return h.Sum64()
}

// RealityTrapOf is the snare the reality c is in holds (NoRealityTrap for
// none, and always in base reality).
func RealityTrapOf(c CoordinateVO) RealityTrap {
	if c.NestingDepth() == 0 {
		return NoRealityTrap
	}
	h := realityKey(c)
	if float64(h%10000)/10000 >= RealityTrapChance {
		return NoRealityTrap
	}
	return RealityTraps[(h>>20)%uint64(len(RealityTraps))]
}

// LockCreature is the creature whose senses an observer lock in c's reality
// pulls you into.
func LockCreature(c CoordinateVO) string {
	return LockCreatures[(realityKey(c)>>32)%uint64(len(LockCreatures))]
}

// Label names the snare.
func (t RealityTrap) Label() string {
	switch t {
	case ObserverLock:
		return "observer lock"
	case TimeEddy:
		return "time eddy"
	case ConsensusCollapse:
		return "consensus collapse"
	case SigmaLeak:
		return "σ leak"
	}
	return ""
}

// UnstableChance is how likely a reality away from base is to be unstable:
// it starts coming apart as you arrive (see the application's collapses).
const UnstableChance = 0.10

// IsUnstable reports whether the reality c is in comes apart round whoever
// arrives in it (never base reality, nor one holding a snare). It is the
// reality's own, seeded like its snare, so the same each time.
func IsUnstable(c CoordinateVO) bool {
	if c.NestingDepth() == 0 || RealityTrapOf(c) != NoRealityTrap {
		return false
	}
	h := realityKey(c) >> 40
	return float64(h%10000)/10000 < UnstableChance
}

// OtherSelf is how another you, met in a far reality, can help: telling you
// which way the reality you're after lies (SelfHint), giving you energy
// (SelfGift), steadying you against reality debt (SelfAnchor), or warning
// you off a rift that leads into a snare or a collapse (SelfWarning).
type OtherSelf string

// The ways another you can help.
const (
	NoOtherSelf OtherSelf = ""
	SelfHint    OtherSelf = "hint"
	SelfGift    OtherSelf = "gift"
	SelfAnchor  OtherSelf = "anchor"
	SelfWarning OtherSelf = "warning"
)

// OtherSelfChance is how likely a far reality (two or more levels from
// base) is to hold another you.
const OtherSelfChance = 0.2

// OtherSelfOf is the other you the reality c is in holds (NoOtherSelf for
// none): only far realities do, and never one holding a snare or coming
// apart. Seeded by the reality, the same each time.
func OtherSelfOf(c CoordinateVO) OtherSelf {
	if c.NestingDepth() < 2 || RealityTrapOf(c) != NoRealityTrap || IsUnstable(c) {
		return NoOtherSelf
	}
	h := realityKey(c) >> 24
	if float64(h%10000)/10000 >= OtherSelfChance {
		return NoOtherSelf
	}
	return []OtherSelf{SelfHint, SelfHint, SelfGift, SelfAnchor, SelfWarning}[(h>>16)%5]
}
