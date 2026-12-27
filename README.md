# Onto

![alt text](/docs/watermarked_img_55746261856063020.jpg "Title")

Onto is an experimental CLI for navigating reality as a coordinate system.

## Table of contents

- [Getting started](#getting-started)
- [Vision](#vision)
- [Core idea](#core-idea)
- [Coordinate model](#coordinate-model)
- [Example CLI experience](#example-cli-experience)
- [Game mode](#game-mode)
- [Current status](#current-status)
- [Architecture](#architecture)
- [Cloud deployment](#cloud-deployment)
- [Roadmap](#roadmap)
- [Notes](#notes)
- [Design notes](#design-notes)
- [Why the name "Onto"](#why-the-name-onto)


## Getting started

There are two ways to play. Both run the same game on the same saved map
(`data/locations.json`); they just look different. Both need Go installed.
There is also a desktop client in 3D, made with Godot, which plays the game
on your own computer: see [clients/godot](clients/godot/README.md).

| Command | What you get |
|---|---|
| `make cli` | **Terminal.** A text prompt where you type commands such as `where`, `travel park`, `shift` and `home`. |
| `make web` | **Browser.** Starts a local server; open `http://localhost:8090` to see a rendered street corner by home change as you cross realities. The view button (or V) switches to a walk about the place you are in, in 3D, then to a picture of the place with its notes, then to a 3D map of every reality explored. |

```bash
make cli    # terminal version  (same as: go run ./cmd/cli)
make web    # browser version   (same as: go run ./cmd/web)
```

To use a different address for the browser version, set `ONTO_WEB_ADDR`
(e.g. `ONTO_WEB_ADDR=:9000 make web`). Game mode is on in both; set
`ONTO_GAME=0` to start with it off, or switch it while playing with `game off` /
`game on` (the 🎮 button in the browser).

### Reality Map (browser)

The browser version has four views, switched in turn with the header's view
button or V (the choice is remembered). All are only displays: they send your commands
to the same game code the terminal version uses (via a small JSON API,
`/api/state` and `/api/execute`).

**Street** (the default) — one street corner by home, path-traced ahead of
time, which stays put while reality changes round it. It is a game of its own,
apart from the walk and the other views: no energy, quest, artefacts or walking.
You start with observer and consensus. Drift, then tap what has changed; every
three finds unlock the next move. So far the consensus, quantum and simulation
changes can be found, and five things in the 1800s, 28 in all. Any date from
1800 to 1899 shows the street by gaslight; other times only tint it. A quantum shift splits the picture
so you can stay or cross, deeper simulations draw less and less of the street,
further consensus drift rearranges it, each observer sees it their own way,
each journey from home picks its own changes, its onto
address is shown above it, **rewind**
undoes the last change and **return home** rewinds all the way by itself, a simulation is entered through the set in the shop
window, and other observers see it their own way (a bat by echoes). The weather
(clear, rain, fog or winter snow) changes daily and is drawn over the picture;
`?weather=fog` tries one on. The street's
reality and finds are kept in the browser; the server only describes a reality
(`/api/scene`). To re-render the art, see
[tools/street-art](tools/street-art/README.md).

**Scene** — the place you are in: a picture of it as the current
reality has changed it (two moons, a flooded street, scan lines in a
simulation, the world as a bat would sense it), what is different here in
words, the ways on by ordinary travel, and a rift for every reality move, each
with a glimpse of what it would find. The map sits in the corner as a minimap.

**Walk** — the same place in 3D, to walk about. W A S D or the arrow keys walk
(shift hurries), dragging looks around, and clicking the ground walks you
there; on a phone, drag to look (the view swings the opposite way to your
finger, as if pushing the scene) and use the pad. Every place is its own kind, from its name and how
far it lies from home: the named places keep theirs (home and the city
centre are towns, with streets of houses, shops, pubs, offices, a museum,
library, church and community centre, squares and car parks; the station
its railway; the park its parkland; the abbey its ruins), and a place found
further out is what its name says (an undercroft a vaulted cellar, a culvert
brick tunnels, a wharf the waterside, a green parkland; sunken things lie
below ground, moss grows in forests). The land follows suit: a town barely swells between its
streets, parkland and meadows roll, a forest's floor rises and falls between
the trunks and the moor heaves into great hills, while the plaza, every
building, street and pond stays level. The further from home, the less built
up: towns near it, then parkland, meadows and farmland, then forbidding
forests, moors and marshes, and far out, more and more, caverns below.
The ways on stand round the
plaza as gates, with the steps back home beside them; the reality moves hang
as rifts hidden about the place's outskirts (down alleys, behind buildings,
among trees or ruins, somewhere else in each reality), each labelled with its
cost. Find one (game mode's beacon points the way, and a rift close by hums,
louder as you near it) and walk into it, or click it, to take it. Up close,
a rift is a window: through it you see this place as it is in the reality
it leads to (the flood, the ruins, the woods where it was never built),
from where you stand. ?quality=0 to 3 in the address pins the detail the
view draws at (0 finest; previews show at 0 and 1). Walls,
trees, lamp posts and people are solid, and a click walks you round them. Through a gate you arrive at
the next place by the gate back; through a rift the place changes around you,
and everything the scene notes describe is there in 3D, from the flood and the
two moons to a world that renders in wireframe. In another mathematics space
itself bends round you: the ground rises into a bowl, buildings corkscrew,
distances stretch or fold back, the world curves away like a small planet,
or rolls up into a cylinder so the street comes round over your head.

Each place is lived in: people stroll about the plaza (in hats in the 1800s,
under umbrellas in the rain), birds wheel overhead by day and bats flit round
the lamps at night, and clouds drift over. Every reality has its own weather,
the same each time you return: fair or cloudy, rain, mist (coal smoke in the
1800s) or, in winter, snow lying on the ground. And it sounds like somewhere:
wind and rain, birdsong by day and crickets at night, trains at the station,
hooves and carts in the 1800s, a tram's bell in the 1950s, the hum of the
machine inside a simulation, and your own footsteps, which sound of what you
walk on: grass, a forest's fallen leaves, marsh mud, paving, the stone floor
below ground, a splash through a pond or the flood, crunching snow, and wet
underfoot in the rain (deep in a simulation, a step now and then stutters).
Every short sound echoes as the place does: a little between buildings, round
and round down the well, ringing in the tunnels and for seconds in a cavern;
out in the open, not at all. All of it is made on the spot, and follows the
mute button.

Seeing as another creature, you are in its body too: a bee hovers at knee
height, buzzing; an eagle wheels ten metres up on slow wingbeats; an owl
flies silently, a bat flutters and clicks; a cat, a dog or a child sees
from lower down (the dog padding and panting), a spider from the ground,
skittering; a snake slithers with a hiss; a dolphin glides and whistles; a
machine clanks and whines; an alien drifts on a low drone. Each moves at
its own pace (bodies.js); below ground even an eagle keeps under the roof.

In game mode a beacon, a column of light, stands over the next step towards
your objective: the rift to take, or the gate on the way to the right place
(and when a rift needs a value, the observer or the time is filled in). It
turns green for the way home once the waypoint is reached, points from the
edge of the view when it is behind you, and each objective and the win are
celebrated. It is drawn
with [three.js](https://threejs.org) (`world/gl-three.js`): physically based
materials, the sky lighting the place, soft shadows from the sun, an HDR
picture with bloom round the sun, lit windows and the rifts, and soft shadows
in corners. Brick, stone, slate, grass, paving and wood are photo-scanned
surfaces (CC0, from Poly Haven; `make textures` re-bakes them) with real relief,
still coloured by each reality's palette. Until three.js has loaded (it comes in the background), or if it
fails, plain WebGL2 draws the same world (`world/gl.js`: sunlight and
shadows, fog, a sky with its moons), and a plain canvas where WebGL2 is
missing. A device that draws WebGL in software, without a GPU, keeps plain
WebGL, which three.js's HDR effects would stall. `?renderer=three`, `?renderer=gl` or
`?renderer=canvas` in the address picks one.
three.js is kept in the repository (`static/vendor/three/`), so there is
still no build step, and the server gzips it on the way out.
The light follows the reality's time: the hour and season set the sun (as in
Leeds), dusk turns the sky gold, and at night the stars come out, windows glow
and the street lamps light the paving; each era has its own haze, thickest in
the coal smoke of the 1800s. Walls are brick or stone, roofs slate, and water
ripples and mirrors what stands over it: the houses and rifts in a flooded
street, the trees in the park pond, the dusk sky in the river.

**Map** — the universe as a 3D graph, described below.

**Reading the map** — nodes and edges are colour-coded so it answers "where can
I go?" at a glance:

| Node colour | Meaning |
|---|---|
| 🟢 green | you are here |
| 🔵 blue | reachable now by ordinary `travel` — double-click to go |
| 🩷 pink | your reality in another quantum branch — double-click and the map runs the `shift` / `shift back` for you |
| ⚫ grey | exists, but no physical route from here (double-click still works if a chain of reality transitions reaches it) |
| ◌ dashed ghost | a reality that doesn't exist yet — one per forward transition, ringed around you; double-click to make it |

Reachability is computed on the backend (`navigation.ReachableFrom`) and exposed
per node, so the colouring reflects real routing rather than a client-side guess.

**Reality spheres** — translucent spheres show how realities nest: each
mathematical structure (teal) contains its bubble universes (purple), which
contain their Hubble volumes (amber, dashed). Each sphere is labelled with what it is
(e.g. `structure · M1`, `universe · U2`). Sibling spheres are pushed apart
sideways so they never overlap, however much you explore inside them.
Edges are **solid blue** for ordinary physical travel; every contextual
transition (quantum, Hubble volume, universe, simulation, consensus, observer, time,
structure) gets its own hue and dash pattern, keyed in the top-right legend. When
a transition lands, a colour-matched ripple radiates from your current location.

**Controls** — the map navigates like a space-sim galaxy map: an orbit camera
circles a focus point (the small reticle at the centre), and every control
moves either the focus or the camera around it. Movement speed scales with
zoom, so the same drag or keypress crosses the same share of the screen whether
you are looking at one street or thousands of realities.

| Input | Action |
|---|---|
| drag | orbit around the focus point |
| right-drag / middle-drag / Shift+drag | pan (grab the map and slide it) |
| scroll / pinch | zoom toward the cursor (no practical zoom-out limit) |
| click a node | select it and fly the focus to it (the inspector shows how to get there) |
| double-click a node / Enter | go to the selected node: travel there, or run whatever chain of reality transitions (and then travel) reaches it, one step at a time |
| double-click a ghost / Enter | make that forward move (`shift`, `hubble`, `drift`, `simulate`, `universe`, `mathematical`); the observe and time ghosts open a small picker first |
| M (or the "moves" button) | show / hide the ghost moves |
| one-finger drag (touch) | orbit |
| two-finger drag (touch) | pan |
| pinch (touch) | zoom about the point between your fingers |
| tap / double-tap (touch) | select / go there or make the ghost's move (same as click / double-click) |
| L (or the "log" button) | expand / collapse the log drawer |
| W A S D / arrow keys | move the focus across the map |
| R / F | rise toward base reality / sink into deeper realities |
| Q / E · Z / X | turn · tilt |
| + / − | zoom |
| C (or the off-screen green "you" arrow) | fly back to where you are |
| . | fit the whole map |
| / | search for a place by name or ID; Enter flies there |
| Shift (held) | move faster |

A faint grid on the focus point's layer gives a sense of motion over empty
space, and dashed drop-lines from the current, selected and hovered nodes show
how far above or below that layer they sit. To stay responsive as the map
grows, only nodes and edges on screen are drawn, edges are batched by style, and
only the nearest legible nodes get labels (zoom in to see more).

**Moving through reality on the map** — there is no panel of transition
buttons. Every forward transition is a dashed *ghost* node in a ring around
you, in that transition's colour, with its command and cost (`shift · 20`).
The ring is ordered by, and each tether points along, the direction that
reality will really appear in. Moves your energy can't cover are dimmed, and a
ghost disappears once its reality exists, because the real node then takes its
place. Every "back" command is just a double-click on the reality you came
from: the map works out the steps with `requiredTransition` and runs them as
ordinary commands, so they cost, animate and log exactly as if you had typed
them.

**Phones and tablets** — the map takes touch input (see the table above) and
the page itself never scrolls or zooms under your fingers. On a narrow screen
the header tightens up, the map keys fold away (the ? help carries the colour
key), and the touch hint and colour key fade out once you start using the map.
To try it from a phone, run `make web` on your computer and open
`http://<your computer's local IP>:8090` on the same Wi-Fi.

**Header and log** — the header holds the session and view actions (home, new
quest, save, reset map, moves, fit, find me). Under the map is a log drawer:
collapsed, it shows the latest response above the free-text command line;
expanded (L), it shows the whole log and can be resized by dragging its top edge.

**Reset map** discards every explored reality and returns you home on the
original built-in map — not to whatever was last saved — and that base map
replaces the saved one at the next save (or when the server stops).

**In Docker** (requires Docker):

```bash
make docker-run
# or directly:
docker compose -f deploy/cli/docker-compose.yml --project-directory . run --rm cli
```

The `data/` directory is mounted as a bind mount, so locations you create or travel to persist on the host between runs. To clean up any dangling containers or anonymous volumes:

```bash
make docker-clean
```

Validate the saved universe graph at any time:

```bash
make validate-locations
```

Environment variables can be set in `.env` (copy `.env.example` to get started) or overridden inline:

| Variable | Default | Description |
|---|---|---|
| `ONTO_DATA_FILE` | `data/locations.json` | Path to the universe JSON file |
| `ONTO_START_LOCATION` | `home` | Location ID the app starts at |
| `ONTO_WEB_ADDR` | `:8090` | Listen address for the browser Reality Map (`make web`) |
| `ONTO_WEB_PASSWORD` | unset | Password the browser version asks for (any username). Unset means open, which is fine for local play |
| `ONTO_REQUIRE_PASSWORD` | unset | When on (`fly.toml` sets it), the browser version refuses to start without `ONTO_WEB_PASSWORD` |
| `ONTO_MAX_LOCATIONS` | `3000` | Browser version: once the map has this many places, moves are refused until *reset map* (keeps a long session, or a script, from exhausting the server) |
| `ONTO_GAME` | `1` (on) | [Game mode](#game-mode) toggle; set to `0`/`false`/`off` to disable energy and objective |
| `ONTO_ENERGY_MAX` | unset | Energy pool cap when game mode is on. Unset, the pool is set by your rank while moves are to be learned (200 to start), or 1000 with `ONTO_UNLOCK_ALL`; a positive value fixes it instead (`ONTO_BUDGET` is a legacy fallback) |
| `ONTO_REGEN` | `5` | Flat energy refund per successful move when game mode is on |
| `ONTO_QUEST` | unset | Fixed quest chain: comma-separated onto addresses, reached in order (overrides `ONTO_OBJECTIVES`) |
| `ONTO_OBJECTIVES` | unset | Objective pool: comma-separated onto addresses; each game (and each `quest` / "new quest") draws a random 2–4 objective chain from it |
| `ONTO_BESTS_FILE` | `bests.json` beside `ONTO_DATA_FILE` | Where personal bests on the daily expeditions are kept |
| `ONTO_UNLOCKS_FILE` | `unlocks.json` beside `ONTO_DATA_FILE` | Where the reality moves you have learned are kept |
| `ONTO_WALLET_FILE` | `wallet.json` beside `ONTO_DATA_FILE` | Where your credit, the pool bought and permits are kept |
| `ONTO_UNLOCK_ALL` | unset | When on, every reality move is known from the start (nothing to learn) |
| `ONTO_JOURNAL_FILE` | `journal.json` beside `ONTO_DATA_FILE` | Where the field journal and achievements are kept |
| `ONTO_DB_FILE` | `onto.db` beside `ONTO_DATA_FILE` | Browser version: the SQLite database each player's game, map, bests, learned moves and journal are kept in |
| `ONTO_SHARED_GAME` | unset | Browser version: when on, every visitor shares one game kept in the files above (the old behaviour) instead of each having their own |
| `ONTO_NEW_PLAYERS_PER_HOUR` | `20` | Browser version: how many new travellers one address may start in an hour |

With neither quest variable set you play [expeditions](#game-mode): each game
starts on the day's expedition, and `quest` / "new quest" sets out on a random
one. `.env.example` sets `ONTO_OBJECTIVES`, so copying it switches you to random
quests of coordinates from that pool instead.

```bash
ONTO_START_LOCATION=station make docker-run
```

**Running tests:**

```bash
make test
```

`make test` runs the Go tests and the front-end JS unit tests. The browser smoke
test loads the map in headless Chromium against a freshly started server and
plays a couple of moves (needs Node.js; the first run installs Playwright and
its browser):

```bash
make test-e2e
```

The front end's JavaScript is linted with ESLint, and the files marked
`// @ts-check` are type-checked by TypeScript against their types and doc
comments (needs Node.js; installs both the first time):

```bash
make lint-js
```

**Regenerating mocks** (after changing a domain interface):

```bash
make mocks
```

**Continuous Integration & Tagging:**

Every pull request and push to `main` runs, via GitHub Actions: the Go tests, the front-end JS tests, a browser smoke test, linting (Go, and the front end's JavaScript with ESLint and TypeScript), a validation of a freshly explored and saved universe, and a build of the deployable Docker image. Jobs get a read-only token, actions are pinned to commit SHAs (kept current by Dependabot), and a deploy only follows a green run on `main`. Upon success on `main`, semantic version tags (`vX.Y.Z`) are automatically generated and pushed based on [Conventional Commit](https://www.conventionalcommits.org/) messages: `BREAKING CHANGE` triggers a major bump, `feat:` triggers a minor bump, and `fix:` triggers a patch bump. Other commits use the configured patch fallback.

## Core idea

The long-term idea is simple: whether you are walking to a station, shifting to a different quantum branch, entering a simulation, or moving between imagined worlds, the interface should feel like the same operation: routing through a graph of possible locations.

This project begins small, but it is designed to grow into a reality navigator rather than a traditional filesystem or command-line tool.

## Vision

Instead of treating reality as a single fixed map, Onto models existence as a coordinate system with nested and orthogonal axes. At the foundation: **which exclusive universe you inhabit** (the strict Tegmark hierarchy), and woven through it: **how you exist within that universe** (orthogonal dimensions of branching and perception).

---

### Part 1 — Which universe? The strict Tegmark hierarchy

The Tegmark hierarchy is exclusively nested: you belong to exactly one mathematical structure, and within it, one bubble universe, and within that, you navigate two orthogonal dimensions of location (space and quantum branch). Moving up this hierarchy is extremely expensive because it means leaving your entire universe.

```
Level IV: Mathematical structures (most exotic)
    ↓ contains
Level II: Bubble universes (different physical constants)
    ↓ contains
Level I + Level III: Spatial regions with quantum branching (same physics, different locations and outcomes)
```

**The key insight:** Level III (quantum branches) is not a separate level in the hierarchy above Level I. Instead, Level III and Level I are **orthogonal dimensions of the same universe**. Every location in space (Level I) has quantum branches threading through it (Level III). You do not move to "Level III space" — rather, you shift to a different quantum branch *at your current location*.

#### Spatial regions _(Tegmark Level I)_
**Level I is infinite Hubble volumes, and every one of them is another universe** — not in the Level II sense of different physics, but in the plainest sense: each is a whole observable-universe-sized region (radius ~4.6×10²⁶ m) of *our* space, running the *same* physical laws, constants, and particle types, but holding a different arrangement of matter and therefore a different history. Space is (effectively) infinite, but the ways a finite volume of particles can be arranged are not (a Hubble volume holds ~10¹¹⁸ particles), so by the pigeonhole principle every arrangement recurs somewhere: past roughly 10^(10^29) metres sits an identical copy of you; past roughly 10^(10^115) metres sits an identical copy of the entire observable universe. Every distance short of that holds a *near*-match — including copies of Earth where a war was lost instead of won, or a coin landed the other way. Onto addresses *which* Hubble volume you occupy on the [Hubble volume](#hubble-volume) axis.

This is all still ordinary space, just unreachably far away: the other Hubble volumes lie beyond our cosmic horizon, so in reality nothing from here can ever reach them. Local travel (walking, driving, flying) works within reach of a physical mode, and no engine we model — not even `warp` — can cross the full distance, which is why the game grants the trip as its own move, `hubble`.

#### Bubble universes _(Tegmark Level II)_
Other universes produced by the same inflationary process as ours, but with different physical constants — a different speed of light, different fundamental forces. Not quantum branches; entirely separate bubbles. Each bubble has its own Level I spatial structure, and quantum branches (Level III) thread through all of it. A `universe` shift moves between bubbles; `universe back` returns to the previous one. (Very expensive — see the [contextual transition reference](#contextual-transition-reference) for exact costs.)

#### Quantum branches _(Tegmark Level III — orthogonal to Level I, not hierarchically above it)_
Every quantum event that could have gone differently spawns a parallel branch — the many-worlds interpretation. **Level III branches exist within the same physical universe as Level I regions.** You can occupy the same spatial location (Level I) in different quantum branches (Level III), each with a different history of outcomes. Physics identical, branching trajectories from quantum decisions. `shift` steps into an adjacent branch; `shift back` returns.

#### Mathematical structures _(Tegmark Level IV)_
Every self-consistent mathematical structure exists as its own reality. Different numbers of spatial dimensions, different rules of logic, laws of nature unrecognisable from ours. Each structure contains all its bubbles and all their Level I regions and Level III branches. Crossing here is not a physical journey; it is a transition into a fundamentally different formal system. `mathematical` moves forward into the next mathematical structure; `mathematical back` returns. This is the most expensive implemented transition — see the [contextual transition reference](#contextual-transition-reference).

---

### Part 2 — How you exist within that universe (orthogonal branching and perception axes)

You have identified your bubble and mathematical structure (Tegmark II and IV). Within that bubble's Level I universe, you occupy:
- A location in space (Level I)
- A quantum branch (Level III)

On top of these, four more independent dimensions allow you to navigate *how* you exist:

#### Hubble volume
Which of Tegmark Level I's Hubble volumes you are in. **This is not a different kind of reality, and it is not an alternate timeline**: every Hubble volume is a real, observable-universe-sized region of *our own* space, with the same physics but different initial conditions, so its matter is arranged differently and its history has always run differently. Nothing branches off our history to make it; it has been out there all along. Far enough away, some of them contain a place with your local geography (same Earth, same city) where events went another way — a war, a technology, a civilisation. `hubble` takes you to the same place in the next, more distant Hubble volume (`Local` is ours, then `H1`, `H2`, …); `hubble back` returns. They lie beyond our cosmic horizon, so in reality they are unreachable and no amount of speed would get you there — even `warp` would still be crossing every metre of intervening space. The game simply grants the trip as one move. Multiple Hubble volumes can exist within a single quantum branch, since Level I regions and Level III branches are orthogonal.

#### Time
Every universe has a temporal dimension. Navigating to a different point in time within the same location, branch, and Hubble volume — past or future — is cheaper than most transitions, and costs the same flat amount however far you go.

#### Simulation depth
If a reality can be computed, it can be nested. Simulation depth tracks whether you are in base reality or inside a computed world running on top of it. A simulated reality contains its own complete universe: its own Level I spatial regions, Level III quantum branches, and all the branching/temporal axes within. `simulate` enters one layer deeper; `simulate back` exits one layer toward base reality — and it is deliberately harder to leave than to enter (see the [contextual transition reference](#contextual-transition-reference)).

#### Observer (umwelt)
Reality is never perceived directly — it is filtered through the senses and cognition of an observer. Two observers in the same location, same quantum branch, same Hubble volume, same time, same simulation depth can inhabit entirely different experienced worlds. A bat, a human, and an AI standing in the same room share the same full coordinate but different umwelts. An observer shift changes whose perceptual frame you occupy. Cost: low, and `observe back` returns you just as cheaply.

#### Consensus divergence
Reality exists on a spectrum between collective consensus (everyone agrees on the rules) and individual divergence (your world operates by different rules). Consensus divergence tracks whether you are in the shared consensus reality (0) or inside a state where the rules are different (1+): dreams, delusions, hallucinations, altered consciousness, psychosis, fiction, mythology, fantasy. These are not simulated (not computational) and not merely perceptual (the rules themselves change, not just what you sense). A delusion is as real-to-you as waking reality is, but it's divergent from consensus. Dreams follow dream-logic. Hallucinations are sensory divergences. Altered states (meditation, intoxication) change how causality itself works. `drift` enters a divergent state; `align` returns to consensus. Cost: low, but dangerous—deeper divergences make consensus reality harder to access. Nesting possible: dream within a hallucination, psychotic episode within a dream, story within a delusion. **Note:** Consensus divergence applies only to observers with subjective experience. Non-conscious entities (rocks, algorithms without experience) remain at consensus=0 by definition—they have no inner world to diverge.

---

### How it all hangs together

**Your address has three layers:**

1. **Exclusive hierarchy** (you occupy exactly one position):
   - Which mathematical structure (Level IV)?
   - Which bubble universe (Level II)?
   - These determine your fundamental physics.

2. **Universe coordinates** (two orthogonal dimensions of the same universe):
   - Which spatial region (Level I)?
   - Which quantum branch within that region (Level III)?
   - These determine your *where* and *which outcome*.

3. **Experience overlays** (five independent axes you navigate within your universe):
   - Which Level I **Hubble volume** (an observable-universe-sized region of our own space, with the same physics but a different history)?
   - Which time (temporal position)?
   - Which simulation depth (base or nested, computational)?
   - Which consensus divergence (consensus reality or divergent state)?
   - Which observer (perceptual frame)?

**How they interact:**

- **Levels IV and II are permanent anchors.** Moving between them is expensive and rare. Once you commit to a bubble universe, you stay within it unless you pay the extreme cost.

- **Level I and Level III are orthogonal coordinates of the same space.** Shifting quantum branches doesn't move you physically; moving physically doesn't change your quantum branch. A "position" requires both: "Earth, Quantum branch Q3" is different from "Earth, Quantum branch Q1," but both are still Earth.

- **Hubble volume, Time, Simulation, Consensus divergence, and Observer are independent overlays.** You can:
  - Shift quantum branches without changing your Hubble volume
  - Move to a different Hubble volume (a Level I region sharing your local geography but not your history) without changing your quantum branch
  - Move through time without leaving your Hubble volume
  - Enter a simulation while staying in the same branch, location, and Hubble volume (the simulation contains its own nested Level I/III structure)
  - Drift into a divergent state (dream, delusion, hallucination, psychosis) without leaving your simulation, location, or Hubble volume (you can dream while awake, hallucinate while in a simulation, be delusional within a dream)
  - Change observer without any physical or temporal movement

- **Local coordinates (galaxy, planet, city, location) are always nested within your current Level I region**, regardless of which quantum branch, Hubble volume, time, or simulation depth you occupy.

**Cost hierarchy (cheapest to most expensive):**
- **Cheapest**: physical travel — walking/driving within one region (1–2 σ)
- **Very cheap**: observer shifts — changing perceptual perspective (2 σ), imagination transitions — entering/exiting dreams, stories (5 σ)
- **Low**: simulation boundary crossings (10 σ in / 50 σ out), quantum shifts — Level III branches (20 σ)
- **Moderate**: time travel (100 σ)
- **High**: Hubble-volume moves — to the same place in a distant region of our universe with a different history (800 σ)
- **Very expensive**: universe shifts — Level II bubbles (5000 σ)
- **Extreme**: mathematical structure transitions — Level IV (50000 σ)

**Why this model works:**

The design unifies all navigation under a single principle: *routing through a graph*. Whether you're walking to a store, shifting to a different quantum outcome, travelling to a distant Hubble volume, or entering a simulation, the CLI treats it as the same operation: move from coordinate A to coordinate B. The difference is the edge type (physical, quantum, temporal, etc.) and its cost.

---

### Coordinate diagram

Here's the complete coordinate space visualized:

```
═══════════════════════════════════════════════════════════════════════════════
                    THE TEGMARK HIERARCHY (Exclusive)
═══════════════════════════════════════════════════════════════════════════════

                        ┌──────────────────────┐
                        │  Level IV: Which     │
                        │  Mathematical        │
                        │  Structure?          │
                        │  (extreme cost)      │
                        └──────────┬───────────┘
                                   │
                        ┌──────────┴───────────┐
                        │  Level II: Which     │
                        │  Bubble Universe?    │
                        │  (very high cost)    │
                        └──────────┬───────────┘
                                   │
    ═══════════════════════════════╩══════════════════════════════════════════════

          AT THIS POINT, YOU ARE IN A SPECIFIC UNIVERSE.
    YOU MUST NOW LOCATE YOURSELF IN TWO ORTHOGONAL DIMENSIONS:

    ┌─────────────────────────────────┬──────────────────────────────────┐
    │   Level I: Which Spatial Region?│ Level III: Which Quantum Branch? │
    │   (within that universe)         │ (within that location)           │
    │   e.g., "Earth"                 │ e.g., "Q3" (Schrödinger branch) │
    │                                 │                                  │
    │   Galaxy → System → Planet       │ Outcome of quantum branching     │
    │   (local hierarchy below)        │ at this location and time        │
    └─────────────────────────────────┴──────────────────────────────────┘
                         ⊕ (orthogonal to each other)

    ═══════════════════════════════════╦═════════════════════════════════════════

          NOW, LAYER THESE FIVE INDEPENDENT EXPERIENCE AXES:

         ┌──────────────┬──────────────┬─────────────┬──────────────┬────────────────┐
         │ Hubble volume│  Time        │  Simulation │ Consensus    │  Observer      │
         │ Which region?│  When?       │  Depth?     │ Divergence?  │  Whose eyes?   │
         │  (cost 800)  │  (cost 100)  │  (cost low) │  (cost low)  │  (cost low)    │
         │              │              │             │              │                │
         │  H1, H2, H3  │  timestamp   │  0, 1, 2... │  0, 1, 2...  │  human, bat,   │
         │  (regions)   │  (position)  │  (nesting)  │  (consensus  │  ai, ...       │
         │              │              │             │   to dream)  │                │
         └──────────────┴──────────────┴─────────────┴──────────────┴────────────────┘
              ⊕            ⊕               ⊕              ⊕              ⊕
         (all orthogonal, mix and match independently)

═══════════════════════════════════════════════════════════════════════════════

EXAMPLE COMPLETE COORDINATES:

  [MathA / BubbleX / Earth / Q3 / H2 / 2025-08-06 / sim=0 / cons=0 / human]
  "Earth in MathStructure A's Bubble X, quantum branch Q3, distant Hubble volume H2,
   August 6th 2025, base reality, consensus reality, perceived through human senses"

  [MathA / BubbleX / Earth / Q3 / H2 / 2025-08-06 / sim=0 / cons=1 / human]
  "Same location and timestamp, but in a DREAM (cons=1): the rules of waking physics
   don't apply. Flying is possible, physics bends, dream-logic governs."

  [MathA / BubbleX / Earth / Q3 / H2 / 2025-08-06 / sim=0 / cons=2 / human]
  "Same location and timestamp, but in PSYCHOSIS or SEVERE DELUSION (cons=2): the
   world is fundamentally distorted. Walls may breathe, thoughts seem external,
   causality is broken. More divergent from consensus than a dream."

  [MathA / BubbleX / Earth / Q3 / H2 / 2025-08-06 / sim=0 / cons=1-halluc / human]
  "Consensus divergence through HALLUCINATION: you're still in consensus reality
   (cons=1) but experiencing sensory events no one else perceives. You see things
   that aren't there, but the world's rules are still normal."

  [MathA / BubbleX / Earth / Q1 / H2 / 2024-01-01 / sim=1 / cons=2 / human]
  "Nested divergences: inside a simulation (sim=1), in a psychotic episode (cons=2),
   in a different quantum branch and Hubble volume. Dream-logic stacks on simulation-logic."

═══════════════════════════════════════════════════════════════════════════════

LOCAL COORDINATES (nested within Level I region)

                        Your current region (e.g., "Earth")
                                   │
                    ┌──────────────┼──────────────┐
                    │              │              │
                 Galaxy A       Galaxy B       Galaxy C
                    │
                 System 1
                    │
                 Planet 1
                    │
          ┌─────────┼─────────┐
          │         │         │
       Country1  Country2  Country3
          │
        Region A
          │
        City 1
          │
      Location: Home
           ↓
      `[Earth/Country/Region/City/Home] >` (appears in CLI prompt)

═══════════════════════════════════════════════════════════════════════════════
```

**Reading this diagram:**

- The **top box** (Level IV → Level II) is the exclusive hierarchy: you pick a mathematical structure and a bubble universe, and you stay there.

- **Level I ⊕ Level III** are orthogonal: "Earth in Q3" is different from "Earth in Q1," but both are Earth. Shifting branches doesn't move you spatially.

- **The five experience axes** (Hubble volume, Time, Simulation, Consensus divergence, Observer) can all change independently. You can be at the same location in multiple different combinations of these. Consensus divergence is particularly flexible: you can dream while physically awake, hallucinate within a simulation, fall into psychosis in a distant Hubble volume, or stack divergences (a delusion within a dream).

- **The Hubble-volume axis is Level I, abstracted — and still just distance.** H1, H2, H3 aren't branches — they're labels for distinct, real Level I regions that happen to share your local geography. Level I is (effectively) infinite, and the pigeonhole principle guarantees every variation already exists somewhere out there — identical copies of you within ~10^(10^29) m, identical copies of the whole observable universe within ~10^(10^115) m. `hubble` is shorthand for reaching one of the nearer, near-identical regions; it's grouped with the exotic transitions only because no physical journey could ever get there, not because it's a different kind of reality.

- **The local hierarchy** (Galaxy → Location) exists entirely within your Level I region and is the same across all quantum branches, Hubble volumes, and observer perspectives (only your perception changes).

## Coordinate model

The full position vector is implemented as `universe.CoordinateVO` in `internal/domain/universe/coordinate.go`:

```go
type CoordinateVO struct {
    Meta        string
    Mathematics string
    Universe    string
    HubbleVolume string
    Quantum     string
    Simulation  int
    Consensus   int
    Galaxy      string
    System      string
    Planet      string
    Country     string
    Region      string
    City        string
    Location    string
    Observer    string
    Time        time.Time
}
```

The current implementation navigates the physical layers (planet through location), quantum, Hubble volume (Tegmark Level I), consensus, observer, simulation, universe (Tegmark Level II), and mathematical-structure (Tegmark Level IV) axes. The `HubbleVolume` field is which of Level I's infinitely many observable-universe-sized regions (same physics, different history) you occupy — `Local` for ours, then `H1`, `H2`, … — changed by `hubble`.

### Two kinds of movement: physical travel vs. contextual transitions

Every move in Onto is an edge in the same graph, but those edges come in exactly two families — and **everything except physical travel is contextual**:

- **Physical travel** — the `travel` command (and the final leg of `home`). This is the *only* kind of movement that is **not** contextual. It moves you around the *local hierarchy* (galaxy → system → planet → country → region → city → location) **without changing any reality axis**. You stay in the same quantum branch, Hubble volume, simulation depth, consensus level, universe, structure, and observer. These physical edges are the only ones `travel` is allowed to cross.

- **Contextual transitions** — *everything else, except time*. A contextual transition changes exactly one **non-spatial reality axis** while keeping your physical location fixed: it changes your *context*, not your whereabouts. This one label covers the whole range, from the cheap experience overlays right up to the exotic Tegmark levels: quantum branch (`shift`, Tegmark III), Hubble volume (`hubble`, Tegmark I), consensus divergence (`drift` / `align`), simulation depth (`simulate`), observer / umwelt (`observe`), bubble universe (`universe`, Tegmark II), and mathematical structure (`mathematical`, Tegmark IV). Their exact costs are in the reference table below. Time (`time`) is not contextual: it moves you to a temporal location the way `travel` moves you to a physical one, and time moves do not stack.

So to answer the obvious question directly: **yes** — changing your Tegmark bubble universe or mathematical structure is contextual, and so are observer, Hubble-volume, simulation, and consensus shifts. They all share the same machinery. Physical `travel` is the one thing that is *not* contextual.

**The Hubble volume is the one exception worth calling out.** Quantum, universe, and mathematical-structure shifts are contextual for a *conceptual* reason — they are not journeys through space at all (a different outcome, a different physics, a different formal system). A Hubble-volume move is contextual only for a *practical* reason: the destination is a real, distant region of our own space, but it lies beyond our cosmic horizon, so no physical journey — not even `warp` — could ever arrive. In reality it is unreachable; the game grants it as a dedicated move, `hubble`, rather than pretending it is a very long `travel`. The destination is not a different kind of reality.

"Contextual" is simply shorthand for "changes a reality-context axis, not a physical one." Whenever you make a contextual transition, Onto materializes coordinate-matched copies of every physical location reachable from where you stand, so ordinary local `travel` — and the route back — keeps working inside the new context.

#### How the two kinds are the same

- Both are ordinary graph edges with a cost; routing treats them identically — move from coordinate A to coordinate B.
- Both leave every axis they *don't* touch untouched.
- Both are reversible: physical travel by walking back, contextual transitions via a paired return edge (`shift back`, `universe back`, `align`, and so on).

#### How they differ

- Physical travel changes only the local hierarchy; a contextual transition changes only its single reality axis and never your local position.
- The two families never mix within one move: `travel` refuses any route that would cross a contextual edge, and each contextual command only ever crosses its own axis.
- Only contextual transitions rematerialize a coordinate-matched physical map in the destination context.

#### Contextual transition reference

Contextual transitions **stack**: each one changes only its own axis and preserves every other active context. That is what lets you be, for example, in a distant Hubble volume, inside a nested simulation, and viewed through a non-default observer all at once — nothing gets reset until you explicitly unwind it. Time moves do not stack: each `time` move simply re-anchors you at the new temporal location.

| Transition | Command (forward / back) | Axis changed | Cost (forward / reverse) |
|---|---|---|---|
| Observer shift | `observe <observer>` / `observe back` | Observer (umwelt) | 2 / 2 |
| Consensus drift | `drift` / `align` | Consensus divergence | 5 / 5 |
| Simulation entry | `simulate` / `simulate back` | Simulation depth | 10 / 50 |
| Quantum shift | `shift` / `shift back` | Quantum branch (Tegmark III) | 20 / 20 |
| Time travel | `time <RFC3339>` | Time (temporal location, does not stack) | 100 |
| Hubble-volume move | `hubble` / `hubble back` | Hubble volume (Tegmark I — the same place in a different, distant Level I region of our own universe) | 800 / 800 |
| Universe shift | `universe` / `universe back` | Bubble universe (Tegmark II) | 5000 / 5000 |
| Mathematical shift | `mathematical` / `mathematical back` | Mathematical structure (Tegmark IV) | 50000 / 50000 |

Every transition above preserves all other axes and resets nothing on its own —
simulation entry is the only one whose reverse costs more than its forward
(harder to leave than to enter). `home` is the explicit unwind operation: it
returns consensus, simulation, Hubble-volume, quantum, universe, and
mathematical-structure axes to their base levels and restores the default
observer before travelling physically back to the start location. A temporal
displacement is not part of the unwind stack: `home` reaches across time the
same way it crosses any other distance, via the graph route home.

## Example CLI experience

The prompt reflects your current position, including non-default quantum, Hubble-volume, and consensus levels:

```text
[Leeds/Home] >
[Q1/Leeds/Station] >
[H2/Q1/Leeds/Station] >
[cons:1/Leeds/Station] >
```

Current commands:

```text
where                  Show your current reality coordinate and cumulative journey cost
look                   Describe your current location
ls                     List connected locations and available transitions
route <destination>    Plan a route without moving
travel <destination>   Move to a destination (physical edges only)
home                   Show the route home and estimated cost, then confirm before executing
shift                  Move to the next quantum branch (cost 20)
shift back             Return to the previous quantum branch
hubble                 Travel to the same place in the next, more distant Hubble volume (cost 800)
hubble back            Return to the previous Hubble volume
universe               Shift forward to the next bubble universe (cost 5000)
universe back          Return to the previous bubble universe
mathematical           Shift forward to the next mathematical structure (cost 50000)
mathematical back      Return to the previous mathematical structure
simulate               Enter the next nested simulation layer (cost 10)
simulate back          Exit one simulation layer toward base reality (cost 50)
drift                  Enter the next consensus divergence (cost 5)
align                  Return one level toward shared consensus (cost 5)
observe <observer>     Change observer perspective (cost 2)
observe back           Return to the previous observer perspective (cost 2)
time <RFC3339>         Move to a temporal location (cost 100, does not stack)
save                   Persist the current universe graph to disk
quest                  Roll a new random quest (needs ONTO_OBJECTIVES)
<number>               Take the corresponding numbered possible journey
cost                   Show travel cost information
help                   List all commands
exit                   Leave the CLI
```

## Game mode

The explorer can run as a small game. When enabled (the default for both `cmd/cli` and `cmd/web`), two rules apply on top of ordinary navigation:

- **Energy.** You start with a regenerating energy pool (cap `1000`, regen `5/move` by default). Every move spends its cost against current energy — physical travel costs the sum of its edges, and each contextual transition costs the amount shown in the [contextual transition reference](#contextual-transition-reference) (e.g. `shift` 20, `hubble` 800) — then refills the flat regen amount (capped at max). Cheap moves are sustainable while expensive ones require saving, rewarding patient routing. A move you cannot afford is **refused and spends nothing**, so the session is never left half-moved. The most expensive transitions (`universe`, `mathematical`) are out of immediate reach, so energy is felt.
- **Expedition.** By default the objective is an **expedition**: two or three **artefacts** to recover (the brass key, a jar of bottled starlight, a compass that points home…), each lying in some place in some reality. Where is a **clue**: what that reality is like, not its address ("Recover a stone that hums from the Park — “Every clock runs a minute fast.”"), a change that reality shows and its neighbours don't. Work out which reality fits from the scene notes, the rifts' glimpses of what lies beyond them and what you see through them; there is no beacon until you arrive anywhere in the right reality, which solves the clue, and then the beacon takes you to the place (`hint` gives the reality away, for 25). Get there, *find* it, and carry it home before setting out for the next; the last one home wins. Arriving is not enough: in the walk view the artefact lies hidden about the place (as the rifts do, in the same spot each time), on a stone plinth, glinting, and chiming louder as you near it; walk up to it to take it (`take`). Elsewhere, `search` finds it, for 30 — so finding it yourself is how you play at par. The **daily expedition** (`daily`, or the header's *today* button) is the same for everyone that day, seeded by the date, and sets out from home with full energy; each game starts on it. Your best result each day (most stars, then lowest cost) is kept as a **personal best**, shown on the objective badge and listed by `bests`. `quest` (*new quest*) sets out on a random expedition instead.
- **Moves to learn, and ranks.** You start knowing ordinary travel and the two cheapest moves, `observe` and `drift`. The others are learned by exploring, cheapest first (`simulate`, then `shift`, `time`, `hubble`, `universe` and `mathematical`), each by finding a **shard** of its rift: a crystal in the rift's colour hidden about some place in a reality the moves you know reach, given as a clue. Walk up to it (or `take` / `search` it) and you know the move for good. Until then its rifts are sealed, grey and unlit; trying one says where its shard lies. Each move learned raises your **rank**, and your energy pool with it (filled on the spot), enough for the dearer realities the move opens: Wanderer 200, Diver 300, Brancher 600, Chrononaut 1,000, Voyager 2,500, Cosmonaut 12,000, Geometer 120,000. The rank heads the energy chip. `moves` lists what you know, your rank and where the next shard lies. Expeditions only send you where your moves reach. `game off` frees every move.
- **Advantages and trials.** Each rank also gives one more energy back on every move and reality debt that builds 8% slower, both adding up as you rise; and each has a **trial** (`trial`), a fixed expedition, the same for everyone of that rank, into the realities its newest move opens (two artefacts, or one for the Hubble volume, universe and mathematical crossings), said plainly rather than in clues. Passing it proves the rank: a title for your journal ("Diver proven") and 40 credit a rank. In the browser, gaining a rank or proving it is marked with a ceremony.
- **Harder realities.** The dearest realities are the hardest to be in: a simulation two or more layers deep glitches (each move made in it drains 4 more energy for each layer past the first), another universe has other physics (reality debt builds twice as fast), and another mathematics barely holds you (no energy comes back, each move drains 25 more, debt builds three times as fast). The strain is said on arrival and drains energy, not the score. A collapsing reality also takes 10 seconds longer to come apart at each rank (two minutes for a Geometer).
- **Credit.** You earn credit by winning expeditions (10 a star, twice that on the daily), by new photographs (their page's points), and for each achievement (25) and move learned (20); the credit chip shows it. `buy pool` spends it on an energy pool a quarter larger than your rank gives, up to four times (25, 100, 225, 400 credit), and the two dearest crossings need a **permit** on top of knowing the move: `buy permit universe` (300) and `buy permit mathematical` (1,500). `credit` says what you have and what it buys. There is no credit with every move known from the start (`ONTO_UNLOCK_ALL`) or with the game off.
- **Snares.** About one reality in seven holds a trap, sprung the first time you arrive: an *observer lock* (a creature's senses close round yours; walk somewhere else, then `observe back`), a *time eddy* (no rift opens until you've made three journeys from place to place), *consensus collapse* (any rift you take drifts you a level further from consensus too) or a *σ leak* (debt jumps by 15 and builds three times as fast). None lies on the way to an objective or the next shard, so they catch the wrong turns made while working out a clue, and `home` always gets you out.
- **Collapsing realities.** About one reality in ten is unstable: as you arrive it starts coming apart, its rifts closing one by one over a minute of real time (the furthest-reaching first, the ways back last). Get out by one still open, or go home; still there at the end and it throws you home, dropping what you carried. The walk view counts down, darkens the closed rifts and makes the ground shake.
- **Your other selves.** About one far reality in five (two or more levels from home) holds another you, standing about the place. Walk up to them (or `talk`) and they help, once a game: telling you which way the reality you're after lies, giving you energy, steadying you against reality debt, or warning you off a rift that leads into a snare or a collapse.
- **Field journal.** Every change a reality shows is an oddity to photograph: `photograph` (or the walk view's 📷 camera, or P) notes those where you stand in a journal kept between games, a page for the realities each move reaches. Rarer finds score more (1 for a quantum branch's, up to 20 for another mathematics'), each page earns a title at a few photographs (Branch-walker, Many-eyed, Glitch-hunter…), and the camera pulses while something here isn't in it yet. `journal` reads it back, with your **achievements**: Shutterbug, Pathfinder (every move learned), Slipped the snare, Perfect day (three stars on a daily), Deep diver, Thrown out.
- **Reality debt.** The further you are from home, the faster reality grows tired of you. Every move that doesn't head home adds 4 to your **debt** for each level of reality you are away from base (half as much again while carrying an artefact); moves back toward home add nothing, and reaching home pays it all off. Past 50 the reality is *unsettled*: no energy comes back. Past 75 it is *slipping*: every move costs 10 more. At 100 it throws you home (charging you the trip), and anything you were carrying falls back where you found it. A direct route stays well clear; wandering deep in other realities does not. `where` shows it, the header has a debt bar, and the walk view darkens and wavers at the edges as it builds.
- **Objective (fixed or pooled quests).** With `ONTO_QUEST` or `ONTO_OBJECTIVES` set, you are given a **quest chain**: an ordered list of target coordinates, each completed as its own **round trip** (`game on` in an app started without game settings uses a two-waypoint chain: the second quantum branch of home, `Q2`, then one simulation layer deep, `sim:1`). You reach the current waypoint, then return home to complete that objective before the next begins. Reaching a waypoint announces the return-home step ("Objective reached — now return home to complete it."); returning home banks it and names the next ("Objective 1 of 2 complete — next: reach …"); the last return home, once every objective is done, announces "You win!". A single-objective quest is just a chain of length one.
- **Rating.** Each quest has a **par** — the optimal cost, summed over every objective's round trip out and back (for an expedition, the walk out to each artefact's place and reality and back, finding each by looking rather than searching; `140` for the `Q2`, `sim:1` chain: two `shift`s out and two back, then `simulate` in and out). On winning you earn a **1–3 star efficiency rating**: three stars for finishing at or under par, two within twice par, and one for any slower win. Par is shown from the start so you know the score to beat.

`where` shows your **energy remaining** (with regen rate), the **objective checklist** (each objective ticked once completed, with the current one marked as reached while you head home), your progress and **par** (plus your rating once won) at every step, and the browser HUD shows an energy chip (red when depleted) and an objective badge (per-objective progress `N/M`: reach the current waypoint → return home to complete it → won, with par and your star rating on the win).

Returning home is **always allowed**, even when the walk home costs more than energy covers — an over-energy return completes rather than stranding you, and remaining energy simply reports as empty (`0`) rather than going negative.

To explore or test without the energy limit getting in the way, `game off` (or the 🎮 button in the browser header) lifts the limit and drops the objective, keeping your position and map; `game on` starts a fresh game from where you are, with a full energy pool and a new quest. The choice lasts until you change it or the app restarts, and a map reset keeps it.

Game mode is off when no energy pool is set (a cap of `0` means unlimited spending and no objective), which is how the delivery-layer tests exercise navigation without the game rules.

## Current status

The app is functional. It includes:

- a command entrypoint in `cmd/cli` (plain REPL) and a browser-based Reality Map in `cmd/web` (interactive 3D graph with reachability colouring and per-transition edge styles — see [Reality Map (browser)](#reality-map-browser))
- the full command set listed under [Example CLI experience](#example-cli-experience)
- BFS-based graph routing across locations with travel modes (walk, rail, etc.)
- contextual navigation along all seven non-physical reality axes — quantum (`shift`), Hubble volume (`hubble`), bubble universe (`universe`), mathematical structure (`mathematical`), simulation depth (`simulate`), consensus divergence (`drift` / `align`) and observer (`observe`) — each with a paired reverse, plus time travel (`time <RFC3339>`), which moves you to a temporal location like `travel` moves you to a place and has no `back`; see the [contextual transition reference](#contextual-transition-reference) for costs and behaviour
- each contextual transition creates coordinate-matched physical locations and return edges, so local travel and returning remain available throughout a branch
- `travel` rejects routes that cross any reality boundary — physical and contextual travel are kept separate
- `home` command: shows the full plan and estimated cost to unwind every contextual axis (restore observer, align consensus, exit simulation, and reverse temporal, Hubble-volume, quantum, universe, and mathematical shifts), then travel back to the start location before asking for confirmation
- cumulative journey cost tracked across the session and shown in `where` output and after every move
- an optional [game mode](#game-mode) (on by default): regenerating energy that refuses unaffordable moves, an ordered multi-objective quest chain of round trips (reach each waypoint in order, returning home after each; the last return home wins), and a par-based 1–3 star efficiency rating on winning, surfaced in `where` and the browser HUD
- a full coordinate model covering mathematical structure, universe, Hubble volume, quantum, simulation, consensus, physical location, observer, and time
- location and edge data loaded from `data/locations.json`, with a built-in fallback map
- `make validate-locations` checks saved location IDs, edge references, and physical reality boundaries before committing graph data
- `make toc` regenerates this README's table of contents
- interactive prompting to create new locations when arriving at a dead-end node
- universe graph mutations accumulate in memory during a session and are written to `data/locations.json` when you run `save` or exit cleanly from the plain CLI

## Architecture

Five layers, each importing only inward:

| Layer | Package path | Role |
|---|---|---|
| Domain | `internal/domain/` | Business rules, aggregates, entities, value objects, repository interfaces — no I/O |
| Application | `internal/application/commands/`, `internal/application/queries/` | Use-case orchestration; mutates state or reads it, never touches I/O |
| Application facade | `internal/application/facade/` | Delivery-agnostic entry point; dispatches input strings to commands/queries and formats results as strings |
| Infrastructure | `internal/infrastructure/` | JSON persistence — implements the domain repository interface |
| Bootstrap | `internal/bootstrap/` | Wires infrastructure to domain at startup; only `cmd/` entry points import this |
| Interface | `internal/interface/cli/`, `internal/interface/web/`, `internal/interface/native/` | Thin delivery wrappers — a readline REPL, a browser Reality Map served over a JSON API, and the game played in-process for the desktop client (built as a native library by `cmd/libonto`, linked into `clients/godot`); all delegate every command to the facade |

The domain defines the types and interfaces; every other layer depends on it, never the reverse. The interface packages depend only on the application facade, not on each other. See [docs/DDD.md](docs/DDD.md) for how DDD patterns are applied here.

## Cloud deployment

The browser version is a single Go binary (`cmd/web`) that serves both the
Reality Map page and its JSON API, so one small container is the whole app. It
deploys to [Fly.io](https://fly.io), described by two files:

| File | What it describes |
|---|---|
| `fly.toml` | The app: one `shared-cpu-1x` / 256 MB machine, HTTPS on `https://<app>.fly.dev`, a health check on `/api/state`, a 1 GB volume mounted at `/data`, and stop-when-idle / start-on-request |
| `deploy/web/Dockerfile` | The image: builds `cmd/web`, runs it as an unprivileged user, and saves the universe to `/data/locations.json` (`ONTO_DATA_FILE`) |

**Saving.** The server saves unsaved progress whenever it is told to stop
(SIGINT or SIGTERM), which is how Fly stops an idle machine, so explored
realities survive restarts and redeploys on the volume. As with `make web`
locally, only the *map* is saved: a restarted server puts you back home with
full energy and a fresh quest. If that matters, set `min_machines_running = 1`
in `fly.toml` so the machine never stops (it then runs, and bills, all the time).
To wipe the saved map, press *reset map*: the base map is saved over it when
the machine next stops.

**Password.** The deployed site asks for a password (your browser's own
sign-in box; type anything as the username). It is the Fly secret
`ONTO_WEB_PASSWORD`, and `fly.toml` sets `ONTO_REQUIRE_PASSWORD`, so the server
refuses to start without one: the site can't go live open by accident. Only
`/healthz` (used by Fly's health check) answers without it. Use a long,
random password.

**Other protections** (`internal/interface/web/protect.go`):
- **Password guessing:** after 10 wrong passwords from one address within 15 minutes, that address is locked out for 15 minutes.
- **Cross-site requests:** the game's API refuses requests other websites make your browser send (checked with `Sec-Fetch-Site` / `Origin`, plus a JSON-only content type), so a page you visit while signed in can't drive or reset your game.
- **Rate and size limits:** commands are rate-limited per address, request bodies are capped at 4 KB, the server has read/write/idle timeouts, and the map is capped at `ONTO_MAX_LOCATIONS` places.
- **Security headers:** a Content-Security-Policy (only the site's own scripts), no framing by other sites, `nosniff`, no referrer, and HSTS over HTTPS.
- **Connection limits:** `fly.toml` limits concurrent requests, so a flood is held back at Fly's edge.

CI also runs `govulncheck`, and Dependabot keeps the GitHub Actions, Go modules and Docker base images (pinned by digest) up to date.

**One machine, a game each.** Every browser gets a traveller of its own (an
anonymous cookie), with its game, map, bests, learned moves and journal kept in
the SQLite database on the volume (`ONTO_DB_FILE`) and saved after every
command; *reset map* touches only your own. The ? guide shows a recovery code
that carries your traveller to another device. Keep it to one machine
(`fly deploy --ha=false`, which `make deploy` uses): the volume can only attach
to one. Travellers not seen for a year are forgotten.

### First deploy

The app is `onto` in `lhr` (London), set in `fly.toml`. App names are global on
Fly.io, so if `onto` turns out to be taken, change `app` there to another name;
the site is `https://<app>.fly.dev`.

**From GitHub (no terminal needed; works from a phone).** The
`Deploy to Fly.io` workflow (`.github/workflows/deploy.yml`) creates the app and
its 1 GB data volume on its first run if they don't exist, then deploys.

1. In the Fly.io dashboard, create an **organisation** access token (it must be
   an org token so it can create the app and volume, not only deploy).
2. On GitHub: repo → Settings → Secrets and variables → Actions → *New
   repository secret*, twice:
   - `FLY_API_TOKEN`, holding that token;
   - `ONTO_WEB_PASSWORD`, holding the password the site should ask for. Each
     deploy copies it to Fly; to change it, update this secret and redeploy.

   If your Fly account has more than one organisation, also add a repository
   *variable* `FLY_ORG` set to the organisation's slug.
3. Actions tab → *Deploy to Fly.io* → *Run workflow*. When it finishes, its
   summary links to `https://<app>.fly.dev`.

After that, every push to `main` deploys automatically once CI passes. Without
`FLY_API_TOKEN` the workflow skips itself with a note; without
`ONTO_WEB_PASSWORD` it fails before deploying.

**From a terminal.** Requires [flyctl](https://fly.io/docs/flyctl/install/):

```bash
fly auth login
make fly-setup   # once: creates the app and its 1 GB data volume
fly secrets set ONTO_WEB_PASSWORD='<a long password>'   # once (and to change it)
make deploy      # builds the image on Fly's builders and starts it
```

`make deploy` ships each new version and `make fly-logs` tails the logs. To try
the exact image locally first: `make docker-web` (needs Docker), then open
<http://localhost:8090>.

### Settings

Game settings are environment variables (see the table under
[Getting started](#getting-started)). Put them in the `[env]` block of
`fly.toml` (e.g. `ONTO_GAME = "0"`) and redeploy. Fly.io pricing changes over
time; check their pricing page before deploying.

## Roadmap

1. ~~Implement a simple local-world graph for Earth.~~ ✓
2. ~~Add location lookup and basic routing.~~ ✓
3. ~~Track cumulative journey cost across the session.~~ ✓
4. ~~Support quantum transitions.~~ ✓ (`shift` / `shift back`)
5. ~~Support Hubble-volume (Tegmark Level I) transitions.~~ ✓ (`hubble` / `hubble back`)
6. ~~Add `home` command to return to start, unwinding all branches with confirmation.~~ ✓
7. ~~Support consensus divergence transitions.~~ ✓ (`drift` / `align`)
8. ~~Support universe transitions (higher-cost exotic modes).~~ ✓ (`universe` / `universe back`)
9. ~~Support mathematical-structure transitions (Tegmark Level IV).~~ ✓ (`mathematical` / `mathematical back`)
10. ~~Expand navigation with simulation depth.~~ ✓ (`simulate` / `simulate back`)
11. Evolve the CLI into a true reality navigator.

## Notes

This project is philosophical in spirit, but practical in implementation. It treats navigation as a general problem: move from one place to another, whether that place is physical, historical, simulated, or otherwise.

## Design notes

For the design reasoning behind the reality model — the origin of the hierarchical
concept, the `onto://` address format, and the coordinate/cost design — see
[DESIGN.md](docs/DESIGN.md). For how those concepts map onto the code, see
[DDD.md](docs/DDD.md).

## Why the name "Onto"

The name "Onto" is chosen deliberately for two related reasons:

- Ontological: the prefix "onto-" (as in ontology) points to being and existence — the project models different modes of existence (what exists) as layered coordinates.
- Onto-as-motion: colloquially "onto" suggests movement (putting something onto something else). The CLI is about moving "onto" other places, realities, and perspectives — so the name also reads as an action.

The dual meaning signals the project's intent: it's both a tool for describing kinds of existence (an ontology) and a navigator for moving through them. The UI reflects that by showing your current coordinate and making movement (routing/travel) the central operation.
