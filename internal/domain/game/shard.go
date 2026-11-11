package game

import (
	"hash/fnv"

	"github.com/petherin/onto/internal/domain/universe"
)

// Reality moves are learned by exploring, cheapest first. A traveller
// starts knowing only ordinary travel and the two cheapest moves, observing
// as another creature and drifting from consensus; each of the moves in
// Learnable is learned by finding a shard of its rift, lying out in a
// reality the moves already known reach. Each move learned is a rank gained
// (Ranks), and each rank a larger energy pool, enough for the dearer
// realities the new move opens.

// Learnable are the moves to be learned, cheapest first, in the order their
// shards are found.
var Learnable = []universe.TravelModeVO{
	universe.SimulationEntry, universe.QuantumShift, universe.TimeShift,
	universe.HubbleShift, universe.UniverseShift, universe.MathematicalShift,
}

// Rank is how far a traveller has come: a title, and the energy pool it
// brings. Ranks[n] is the rank of a traveller who has learned the first n
// moves of Learnable.
type Rank struct {
	Title     string
	EnergyCap float64
}

// Ranks are the ranks in order, from a new traveller's to one who knows
// every move.
var Ranks = []Rank{
	{"Wanderer", 200},
	{"Diver", 300},
	{"Brancher", 600},
	{"Chrononaut", 1000},
	{"Voyager", 2500},
	{"Cosmonaut", 12000},
	{"Geometer", 120000},
}

// RankOf is the rank of a traveller who has learned the first n moves of
// Learnable.
func RankOf(n int) Rank {
	if n < 0 {
		n = 0
	}
	if n >= len(Ranks) {
		n = len(Ranks) - 1
	}
	return Ranks[n]
}

// Moves are the reality moves a traveller has learned (of Learnable), kept
// between games.
type Moves map[universe.TravelModeVO]bool

// MovesOf are the moves listed.
func MovesOf(modes []universe.TravelModeVO) Moves {
	out := Moves{}
	for _, m := range modes {
		out[m] = true
	}
	return out
}

// Knows reports whether mode can be made: every move not to be learned, and
// those learned.
func (m Moves) Knows(mode universe.TravelModeVO) bool { return !IsLearnable(mode) || m[mode] }

// Learn adds mode to the moves learned.
func (m Moves) Learn(mode universe.TravelModeVO) { m[mode] = true }

// Count is how many of Learnable are learned, in order: the first not
// learned ends the count (and gives the rank: RankOf).
func (m Moves) Count() int {
	n := 0
	for _, mode := range Learnable {
		if !m[mode] {
			break
		}
		n++
	}
	return n
}

// Locked lists the moves still to learn, in the order they are learned.
func (m Moves) Locked() []universe.TravelModeVO {
	var out []universe.TravelModeVO
	for _, mode := range Learnable {
		if !m[mode] {
			out = append(out, mode)
		}
	}
	return out
}

// List lists the moves learned, in the order they are learned (to keep).
func (m Moves) List() []universe.TravelModeVO {
	var out []universe.TravelModeVO
	for _, mode := range Learnable {
		if m[mode] {
			out = append(out, mode)
		}
	}
	return out
}

// IsLearnable reports whether mode is one to be learned.
func IsLearnable(mode universe.TravelModeVO) bool {
	for _, m := range Learnable {
		if m == mode {
			return true
		}
	}
	return false
}

// Shard is where a shard of a move's rift lies.
type Shard struct {
	Mode  universe.TravelModeVO
	Where universe.CoordinateVO
}

// shardReality is how the reality each move's shard lies in differs from
// home's: one the moves known before it reach, chosen by h.
func shardReality(mode universe.TravelModeVO, h uint64) twist {
	switch mode {
	case universe.SimulationEntry: // drifted consensus, or another creature's world
		return []twist{consensus(1), consensus(2), observer("bat"), observer("dog"), observer("owl"), observer("bee")}[h%6]
	case universe.QuantumShift: // in a simulation
		return sim(1 + int(h%2))
	case universe.TimeShift: // in another quantum branch
		return quantum([]string{"Q1", "Q2", "Q3"}[h%3])
	case universe.HubbleShift: // a quantum branch of a simulation
		return both(quantum([]string{"Q1", "Q2"}[h%2]), sim(1))
	case universe.UniverseShift: // in a distant Hubble volume
		return level(universe.HubbleAxis, 1)
	default: // mathematics: in another universe
		return level(universe.UniverseAxis, 1)
	}
}

// ShardFor is where the shard of mode's rift lies: a place (from places, as
// for an expedition) in the reality the move learned before it reaches. It is
// the same for every traveller (seeded by the move), and never home itself.
func ShardFor(mode universe.TravelModeVO, home universe.CoordinateVO, places []string) Shard {
	h := fnv.New64a()
	_, _ = h.Write([]byte("onto shard " + string(mode)))
	sum := h.Sum64()
	c := home
	if len(places) > 0 {
		c.Location = places[sum%uint64(len(places))]
	}
	shardReality(mode, sum>>8).apply(&c)
	return Shard{Mode: mode, Where: c}
}
