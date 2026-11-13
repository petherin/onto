package facade

import (
	"time"

	"github.com/petherin/onto/internal/domain/exploration"
	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/navigation"
	"github.com/petherin/onto/internal/domain/universe"
)

// SessionSnapshot is a read-only view of the current session state,
// used by delivery mechanisms (web) that need structured data. It
// carries every navigable axis so a GUI can render a coordinate HUD without
// re-parsing formatted command output.
type SessionSnapshot struct {
	Location string
	// OntoAddress is the full canonical Onto Address; ShortOntoAddress is the
	// compact form that omits default axes. Both carry the onto:// scheme.
	OntoAddress      string
	ShortOntoAddress string
	Mathematics      string
	Universe         string
	HubbleVolume     string
	Quantum          string
	Simulation       int
	Consensus        int
	Observer         string
	Time             time.Time
	Planet           string
	City             string
	CumulativeCost   float64
	History          []string

	// Game state. HasEnergy reports whether a finite regenerating energy pool is
	// in force; when true, EnergyMax is the cap, Energy/RemainingEnergy is what
	// is left, and RegenPerMove is the flat refund per successful move.
	// HasTarget reports whether an objective (a quest chain of one or more
	// waypoints) is set; when true, TargetAddress / TargetShortAddress locate the
	// current objective's waypoint still to reach. Each objective is a round trip:
	// ReachedTarget marks that the current objective's waypoint has been reached
	// this trip and only the return home remains, and Won marks every objective
	// complete (each reached and returned home from). ObjectiveCount is the chain
	// length, ObjectivesDone is how many objectives have been completed (reached
	// and returned home from) in order, and Objectives lists them with their
	// per-waypoint completed state. Par is the optimal cost for the whole chain
	// (the sum, per waypoint, of the round trip out and back); Stars is the
	// efficiency rating awarded on a win (0 until won, then 1..3).
	HasEnergy          bool
	EnergyMax          float64
	Energy             float64
	RemainingEnergy    float64
	RegenPerMove       float64
	HasTarget          bool
	TargetAddress      string
	TargetShortAddress string
	ReachedTarget      bool
	Won                bool
	ObjectiveCount     int
	ObjectivesDone     int
	Objectives         []ObjectiveSnapshot
	Par                float64
	Stars              int
	// Goal is where to head next to play the game: the current objective's
	// waypoint, or home once it has been reached; nil with no objective, or
	// once every objective is won. A view uses it to point the way.
	Goal *GoalSnapshot
	// Quest is which quest this is, and the personal best on it. Carrying is
	// the artefact being carried home ("" for none; CarryingKind its shape),
	// ArtefactHere the one lying here still to find (nil for none), and
	// SearchCost what 'search' costs to find it without looking.
	Quest        QuestSnapshot
	Carrying     string
	CarryingKind string
	ArtefactHere *ArtefactSnapshot
	SearchCost   float64
	// Debt is the reality debt built up since you were last home (0 with
	// it off: DebtOn), DebtLimit where the reality throws you home, and
	// DebtState how it holds you (DebtState: steady, unsettled, slipping).
	DebtOn    bool
	Debt      float64
	DebtLimit float64
	DebtState string
	// Locked are the reality moves still to learn (by mode), and Shard the
	// shard of the next one's rift: where it lies, as a clue (nil once every
	// move is known).
	Locked []string
	// Rank is the traveller's title while moves are to be learned ("" otherwise).
	Rank string
	// Strain says how hard the reality you are in is to be in ("" for
	// an ordinary one; universe.StrainOf).
	Strain string
	// RankInfo is the rank at length, while moves are to be learned.
	RankInfo *RankSnapshot
	// Credit is the credit held, while credit is earned (CreditOn).
	CreditOn bool
	Credit   int
	Shard    *ShardSnapshot
	// Snare is the trap holding the traveller (nil for none).
	Snare *SnareSnapshot
	// Journal is the field journal at a glance.
	Journal JournalSnapshot
	// Collapse is the collapse under way where you are (nil for none).
	Collapse *CollapseSnapshot
	// Self is the other you standing here (nil for none).
	Self *SelfSnapshot

	// Scene is how the current place reads from inside its reality: one note
	// per axis that has left base reality (universe.SceneNotes). Peeks gives,
	// for each reality move by mode, a one-line glimpse of what that move
	// would find (universe.AxisSpec.Peek).
	Scene []SceneNoteSnapshot
	Peeks map[string]string
	// Previews are the realities the rifts from here lead to, keyed by mode
	// for a step forward ("quantum") and mode + "-back" for a step back
	// toward base: each one's coordinates and how it reads (its scene
	// notes), so a view can show it through the rift. Only the level axes
	// have them (observe and time need a value first).
	Previews map[string]PreviewSnapshot
	// Place is the physical place the session is at: its location ID without
	// the reality-branch suffixes ("station" for "station-q2-s1"), so a
	// picture of the scene knows which place to draw.
	Place string
	// Ways are the moves on from here, for a view to offer as gates and
	// rifts (WaySnapshot).
	Ways []WaySnapshot
}

