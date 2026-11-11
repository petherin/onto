Design notes — Hierarchical realities & navigation
=================================================

These are the design notes behind Onto's reality model: where the
hierarchical-reality idea came from, how the CLI was expected to grow into it,
and the design of the implemented coordinate and `onto://` address system. Much
of the early "future" progression below has since shipped — the notes are kept
as the reasoning behind what now exists.

This document is the "why" behind the coordinate/address design. For the current,
user-facing description of the model (the Tegmark hierarchy, the axes, the
movement rules, and the command reference) see the project README; for how those
concepts map onto the code (layers, aggregates, repositories) see [DDD.md](DDD.md).

The concept treats reality as a hierarchy rather than a flat graph. The original
sketch — since refined into the Tegmark-based model described in the README — was
roughly:

- **Local reality** (walking around normally)
- **Neighbouring realities** (small quantum divergences)
- **Branches** (major historical differences)
- **Universes** (different physical constants)
- **Meta-realities** (collections of universes)
- **Infinite hierarchy**

## Key ideas

- Travelling has a cost (Sigma instability, entropy, or "reality debt"). Some transitions are effectively impossible or very costly.
- The CLI acts like a GPS for existence: users request a `route` and the engine computes a path across layers, with cost, risk, and return probability metadata.

Example interaction (speculative):

```
> where
Φ: Sol.Earth.Europe.UK.Leeds.Home.Office

> route Shakespeare.Alive

Searching...

✓ Route found

1. Leeds.Office
2. Leeds.Outside
3. Earth.Quantum+3
4. Britain.MonarchyDivergence
5. Hubble volume H447
6. Shakespeare.Alive

Estimated Cost:
σ 14.7

Risk:
■■□□□□

Probability of successful return:
92%
```

**Status: not implemented.** The interaction above is speculative. Today `route`
reports only the path, the physical distance in km, and the travel cost (see
`formatRouteResult`). The σ (sigma) cost unit, the risk bar, and the
probability-of-successful-return are design ideas, not current behaviour — see
"Cost unit" and "Game ideas" below.

## Recommended progression

1. Start with only local navigation — a filesystem-like model. Keep the CLI small and familiar: `where`, `ls`, `cd`/`travel`, `route`, `look`, `scan`, `cost`.

```
Reality
└── Earth
    └── Europe
        └── UK
            └── Yorkshire
                └── Leeds
                    ├── Station
                    ├── University
                    ├── CityCentre
                    └── Home
```

2. Add coordinates for each location (human-readable and machine-friendly).

3. Navigation: `route <destination>` returns path, distance, cost, sigma/entropy and risk metadata.

4. After local navigation is solid, add higher-dimension transports (quantum shifts, Hubble-volume moves, universe shifts). The commands remain the same; only the underlying graph and edge types change.

## Command reference

