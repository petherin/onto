package facade

import (
	"sort"
	"time"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

// GameState is a game in progress, as it can be kept and restored: the
// session (where you are, energy, quest, debt) and what the app knows about
// this game beyond it (which quest, the clues solved, a snare holding you, a
// reality coming apart, the snares sprung and the other selves met). The map
// (the universe) is kept by the repository; personal bests, learned moves
// and the journal by their own stores.
type GameState struct {
	Session    exploration.State `json:"session"`
	GameOff    bool              `json:"gameOff,omitempty"`
	QuestKey   string            `json:"questKey,omitempty"`
	QuestLabel string            `json:"questLabel,omitempty"`
	Revealed   []int             `json:"revealed,omitempty"`
	Snare      *SnareState       `json:"snare,omitempty"`
	Sprung     []string          `json:"sprung,omitempty"`
	Spoken     []string          `json:"spoken,omitempty"`
	Collapse   *CollapseState    `json:"collapse,omitempty"`
	Freed      bool              `json:"freed,omitempty"`
}

// SnareState is a snare holding the traveller, kept.
type SnareState struct {
	Kind     universe.RealityTrap `json:"kind"`
	Reality  string               `json:"reality"`
	CaughtAt string               `json:"caughtAt,omitempty"`
	Creature string               `json:"creature,omitempty"`
	Walked   int                  `json:"walked,omitempty"`
}

// CollapseState is a reality coming apart round the traveller, kept.
type CollapseState struct {
	Reality string    `json:"reality"`
	Start   time.Time `json:"start"`
	// Length is how long it takes (0: CollapseTime).
	Length time.Duration `json:"length,omitempty"`
}

// GameState is the game in progress, to keep.
func (a *App) GameState() GameState {
	st := GameState{
		Session: a.session.State(), GameOff: a.play.gameOff, QuestKey: a.play.questKey, QuestLabel: a.play.questLabel,
		Sprung: keys(a.play.sprung), Spoken: keys(a.play.spoken), Freed: a.play.freed,
	}
	for i, ok := range a.play.revealed {
		if ok {
			st.Revealed = append(st.Revealed, i)
		}
	}
	sort.Ints(st.Revealed)
	if sn := a.play.snare; sn != nil {
		st.Snare = &SnareState{Kind: sn.Kind, Reality: sn.Reality, CaughtAt: sn.CaughtAt, Creature: sn.Creature, Walked: sn.Walked}
	}
	if c := a.play.collapsing; c != nil {
		st.Collapse = &CollapseState{Reality: c.Reality, Start: c.Start, Length: c.Length}
	}
	return st
}

// RestoreGame puts back a game kept with GameState.
func (a *App) RestoreGame(st GameState) {
	a.session = exploration.FromState(st.Session)
	a.play.gameOff, a.play.questKey, a.play.questLabel, a.play.freed = st.GameOff, st.QuestKey, st.QuestLabel, st.Freed
	a.play.revealed = nil
	for _, i := range st.Revealed {
		a.reveal(i)
	}
	a.play.sprung, a.play.spoken = set(st.Sprung), set(st.Spoken)
	a.play.snare, a.play.collapsing = nil, nil
	if sn := st.Snare; sn != nil {
		a.play.snare = &game.Snare{Kind: sn.Kind, Reality: sn.Reality, CaughtAt: sn.CaughtAt, Creature: sn.Creature, Walked: sn.Walked}
	}
	if c := st.Collapse; c != nil {
		a.play.collapsing = &game.Collapse{Reality: c.Reality, Start: c.Start, Length: c.Length}
	}
}

func keys(m map[string]bool) []string {
	var out []string
	for k, ok := range m {
		if ok {
			out = append(out, k)
		}
	}
	sort.Strings(out)
	return out
}

func set(list []string) map[string]bool {
	if len(list) == 0 {
		return nil
	}
	m := make(map[string]bool, len(list))
	for _, k := range list {
		m[k] = true
	}
	return m
}