// PreviewSnapshot is a reality one rift away: its coordinates (as the
// session's own fields) and its scene notes.
type PreviewSnapshot struct {
	OntoAddress  string
	Mathematics  string
	Universe     string
	HubbleVolume string
	Quantum      string
	Simulation   int
	Consensus    int
	Observer     string
	Time         time.Time
	Scene        []SceneNoteSnapshot
}

// GoalSnapshot is a coordinate to head for, in the same fields as a node of
// the graph (NodeSnapshot), plus the place's name (Location) and its time.
type GoalSnapshot struct {
	Mathematics  string
	Universe     string
	HubbleVolume string
	Quantum      string
	Simulation   int
	Consensus    int
	Observer     string
	Time         string
	Location     string
	Home         bool
}

// goalSnapshot is where the session should head next (see Goal).
func (a *App) goalSnapshot() *GoalSnapshot {
	s := a.session
	if !s.HasTarget() || s.Won() {
		return nil
	}
	// A clue not yet solved: no beacon; that's for you to work out.
	if !s.ReachedTarget() && !a.solved(s.ObjectiveIndex()) {
		return nil
	}
	c, home := s.Target(), false
	if s.ReachedTarget() {
		loc, ok := a.univ.GetLocation(a.homeID)
		if !ok {
			return nil
		}
		c, home = loc.Coordinate, true
	}
	// Time is written as the session's own Time is (RFC 3339, the zero time
	// included), so the two compare directly.
	return &GoalSnapshot{
		Mathematics: c.Mathematics, Universe: c.Universe, HubbleVolume: c.HubbleVolume, Quantum: c.Quantum,
		Simulation: c.Simulation, Consensus: c.Consensus, Observer: c.Observer, Location: c.Location, Home: home,
		Time: c.Time.UTC().Format(time.RFC3339),
	}
}

// SceneNoteSnapshot is one note of the current scene: the reality it comes
// from (Mode, Label such as "quantum Q2"), what is different there, and the
// visual a picture of the scene shows for each change (universe.RealityNoteVO).
type SceneNoteSnapshot struct {
	Mode    string
	Label   string
	Text    string
	Visuals []string
}

// placeOf is the physical place of a location ID: the ID without its
// reality-branch suffixes.
func placeOf(id string) string {
	base, _, _, _, _, _, _, _, _ := universe.ParseLocationID(id)
	return base
}

// sceneSnapshot builds the Scene, Peeks and Previews fields for coord.
func sceneSnapshot(coord universe.CoordinateVO) ([]SceneNoteSnapshot, map[string]string, map[string]PreviewSnapshot) {
	peeks := map[string]string{}
	previews := map[string]PreviewSnapshot{}
	for _, a := range universe.Axes() {
		peeks[string(a.Mode)] = a.Peek(coord)
		if !a.IsLevel() {
			continue
		}
		level := a.Level(coord)
		previews[string(a.Mode)] = previewOf(a.WithLevel(coord, level+1))
		if level > 0 {
			previews[string(a.Mode)+"-back"] = previewOf(a.WithLevel(coord, level-1))
		}
	}
	return sceneNotes(coord), peeks, previews
}