The full CLI command set — every command, its cost, forward/back behaviour, the
physical-vs-contextual routing rules, and the `home` unwind — is documented in
the project README ("Contextual transition reference" and "Example CLI
experience"). It isn't duplicated here so the two can't drift apart.

The key UX principle: the same navigation commands work at all layers; only the graph and edge semantics change. This continuity is what makes the interface feel like an "operating system for reality" rather than a collection of separate features.

---

# Addressing reality: coordinates, vectors, and readable addresses

These notes capture the idea that a location is more than a point in space — it is an address in a multidimensional reality. They expand on the hierarchical model and offer practical CLI conventions to make coordinates both human-readable and machine-friendly.

## Core idea

- A location is an address in reality, analogous to a URL, a filesystem path, or GPS coordinates.
- The hierarchy can be thought of along four orthogonal dimensions — not only *where* and *when*, but *which* reality and *how* that reality is experienced:

```
Reality
├── Which reality?    (Meta · Mathematics · Universe · Hubble volume · Quantum · Simulation · Consensus)
├── Where in it?      (Galaxy → System → Planet → Country → Region → City → Location)
├── When?             (timestamp / temporal coordinate)
└── Experienced how?  (Observer — the umwelt, the point of view reality is perceived from)
```

The fourth dimension is easy to overlook: two coordinates can share every "which / where / when" axis and still differ because they are inhabited from different points of view. The `Observer` axis captures that — see "Observer axis and the umwelt" below.

Example hierarchical path (readable):

```
Reality:
Origin
 └─ Local
     └─ Milky Way
         └─ Solar System
             └─ Earth
                 └─ United Kingdom
                     └─ Yorkshire
                         └─ Leeds
                             └─ Home
                                 @ Human, 2026-08-02T18:37
```

## Canonical onto:// address (implemented)

Every coordinate serialises to a deterministic, parseable `onto://` address. Two forms are supported:

**Full address** — all axes always present, unset fields rendered as `_`:

```
onto://<math>/<universe>/<hubble-volume>/<quantum>/<galaxy>/<system>/<planet>/<country>/<region>/<city>/<location>/sim:<n>/cons:<n>@<observer>+<RFC3339>
```

- The default Meta (`Origin`) is never rendered: the first segment is `<meta>.<math>` only with a non-default Meta, otherwise just `<math>` (the legacy `Origin.<math>` form still parses)
- `sim:<n>` and `cons:<n>` are omitted when their value is 0
- `+<RFC3339>` is omitted when time is the zero value
- Spaces in field values are encoded as `_` (e.g. `United_Kingdom`)
- `<hubble-volume>` is which Level I **Hubble volume** you occupy — `Local` for ours, then `H1`, `H2`, … (an observable-universe-sized region of our own space: same physics, different history); see [Hubble-volume axis (Tegmark Level I)](#hubble-volume-axis-tegmark-level-i) below. Addresses written with the old `Prime` / `T<n>` values still parse.

Example (default position):

```
onto://Classical/Origin/Local/Q0/Milky_Way/Solar_System/Earth/United_Kingdom/Yorkshire/Leeds/Home@Human
```

**Short address** — only non-default axes included, in order. Used in the CLI prompt and route summaries:

```
onto://Leeds/Home
onto://Q1/Leeds/Station
onto://H2/Leeds/Home@Machine
onto://Andromeda/Kepler-22/Kepler-22b/New_Athens/Home
```

Both forms are parseable with `ParseOntoAddress()`. The full address round-trips exactly; the short address populates whichever axes are present.

## Coordinate value object

These axes map one-to-one onto the `CoordinateVO` value object in
`internal/domain/universe/coordinate.go` — string fields for the named axes
(Meta, Mathematics, Universe, HubbleVolume, Quantum, Galaxy…Location, Observer),
integers for the counted axes (Simulation, Consensus), and a `time.Time` for
*When*. That struct is the source of truth, so it isn't reproduced here.

## Rendering

The CLI should allow multiple renderings, e.g. `where --short` for compact IDs and `where --full` for an expanded, human-readable view.

## Coordinates as vectors

Treat coordinates as vectors in a reality space: each field is an axis, and journeys are vector transformations. This lets the routing algorithm compute lowest-cost paths through a multidimensional graph where different axes have different traversal costs:

- Walk to a station: change only the `Location` axis.
- Shift quantum variant: change `Quantum`.
- Go to the same place in a different Level I **Hubble volume**: change `HubbleVolume`.
- Shift universes: change `Universe`.

## Costs

Costs arise from which axes change and by how much: a local step is cheap, a
quantum shift more, a Hubble-volume move more again, and a universe or
mathematical-structure change is extreme. The exact, authoritative
per-transition costs live in the README's "Contextual transition reference"
table — they are not repeated here so the two can't drift.

### Cost unit

In the code, cost is a dimensionless `float64` — `TransitionCost` sums it, the
session accumulates it as `cumulativeCost`, and it is displayed simply as
"Cumulative journey cost" with no unit. Proposed name for that unit: **σ
(sigma)**, read as "reality debt" — the accumulated instability of having moved
away from your origin across one or more reality axes. This is a display-only
naming suggestion: adopting it would mean rendering costs as e.g. `σ 140` in
`where`, route output, and the energy HUD, without changing any of the
underlying numbers. The speculative example at the top of this document already
uses this σ notation.

This model keeps the CLI surface stable (same commands) while the routing backend interprets edges and costs across axes.

## Hubble-volume axis (Tegmark Level I)

The `HubbleVolume` axis is Tegmark Level I made addressable. Space is
(effectively) infinite, so it holds infinitely many **Hubble volumes**: regions
the size of our own observable universe, with the *same* physical laws,
constants, and particle types as ours, but different initial conditions — so a
different arrangement of matter and therefore a different history. The
pigeonhole principle guarantees every history that *can* happen already plays
out in some Hubble volume: a coin that landed the other way, a war lost instead
of won, an Earth where you were never born.

These are not alternate timelines branching off ours (branching histories are
closer to Level III, the quantum axis): each region has always had its own
history. **The `HubbleVolume` field says which region you are in** — `Local` for
ours, then `H1`, `H2`, … for ever more distant ones that share your local
geography (same Earth, same city). Changing it is a Level I move to a real place
in our own universe, not a move to a different kind of reality. `hubble` does not
rewrite history; it goes to where history already went the other way.

In reality the other Hubble volumes are beyond our cosmic horizon and can never
be reached; the game grants the trip as a dedicated move rather than a very long
`travel` (see the README for the physical-vs-contextual reasoning behind
grouping `hubble` with the exotic transitions).

Before this axis was named for Hubble volumes it was called "timeline" (values
`Prime`, `T1`, `T2`…, command `jump`). Saves and quest addresses in the old form
are migrated when loaded.

## Observer axis and the umwelt

The `Observer` axis captures the idea that reality is not objective — it is always perceived from a point of view. The concept comes from Jakob von Uexküll's notion of the *umwelt*: the subjective, species-specific perceptual world that every organism inhabits. A bat, a dog, and a human standing in the same room occupy the same spatial location but three entirely different umwelts.

In Onto, two coordinates can share every other axis and still differ on `Observer`. An `ObserverShift` edge transitions between umwelts — from human perception to machine perception, from waking to dreaming, from one interpretive frame to another. This is one of the cheapest exotic transitions (it requires no physical movement) but one of the hardest to reverse, because the origin umwelt may no longer be recognisable from inside the destination one.

## Simulation axis

The `Simulation int` axis represents depth within nested simulations. At depth 0 you are in base reality (or what you take to be base reality). Each `SimulationEntry` edge increments the depth by one. Simulations can be arbitrarily nested, and the routing graph can represent them as subgraphs reachable only through a simulation boundary edge.

Cost implications:
- Entering a simulation: low cost (10) — the boundary is intentionally designed to be crossed (`simulate`)
- Exiting a simulation: moderate cost (50) — requires finding or constructing an exit (`simulate back`)
- Determining whether you are inside a simulation: undefined — this is left to the observer

The simulation axis interacts with the observer axis: changing umwelt inside a simulation may be easier than in base reality, because the simulation's rules are malleable. Implementation gives `SimulationAxis` (in `internal/domain/universe/axis.go`) asymmetric forward/reverse costs, which its branch edges carry via `ContextualTransitionSpec.ReverseCost`.

## Dead ends, sinks, and the `home` safety hatch

The graph distinguishes two kinds of terminal location, and the distinction is
structural — it keys off edge *modes*, never off a location's name or ID.

- **Dead end (leaf).** A node whose only physical edge is back the way you came.
  Ordinary leaves and auto-generated nearby clusters are dead ends: on arrival
  `travel` auto-expands them into a fresh nearby node, so exploration never
  bottoms out. `HasPhysicalExit` returns `true` for these (there is at least one
  physical edge), which is what permits the expansion.
- **Sink.** A node with *no outgoing physical edge at all*. The **well** is the
  canonical sink: you fall in from the park and its only *seed exit edge* is a
  single `ConsensusShift` drift (5 σ) back to the surface (`park`).
  `HasPhysicalExit` returns `false`, so `Travel` deliberately does **not**
  auto-expand it. A sink is a genuine physical dead end: you cannot *walk* out,
  and this holds for every on-foot mechanic (`travel`, auto-expansion, physical
  pathfinding via the physical-only `TravelCommand`).

  Two different "ways out" must not be conflated here. The `ConsensusShift` drift
  is the only *pre-built edge back to the surface*, and so it is the one edge
  `home` (and `FindRoute`) traverses to leave the base-reality well. It is **not**
  the only non-physical move available, though: any contextual command
  (`shift`, `hubble`, `universe`, `mathematical`, `simulate`, `observe`, `time`,
  `drift`) branches the *current location* into a fresh nested reality without
  needing a pre-existing edge, so you can equally leave the well node into
  `well@Q1`, a distant Hubble volume, and so on. Those moves go *deeper* (into a nested
  copy of the well) rather than up to the surface, and there the cost-scaled
  escape gamble below may hand you a physical ladder; getting home from such a
  copy still funnels back through the drift (directly, or via `home`'s unwind).

This is internally consistent because "physically closed" and "reachable by
`home`" are statements about **different edge classes**. The well's `well → park`
drift exists in the seed graph at all times; ordinary movement simply declines to
traverse non-physical edges on foot (you would normally spend a
`drift`/`shift`/`hubble` to cross a reality boundary). The sink rule governs
physical edges only, so it is never in conflict with a command that uses a
non-physical one.

### `home` as the safety hatch

`home` is the one privileged, explicitly-invoked command permitted to leave a
sink, so the traveller is never permanently soft-locked. It does not make the
well physically escapable and it does not special-case the well:

- The plan and the executor both ask the pathfinder's `FindRoute`, a BFS over
  **all** edges (physical and non-physical).
- The executor only falls back to that full route *after* a physical-only walk
  home has failed. Each hop is labelled by `edge.Mode.IsPhysical()` — physical
  hops render as `travel`, the non-physical hop renders as `escape` — so the plan
  reflects a journey that can actually complete rather than advertising an
  impossible one.

From the well, `home` therefore plans `escape (well → park) 5 σ` +
`travel (park → home) 1 σ`. The escape edge is a seed edge, not a recorded
context transition, so it is applied with `MoveTo` and leaves the context stack
untouched. Because the logic keys off `IsPhysical()` and `FindRoute` rather than
the string `"well"`, any future sink with a non-physical exit that reaches home
is handled the same way; a location with *no* route home at all still surfaces an
honest "no route home" error instead of stranding the traveller mid-journey.

### Cost-scaled escape gamble

When a *non-physical* move (drift, shift, hubble, universe, mathematical, simulate,
observe, time) lands the traveller on a dead end in a **nested** reality, whether
that reality offers a physical way out (a "ladder") is decided by a cost-scaled
gamble in `HasPhysicalEscape`. The odds scale with the σ spent on the move that
arrived there — you gamble more reality-debt for better escape odds:

- The cost→probability mapping is logarithmic (`EscapeProbability`), clamped
  between `EscapeProbMin` (0.10, at the cheapest 2 σ observer shift) and
  `EscapeProbMax` (0.90, at the dearest 50000 σ mathematical-structure shift) —
  mirroring the log edge-weighting used in the web layer.
- The verdict is **deterministic per reality**: it is seeded from the
  destination coordinate (`coordinateSeed`), so the same reality always gives the
  same answer (reproducible across reloads and in tests) yet escapability varies
  from one reality to the next. Base reality (nesting depth 0) is never gated —
  its dead ends always expand, preserving prior behaviour.

Even when a gamble fails, the traveller is never hard-locked: a non-physical exit
always remains, so they can keep drifting to another reality and roll again, and
`home` remains available as the guaranteed way back.

### Random traps

The well began as a single, hand-placed sink. The same machinery — a sink is
"no outgoing physical edge" (`HasPhysicalExit`), escape is the cost-scaled gamble
(`HasPhysicalEscape`) or a non-physical drift, and `home` is the guaranteed
safety hatch — generalises into **traps generated at random as you explore**.
Every so often, instead of an ordinary generated cluster, expanding a dead end in
a nested reality spawns a *trap*: a themed location that is harder than usual to
leave, so exploration occasionally turns tense without ever becoming a soft-lock.
The four pure edge-wiring archetypes below are implemented; the axis-manipulation
archetypes further down remain future ideas.

Generation policy (mirrors the existing deterministic gambles):

- The choice "ordinary node vs trap", and which trap type, is **seeded from the
  destination coordinate** (`SelectTrap`, on a salted `coordinateSeed` stream so
  a coordinate that rolls no trap still generates its ordinary cluster
  byte-identically). It is reproducible across reloads and in tests yet varies
  reality-to-reality, exactly like `HasPhysicalEscape`. `TrapProbability` (~8%)
  keeps traps occasional rather than constant.
- The trap decision lives as a branch inside `ClusterLocationGenerator.Generate`:
  if `SelectTrap` fires it delegates to `GenerateTrap`, otherwise to
  `NewNearbyCluster`. The trap *type* is a `TrapType` value object carried on
  `LocationEntity`, never inferred from the ID or name, matching the "structural,
  not by name" rule the sink/dead-end distinction already follows.
- Base reality (nesting depth 0) stays trap-free — like the escape gamble — so
  the starter world remains gentle and traps are confined to the nested realities
  you chose to drift into.

The invariant that keeps this safe: **no trap is ever a hard-lock.** `home`
always plans a route out (a physical walk, else the `FindRoute` fallback across
non-physical edges), the cost-scaled gamble can still hand you a ladder, and any
contextual command (`drift`/`shift`/`hubble`/…) always branches to a fresh reality.
A trap therefore raises the *cost* or *effort* of leaving, never the possibility.

**Implemented — pure edge-wiring archetypes** (`GenerateTrap`), each reusing
existing edge modes and mechanics. Every one keeps a guaranteed route out: traps
with physical exits (tar pit, möbius maze) route `home` by an ordinary walk;
sealed traps (sealed vault, one-way sink) keep a non-physical `ConsensusShift`
escape edge back toward the origin — exactly the well's pattern — which `FindRoute`
(and therefore `home`) can traverse even though `travel` ignores it.

- **Well (sink).** The hand-placed canonical `TrapSealedVault`, and the one
  exception to "traps are nested-only": it sits in base reality with no physical
  exit, its only seed exit a `ConsensusShift` drift back to the surface, so
  walking out is impossible. `SelectTrap` never spawns it — it is seeded directly
  into the starter world — but it carries the same `TrapType`, so it is a
  first-class member of the trap system and surfaces identically to a generated
  sealed vault.
- **Sealed vault.** The generated form of the well's archetype and the harshest
  generated trap: no physical exit at all, so `travel` never auto-expands it. Its one seed exit is a non-physical
  `ConsensusShift` escape edge back to the origin (mirroring the well). That edge
  is *not* player-traversable — `travel` refuses non-physical edges, and the
  contextual commands branch to fresh realities rather than following an existing
  edge — it exists solely so `home` (via `FindRoute`) can always route out. The
  player's own ways out are therefore a contextual command (`drift`/`shift`/…,
  always available), the cost-scaled gamble, or `home`; a truly edgeless node
  would strand `home`, so the escape edge is required, not optional.
- **Tar pit.** Physical exits exist but each costs escalating σ, so walking out is
  futile and a non-physical move is the real exit. Nodes keep their physical edge
  back to the origin, so they still auto-expand and `home` walks out (expensively).
- **Möbius / mirror maze.** A hub plus two decoys: every decoy passage silently
  loops back to the hub, and only the hub's edge to the origin truly leaves.
  Decoys are interconnected so none reads as a plain dead end (they never
  auto-expand); the hub's physical edge to the origin keeps `home` routable.
- **One-way sink (trapdoor).** You drop through a one-way trapdoor into a small
  physical pocket with no walkable route back to the origin. The entry node keeps
  a non-physical escape edge to the origin so `home` (via `FindRoute`) can still
  route out; as with the sealed vault that edge is not player-traversable, so the
  player's own exits are a contextual command, the gamble, or `home`.

**Axis-manipulation archetypes.** These change an axis or gate commands on
arrival, so they touch the movement commands rather than being pure edge
wiring. Observer lock, time eddy, consensus collapse and σ leak are now built,
as snares a whole reality holds (see *Snares* under *Game ideas*), rather than
as trap places; the notes below are the original sketches.

- **Consensus collapse.** Forces `Consensus` toward 0 on arrival — agreement about
  what is real breaks down and some commands are gated until you `drift`/`align`
  back toward shared consensus.
- **Observer lock.** Pins you into a non-human umwelt; ordinary movement is
  disabled until `observe human` (or `home`) restores it.
- **Time eddy.** Pins the `Time` axis into a loop — moves advance time but keep
  returning you to the same place until you `time` out to another temporal location.
- **σ leak / debt sink.** Lingering here builds reality debt (see *Game
  ideas* below) even without moving, pressuring a quick exit.

This shares the tension goal of the game ideas below (risk,
reality debt) but is a *world-generation* mechanic rather than a game-mode-only
one, so it would enrich free exploration too.

### Richer auto-generation (mostly shipped)

A dead end now expands into a deterministic **1–3 node cluster**
(`NewNearbyCluster`), each node wired to the origin by a bidirectional physical
edge (a star, not a clique) so every generated node is itself a leaf that expands
again — letting the map chain outward without bound. The cluster size, IDs, and
names are **seeded from the origin coordinate** (`coordinateSeed`), so the same
reality always expands the same way, reproducibly across reloads and in tests yet
varying reality-to-reality.

- **More than one node per expansion — shipped.** Arriving at a frontier opens a
  1–3 node pocket rather than a single chain link.
- **A rich variety of names — shipped.** Names are drawn from a seeded corpus
  (`nearby_names.go`) as a `"<qualifier> <noun>"` pair (e.g. "The Quiet Wharf"),
  kept unique across the whole universe, so nodes read as distinct places rather
  than a `Nearby N` counter. Each carries a full `GenerateDescription`.
- **A node type value object — partly landed.** Generated nodes now carry a
  `TrapType` (see *Random traps* above) that drives their edge modes/costs; a
  broader place *type* (ordinary place, landmark) to drive name style and
  description remains open.

The coupling that used to block varied names has been removed: the literal
`"Nearby "` name prefix no longer doubles as the marker `make validate-locations`
keys off — that signal is now an explicit `Generated bool` field on
`LocationEntity`, so display names are free to vary. A future typed generator
reuses the existing seam: `LocationGeneratorService` is an injected domain policy
(DIP), so it can replace `ClusterLocationGenerator` without touching the command
or facade *logic* — only the batch shape crosses the boundary.

## Game ideas

Game mode (see the README) has a regenerating energy pool, a quest chain of
round trips scored against par with 1–3 stars, and, as of the expedition
work, artefacts to recover and a daily expedition with personal bests (both
described below). What follows is the plan for making Onto a game worth
playing, not just a routing puzzle: what is wrong with the loop as it was,
what to build, and in what order. Ideas that were judged weak, or that have
shipped, have been dropped from this list.

### The problem

The quest was a list of coordinates ("reach Q2, then sim:1"). That made the
game a sum to work out rather than somewhere to explore:

- **The goals were abstract.** "Reach Q2" is a label, not a place; the
  walkable 3D world was scenery as far as winning went.
- **Nothing gave a reason to look around.** Scene notes, rift previews,
  peeks and the oddities of each reality were flavour that never changed a
  decision.
- **There was little uncertainty.** With every move's cost known, par is
  arithmetic; the best route is found by adding, not by discovering.
- **There was no progression.** Every reality move is available from the
  first minute, so there is nothing to unlock or come back for.

### The core loop: expeditions

A run is an **expedition**: a commission to recover two or three
**artefacts**, each lying in some place in some reality, and bring each one
home. You travel to the right place in the right reality, *find* the artefact
there (in the 3D walk view it lies hidden about the place, as the rifts do;
from the command line or the scene view, `search` finds it at a cost), carry
it home, and so on to the next. Expeditions are scored against par like any
quest, so finding things yourself, rather than paying to search, is how you
earn three stars.

Built so far:

- **Artefacts.** Objectives that name a thing to recover, not just a
  coordinate to touch. `take` picks one up where you stand by it (the walk
  view does this when you reach it); `search` finds it for a price.
- **The daily expedition.** `daily` starts the same expedition as everyone
  else that day, seeded by the date, from home with full energy; `expedition`
  rolls a fresh random one. The best result for each day (stars, then cost)
  is kept as a personal best.
- **Reality debt.** Distance from home is a felt pressure. Every move that
  doesn't head home adds 4 for each level of reality you are away from base,
  half as much again while carrying an artefact (they don't belong here);
  moves back toward home add nothing, and reaching home pays it all off.
  Past 50 the reality is *unsettled*: no energy comes back. Past 75 it is
  *slipping*: every move costs 10 more. At 100 it throws you home (charging
  the trip), and whatever you were carrying falls back where you found it.
  A par route stays steady; dawdling deep in other realities does not. The
  walk view darkens and wavers at the edges as it builds, red and tearing
  once slipping; the header shows it as a bar.
- **Clues instead of coordinates.** An artefact is described by what its
  reality is like, not where it is: "the Park — “Every clock runs a minute
  fast.”", "Kirkstall Abbey — “The dark is bright enough to read by, and
  every rustle has a direction.”" Each quoted line is a change that reality
  shows and its neighbouring levels on that axis don't (universe.Telltales),
  so it can be told apart: by the scene notes where you stand, the rifts'
  glimpses of what lies beyond them, and what you see through them. There
  is no beacon until you arrive anywhere in the right reality, which solves
  the clue; then it guides you to the place. `hint` gives the reality away
  for 25.
- **Reality moves to learn.** A traveller starts knowing only ordinary
  travel, the quantum shift and time travel. Drifting (consensus), observing
  as another creature, entering simulations and crossing Hubble volumes are
  learned in that order, each by finding a *shard* of its rift: a crystal in
  the rift's colour hidden about some place, in a reality the move learned
  before it reaches (the first in a quantum branch), given as a clue like an
  artefact's. So each move learned opens the way to the next. Until then its
  rifts are sealed (grey, unlit, still showing their glimpse); trying one
  says where its shard lies. Expeditions only send you where the moves you
  know reach, so the daily expedition is the same for everyone who knows the
  same moves, with a best of its own. Moves learned are kept (`unlocks.json`
  beside the save file); `game off` frees every move; `moves` lists them.
  (The universe and mathematical-structure moves are known of from the
  start, though no traveller can gather the energy for them.)
- **Snares.** About one reality in seven holds a trap with a character of
  its own (universe.RealityTrapOf, seeded by the reality, the same each
  time), sprung the first time you arrive in a game. None lies on the way to
  an objective or the next shard, so a direct route is never snared: they
  catch the wrong turns made while working out a clue. `home` always gets
  you out.
  - *Observer lock*: a creature's senses close round yours as you arrive
    (the walk view shows the world as it senses it); no rift will take you
    until you have walked somewhere else and stepped back (`observe back`).
  - *Time eddy*: time turns in circles; no rift opens until you have walked
    the circle round, three journeys from place to place.
  - *Consensus collapse*: nobody agrees where the rifts go; whichever you
    take leaves you a level further from consensus too.
  - *σ leak*: reality leaks away round you; your debt jumps by 15 as you
    arrive and builds three times as fast while you stay.
  The walk view names the snare and the way out, and shows each: an eddy's
  rings turning in from the edges, a collapse's doubled, sliding rim, a
  leak's motes draining upward.
- **The field journal.** Every change a reality can show is an *oddity*
  (universe.Oddities: 67 of them, from a door painted a colour you don't
  remember to parallel lines meeting past the doorway). `photograph` (the
  walk view's camera, or P) notes those where you stand in a journal kept
  between games (`journal.json`), one page for the realities each move
  reaches. Rarer finds score more: 1 for a quantum branch's, drifted
  consensus's or another creature's; 2 for a simulation's or another
  time's; 5 for a distant Hubble volume's; 10 and 20 for another universe's
  and mathematics' (beyond any traveller's energy, but there to find). Each
  page earns a title at a few photographs (Branch-walker, Dissenter,
  Many-eyed, Glitch-hunter, Time-tourist, Far-voyager). The camera pulses
  while something here isn't in the journal yet. `journal` reads it back.
- **Achievements.** Shutterbug (your first photograph), the pages' titles,
  Pathfinder (every move learned), Slipped the snare, Perfect day (three
  stars on a daily), Deep diver (five levels of reality from home at once)
  and Thrown out (reality threw you home), announced as they are earned and
  kept in the journal.
- **Collapsing realities.** About one reality in ten (never one holding a
  snare) is unstable (universe.IsUnstable, seeded by the reality): it starts
  coming apart as you arrive. Its rifts close one by one over a minute of
  real time, the furthest-reaching first and the ways back last; ordinary
  travel goes on to the end, and home is always open. Get out by a rift
  still open and you're out in time (an achievement); still there at the
  end, and it throws you home, dropping what you carried. The server keeps
  the clock (so it holds from the command line too) and sends the walk view
  its schedule, which counts down in step: closed rifts go dark, those about
  to close flicker red, the edges redden, debris falls and a rumble grows.
- **Your other selves.** About one far reality in five (two or more levels
  from base, never one holding a snare or coming apart) holds another you
  (universe.OtherSelfOf, seeded by the reality), standing about the place in
  a coat the colour of a rift's light. Walk up to them (or `talk`) and they
  help, once a game: telling you which way the reality you're after lies
  (which moves reach it from home, not how far, and the place), giving you
  150 energy, steadying you against 30 of reality debt, or warning you off a
  rift from here that leads into a snare or a collapse. Meeting one earns
  Strange meeting.

### What to build next, in order

Everything in the first plan is built except ghost runs (parked, below).
This is the next plan: first what makes a finished run feel like one, then
what gives a traveller something to come back to, then the larger pieces.

1. **The end of a run.** Winning today is a line of text and confetti. Show
   a summary instead: the route taken, reality by reality; cost against par,
   and where it went (moves, searches, hints, debt's surcharge); the snares
   met, the collapses escaped, the other selves who helped; the oddities
   photographed on the way. For the daily expedition, a **share card**: a
   few lines of emoji anyone can paste (an artefact per row, a mark for each
   hint, search or throw home, the stars), the same idea that made daily
   word games spread, with no accounts needed.
2. **The journal as a page, not text.** The field journal and achievements
   are only readable with `journal`. Give them a panel in the browser: a
   page per move, each oddity a card (a small picture of its visual, its
   sentence, whether you have it), the titles and achievements as badges,
   and the gaps showing what is still out there.
3. **A cabinet at home.** Recovered artefacts are forgotten once the run
   ends. Keep them: in the walk view, home gains a cabinet (or a museum of
   your own) where each artefact you have ever brought back stands on its
   plinth, with the date and reality you found it in; the journal's titles
   hang beside them. Home becomes a place that shows what you have done.
4. **Artefacts that do something.** Each artefact gives a small power while
   you carry it, or for the next run once it is in the cabinet: the compass
   that points home lights the beacon home whatever the clue; the lantern
   that never went out shows which rifts lead to a snare; the pocket watch
   running backwards slows a collapse; the bell that rings underwater rings
   near the next artefact. Choosing which to carry adds a decision.
5. **A first day.** A new player is dropped into the day's expedition with
   only the ? guide. Instead, the very first game is a short, fixed
   expedition that teaches one thing at a time: a gate, a quantum rift, a
   clue to read, an artefact to find by its chime, carrying it home, a
   photograph. Then the daily expedition opens.
6. **One traveller each.** *(Built.)* Each browser has its own traveller:
   an anonymous cookie, and a game, map, bests, learned moves and journal
   kept per player in SQLite (`onto.db`, on the Fly volume), saved after
   every command and held in memory only while in use. A recovery code in
   the ? guide carries a traveller to another device. `ONTO_SHARED_GAME=1`
   brings back the old single shared game.
7. **Kinds of expedition.** Every run is the same shape: two or three
   artefacts, there and back. Vary it: a *pilgrimage* (one artefact, very
   far, with debt to manage), a *survey* (photograph oddities of a given
   page rather than fetch things), a *rescue* (find another you trapped in a
   snare and bring them home), a *sprint* (the whole expedition against a
   real-time clock, as a collapse is). And a **weekly challenge** with a
   twist on the rules: no hints, debt twice as fast, every reality unstable.
8. **A story under it all.** Why do realities fray, and who leaves the
   shards? A thread told in fragments: notes found with artefacts, what
   other selves let slip, plaques in drifted consensus that remember things
   nobody else does, building over many days to a reason and a last
   expedition. People out walking could pass on rumours too ("they say the
   abbey's bells ring underwater in some branch or other").
9. **A balance pass, on evidence.** Energy barely matters on most
   expeditions; par is generous or harsh by the day; the 60-second collapse
   may be too short at the command line and too long in the walk view. Log
   each finished run (anonymously: the expedition, the moves, cost, par,
   time, what was met) and tune the numbers from what people actually do.
10. **Sound and seasons.** Music that changes with the reality (a drone
    deepening with simulation depth, a waltz slightly out of tune in
    drifted consensus), and the real calendar showing through: snow and
    lights in December, a harvest in October, the long evenings of June.

### Progression: from the cheapest moves to the dearest

Every traveller used to start knowing quantum shifts, simulation and time,
learn the rest from shards, and have one flat pool of 1,000 energy (5,000
was once considered). One flat pool was both too large early, where nothing
costs more than a few dozen, and far too small for the universe and
mathematical moves, which no pool short of tens of thousands reaches. The
plan, in phases (persistence, phase 1, is built above), is now all built:

2. **Learn the moves cheapest first.** *(Built.)* A new traveller knows only observe
   (2) and drift (5). Each rank adds the next move and raises the energy
   cap, so reaching a dearer reality is something earned:

   | Rank | Moves known | Energy cap |
   |---|---|---|
   | Wanderer | observe, drift | 200 |
   | Diver | + simulate (10) | 300 |
   | Brancher | + shift (20) | 600 |
   | Chrononaut | + time (100) | 1,000 |
   | Voyager | + hubble (800) | 2,500 |
   | Cosmonaut | + universe (5,000) | 12,000 |
   | Geometer | + mathematical (50,000) | 120,000 |

   (The ranks' names stay clear of the journal's page titles.) Each shard
   lies in a reality the moves already known reach, and the pool is filled
   when a rank is gained. `ONTO_ENERGY_MAX` fixes the pool instead.

3. **Credit.** *(Built.)* Earned from wins (10 a star, doubled on the daily),
   new photographs (their page's points), achievements (25) and moves learned
   (20); spent on raising the energy cap (a quarter of the rank's pool a
   level, four levels at 25, 100, 225 and 400) and on the permits the
   universe (300) and mathematical (1,500) crossings need on top of knowing
   the move. Kept per player, beside the learned moves.
4. **Each rank a new place to be.** *(Built.)* Each rank has a trial, an
   expedition into the realities its newest move opens (the same for
   everyone of the rank; one artefact for the three dearest crossings), told
   plainly; passing it proves the rank, a journal title and 40 credit a rank.
   The advantages build rank by rank: one more energy back on every move and
   reality debt 8% slower. Gaining a rank, or proving it, has a ceremony in
   the browser. The realities the higher ranks open are harder to be in
   (universe.StrainOf): simulations two or more deep glitch (each move drains
   4 more a layer past the first), other universes' physics double debt, and
   other mathematics gives no energy back, drains 25 a move and triples
   debt; the strain drains energy, not the score, so par stays fair. And a
   collapse takes 10 seconds longer to come apart at each rank.

### Next: a world of travellers, and somewhere to go after Geometer

The progression and one game per player are built. What they open up, in
order: first keeping what players now have safe, then giving them each
other, then giving the long game somewhere to go.

1. **Keep the saves safe.** Every traveller's game now lives in one SQLite
   file on one volume. Back it up continuously (Litestream to object
   storage, or a nightly copy kept a week), version the schema so a later
   change can migrate old rows rather than break them, and give a traveller
   a way to export their save and import it again. Losing a Geometer's
   months to a bad deploy would end the game for them.
2. **Leaderboards by rank.** The daily expedition already differs by the
   moves known (its best is kept per rank). Compare each day's results
   among travellers of the same rank (stars, then cost, then time), showing
   your place and the day's best, under a name the traveller picks (or a
   generated one: "the Owl-eyed Diver of Kirkstall"). Trials get all-time
   boards per rank too. No accounts needed beyond the recovery code.
3. **Ghost runs.** Unparked now each traveller has their own game: on the
   daily expedition, race a faint trail of your own best run, or the day's
   best of your rank, through the walk view, a figure in a coat a few steps
   ahead.
4. **Marks left for others.** Let a traveller leave a mark at a place in a
   reality, built from set phrases so there is nothing to moderate ("the
   artefact is not here", "beware: snare", "try the owl's eyes", "a fine
   view"), which other travellers then find standing there, with a count of
   how many found it useful. Asynchronous company, and help on the hard
   clues.
5. **A streak.** Count the days in a row a traveller has played the daily
   expedition; each day kept pays a little more credit (up to a cap), and a
   missed day is forgiven once a week. A reason to come back, without
   punishing a busy day.
6. **Spending for looks.** Once the pool is bought out and the permits
   held, credit has nothing left to buy. Give it things that change how you
   look and how home looks, never how strong you are: a coat's colour and
   the lantern's, the beacon home's shape, furnishings and frames for the
   cabinet at home (item 3 above), a name plate. Prices from tens to
   thousands, so a Geometer still has something to save for.
7. **Glimpses of what's ahead.** A sealed rift today is grey. Let it show,
   faintly and for a moment, the reality behind it (a frame of the walk view
   seen through frosted glass), and say what learning the move would take,
   so the ranks ahead are something seen and wanted, not only listed.
8. **Artefacts against the strain.** Tie item 4 above to the harder
   realities: some artefacts, carried or in the cabinet, ease a strain (a
   stone that hums steadies a glitching simulation, the compass that points
   home slows debt under other physics, the lantern that never went out
   brings a little energy back in another mathematics). Choosing what to
   carry into the dearest realities becomes the late game's decision.
9. **After Geometer.** A traveller who has proven every rank can begin a
   new cycle: back to Wanderer, with a mark beside their name for each
   cycle, their journal, cabinet and looks kept, and the shards hidden in
   new places (seeded by the cycle). A slower climb for those who want it,
   and a reason the top is not the end.
10. **Events everyone shares.** Now and then (a weekend, a full moon) a
    change for every traveller at once: a rift storm in which every
    reality is unstable and collapses pay double, a drift tide that brings
    consensus-shifted realities nearer (cheaper drift), an eclipse in which
    the dead realities' rifts open. Announced on the page a day ahead.

### Parked

- (Ghost runs, parked before, are item 3 above.)

### Smaller ideas worth keeping

- **Risk shown up front.** Rather than moves that fail at random (which
  feels unfair), a risky move says how risky before you commit ("this rift
  holds 70% of the time"), deep simulation and mathematical-structure shifts
  the riskiest.
- **Claims limited on their own.** Recovery codes are long enough not to be
  guessed, but limit failed claims per address separately from other
  requests, and say on the page when one was used from somewhere new.
- **A title to wear.** Let a traveller choose which earned title (a journal
  page's, a proven rank's) shows beside their name on leaderboards and
  marks.
- **The rank on the map.** Draw the axes the traveller can't yet cross more
  faintly on the reality map, so the map itself shows how far the ranks
  reach.
- **Photographs that are pictures.** Keep a small image of the view with
  each oddity photographed, for the journal's page and the share card.
- **Rename `quest`.** The command and the "new quest" button now start an
  expedition; call them that.

## Web UI & navigation ideas

Ideas for the browser views, and the graph-travel model behind them, that
are still open. (Edge costs on the map, the route preview, find-a-place and
keyboard navigation have shipped and are described in the README.)

- **The quest on the map.** Mark each objective's place on the Reality Map
  (a ring or a flag) and show the whole chain as a checklist, so the
  expedition is legible spatially.
- **History trail.** Draw the recent path as a fading breadcrumb on the map.
- **Reality "diff".** Hovering a node in another reality shows what differs
  from where you are: which axes, and how far.
- **Time scrubber.** A slider to preview temporal locations rather than a
  raw RFC3339 input.
- **Touch on the map.** Orbit, pan and pinch-zoom by touch, as the walk view
  already has.
- **A first-run tour.** The colour legend and the difference between
  ordinary travel and reality moves, explained once.
- **Minimap per reality.** Cluster centres of each reality, to find your way
  across nested ones.
- **Cross-axis routing, as a paid hint.** `travel` refuses routes that cross
  a reality boundary, so `home → Q2 → sim:1` has no single planned path. A
  planner composing physical travel with reality moves would answer "how do I
  get there?", but it also solves the game's puzzle, so offer it as a hint
  that costs energy rather than for free.
- **Map performance at scale.** The layout's repulsion is O(n²) and is
  skipped above a node cap; a spatial grid or Barnes-Hut would restore it for
  big maps.

Use these notes as a guide when extending Onto beyond local navigation: they explain the address model, rendering choices, and the vector-based view that unifies walking and exotic reality transitions.
