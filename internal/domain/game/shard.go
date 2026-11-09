package game

import (
	"hash/fnv"

	"github.com/petherin/onto/internal/domain/universe"
)

// Reality moves are learned by exploring. A traveller starts knowing only
// ordinary travel, the quantum shift and time travel; each of the moves in
// Learnable is learned by finding a shard of its rift, lying somewhere out in
// a reality reached by the move learned before it (the first in a quantum
// branch), so each move learned opens the way to the next. The universe and
// mathematical-structure moves are known of from the start, though no
// traveller can gather the energy for them.

// Learnable are the moves to be learned, in the order their shards are found.
var Learnable = []universe.TravelModeVO{
	universe.ConsensusShift, universe.ObserverShift, universe.SimulationEntry, universe.HubbleShift,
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
// home's: by the move learned before it, chosen by h.
func shardReality(mode universe.TravelModeVO, h uint64) twist {
	switch mode {
	case universe.ConsensusShift:
		return quantum([]string{"Q1", "Q2", "Q3"}[h%3])
	case universe.ObserverShift:
		return consensus(1 + int(h%2))
	case universe.SimulationEntry:
		return observer([]string{"bat", "dog", "owl", "bee", "cat"}[h%5])
	default: // the Hubble volume: in a simulation
		return sim(1 + int(h%2))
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