// sceneNotes is how coord reads (universe.SceneNotes), as snapshots.
func sceneNotes(coord universe.CoordinateVO) []SceneNoteSnapshot {
	notes := universe.SceneNotes(coord)
	scene := make([]SceneNoteSnapshot, len(notes))
	for i, n := range notes {
		scene[i] = SceneNoteSnapshot{Mode: string(n.Mode), Label: n.Label, Text: n.Text, Visuals: n.Visuals}
	}
	return scene
}

// previewOf is the reality at c, for a view to show through a rift.
func previewOf(c universe.CoordinateVO) PreviewSnapshot {
	return PreviewSnapshot{
		OntoAddress: c.OntoAddress(), Mathematics: c.Mathematics, Universe: c.Universe, HubbleVolume: c.HubbleVolume,
		Quantum: c.Quantum, Simulation: c.Simulation, Consensus: c.Consensus, Observer: c.Observer, Time: c.Time,
		Scene: sceneNotes(c),
	}
}

// ObjectiveSnapshot is a read-only view of one objective in the quest chain.
// Reached reports whether this objective has been completed (its waypoint
// reached and then returned home from).
type ObjectiveSnapshot struct {
	Address      string
	ShortAddress string
	Reached      bool
	// Artefact names what the objective asks you to recover there ("" for a
	// plain waypoint), ArtefactKind its shape (game.Artefact.Kind), and Label
	// says it all in words.
	Artefact     string
	ArtefactKind string
	Label        string
	// Solved reports whether the objective's reality is known (its clue
	// solved, given away, or no clue at all).
	Solved bool
}

// QuestSnapshot says which quest is being played: Key names it for its
// personal best ("" when none is kept), Label in words, and Best is the
// personal best on it so far (nil for none).
type QuestSnapshot struct {
	Key   string
	Label string
	Best  *game.Best
}

// ArtefactSnapshot is an artefact lying where you are: its name, its shape
// (game.Artefact.Kind) and a seed of its own, for a view to hide it about
// the place in the same spot each time.
type ArtefactSnapshot struct {
	Name string
	Kind string
	Seed uint32
}

// artefactHere is the artefact lying where the session is, still to be
// found, or nil.
func (a *App) artefactHere() *ArtefactSnapshot {
	if !a.session.AtFind() {
		return nil
	}
	name := a.session.Find()
	h := uint32(2166136261)
	for _, c := range []byte(name + "@" + a.session.Coordinate().OntoAddress()) {
		h = (h ^ uint32(c)) * 16777619
	}
	return &ArtefactSnapshot{Name: name, Kind: game.ArtefactKind(name), Seed: h}
}

// questSnapshot is the quest's objectives (with their artefacts and labels)
// and which quest it is, with the personal best on it.
func (a *App) questSnapshot() ([]ObjectiveSnapshot, QuestSnapshot) {
	targets := a.session.Targets()
	done := a.session.ObjectiveIndex()
	objectives := make([]ObjectiveSnapshot, len(targets))
	for i, t := range targets {
		objectives[i] = ObjectiveSnapshot{
			Address:      t.OntoAddress(),
			ShortAddress: t.ShortOntoAddress(),
			Reached:      i < done,
			Label:        a.objectiveLabel(i),
			Solved:       a.solved(i),
		}
		if f := a.session.Finds()[i]; f != "" {
			objectives[i].Artefact, objectives[i].ArtefactKind = f, game.ArtefactKind(f)
		}
	}
	quest := QuestSnapshot{Key: a.play.questKey, Label: a.play.questLabel}
	if best, ok := a.Best(); ok {
		quest.Best = &best
	}
	return objectives, quest
}

// Snapshot returns a read-only view of the current session state.
func (a *App) Snapshot() SessionSnapshot {
	coord := a.session.Coordinate()
	par := a.objectivePar()
	stars := 0
	if a.session.Won() {
		stars = game.Stars(a.session.CumulativeCost(), par)
	}
	done := a.session.ObjectiveIndex()
	scene, peeks, previews := sceneSnapshot(coord)
	objectives, quest := a.questSnapshot()
	snap := SessionSnapshot{
		Location:         a.session.Location(),
		OntoAddress:      coord.OntoAddress(),
		ShortOntoAddress: coord.ShortOntoAddress(),
		Mathematics:      coord.Mathematics,
		Universe:         coord.Universe,
		HubbleVolume:     coord.HubbleVolume,
		Quantum:          coord.Quantum,
		Simulation:       coord.Simulation,
		Consensus:        coord.Consensus,
		Observer:         coord.Observer,
		Time:             coord.Time,
		Planet:           coord.Planet,
		City:             coord.City,
		CumulativeCost:   a.session.CumulativeCost(),
		History:          a.session.History(),

		HasEnergy:          a.session.HasEnergy(),
		EnergyMax:          a.session.MaxEnergy(),
		Energy:             a.session.RemainingEnergy(),
		RemainingEnergy:    a.session.RemainingEnergy(),
		RegenPerMove:       a.session.RegenPerMove(),
		HasTarget:          a.session.HasTarget(),
		TargetAddress:      a.session.Target().OntoAddress(),
		TargetShortAddress: a.session.Target().ShortOntoAddress(),
		ReachedTarget:      a.session.ReachedTarget(),
		Won:                a.session.Won(),
		ObjectiveCount:     a.session.ObjectiveCount(),
		ObjectivesDone:     done,
		Objectives:         objectives,
		Par:                par,
		Stars:              stars,
		Goal:               a.goalSnapshot(),
		Quest:              quest,
		Carrying:           a.session.Carrying(),
		CarryingKind:       game.ArtefactKind(a.session.Carrying()),
		ArtefactHere:       a.artefactHere(),
		SearchCost:         game.SearchCost,

		Scene:    scene,
		Peeks:    peeks,
		Previews: previews,
		Place:    placeOf(a.session.Location()),
		Ways:     a.waysSnapshot(),
	}
	a.addProgress(&snap)
	return snap
}

// ShardSnapshot is the shard of the next move to learn: the move (its mode),
// where it lies as a clue, whether it lies right here, and a seed of its own
// for a view to hide it about the place the same way each time.
type ShardSnapshot struct {
	Mode string
	Clue string
	Here bool
	Seed uint32
}

// addProgress adds the traveller's progress beyond the quest to snap: the
// reality debt, and the moves still to learn.
func (a *App) addProgress(snap *SessionSnapshot) {
	s := a.session
	snap.DebtOn, snap.Debt, snap.DebtLimit, snap.DebtState = s.DebtOn(), s.Debt(), exploration.DebtLimit, DebtState(s.Debt())
	snap.Snare = a.snareSnapshot()
	snap.Journal = a.journalSnapshot()
	snap.Collapse = a.collapseSnapshot()
	snap.Strain = a.strainText()
	snap.Self = a.selfSnapshot()
	for _, m := range a.Locked() {
		snap.Locked = append(snap.Locked, string(m))
	}
	if snap.RankInfo = a.rankSnapshot(); snap.RankInfo != nil {
		snap.Rank = snap.RankInfo.Title
	}
	if w, ok := a.Wallet(); ok {
		snap.CreditOn, snap.Credit = true, w.Credit
	}
	if next, ok := a.nextShard(); ok {
		h := uint32(2166136261)
		for _, c := range []byte("shard " + string(next.Mode)) {
			h = (h ^ uint32(c)) * 16777619
		}
		snap.Shard = &ShardSnapshot{Mode: string(next.Mode), Clue: clueFor(next.Where, a.homeLocation()), Seed: h}
		_, snap.Shard.Here = a.shardHere()
	}
}

// NodeSnapshot is a read-only view of a single location in the universe graph.
type NodeSnapshot struct {
	ID           string
	Name         string
	Description  string
	Mathematics  string
	Universe     string
	HubbleVolume string
	Quantum      string
	Simulation   int
	Consensus    int
	Observer     string
	Planet       string
	City         string
	Location     string
	OntoAddress  string
	// Depth is the location's reality nesting depth (see
	// universe.CoordinateVO.NestingDepth): 0 for base reality, growing by one
	// per reality transition away from it. GUIs use it to arrange nested
	// realities by how deep they sit.
	Depth int
	// Reachable reports whether this location can be reached from the current
	// session location using ordinary travel (a physical, same-reality route).
	// Nodes that would need a shift/hubble/observe, or that have no path at all,
	// are false. The current location itself is false.
	Reachable bool
}

// EdgeSnapshot is a read-only view of a single directed edge.
type EdgeSnapshot struct {
	From     string
	To       string
	Mode     string
	Cost     float64
	Distance float64
}

// GraphSnapshot is a read-only view of the full universe graph.
type GraphSnapshot struct {
	Nodes []NodeSnapshot
	Edges []EdgeSnapshot
}

// GraphSnapshot returns a read-only view of all locations and edges.
func (a *App) GraphSnapshot() GraphSnapshot {
	locs := a.univ.AllLocations()
	reachable := navigation.ReachableFrom(a.univ, a.session.Location())
	nodes := make([]NodeSnapshot, 0, len(locs))
	for _, loc := range locs {
		nodes = append(nodes, NodeSnapshot{
			ID:           loc.ID,
			Name:         loc.Name,
			Description:  universe.Describe(a.univ, loc),
			Mathematics:  loc.Coordinate.Mathematics,
			Universe:     loc.Coordinate.Universe,
			HubbleVolume: loc.Coordinate.HubbleVolume,
			Quantum:      loc.Coordinate.Quantum,
			Simulation:   loc.Coordinate.Simulation,
			Consensus:    loc.Coordinate.Consensus,
			Observer:     loc.Coordinate.Observer,
			Planet:       loc.Coordinate.Planet,
			City:         loc.Coordinate.City,
			Location:     loc.Coordinate.Location,
			OntoAddress:  loc.Coordinate.OntoAddress(),
			Depth:        loc.Coordinate.NestingDepth(),
			Reachable:    reachable[loc.ID],
		})
	}
	flat := a.univ.AllEdgesFlat()
	edges := make([]EdgeSnapshot, 0, len(flat))
	for _, e := range flat {
		edges = append(edges, EdgeSnapshot{
			From:     e.From,
			To:       e.To,
			Mode:     string(e.Mode),
			Cost:     e.Cost,
			Distance: e.Distance,
		})
	}
	return GraphSnapshot{Nodes: nodes, Edges: edges}
}

// RankSnapshot is the traveller's rank: its title and level (moves learned),
// the move that brought it, its energy pool, what it gives, and whether its
// trial is passed.
type RankSnapshot struct {
	Title      string
	Level      int
	Learned    string
	Pool       float64
	Advantages string
	Proven     bool
}

// rankSnapshot is the traveller's rank at length (nil when there are no
// ranks in this game).
func (a *App) rankSnapshot() *RankSnapshot {
	r, ok := a.Rank()
	if !ok {
		return nil
	}
	n := a.learnedCount()
	info := &RankSnapshot{
		Title: r.Title, Level: n, Pool: a.energyCap(), Advantages: rankAdvantages(n),
		Proven: a.journalEarned(game.TrialKey(n)),
	}
	if n > 0 {
		info.Learned = moveWords[game.Learnable[n-1]][0]
	}
	return info
}
