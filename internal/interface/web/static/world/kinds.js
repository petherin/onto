// Onto Reality Map — what kind of place a place is, and how each kind is
// built (world/).
//
// characterOf reads a place's character from what it is called and how far
// it lies from home. The named places keep theirs (home is a town, the
// station its railway, ...). A place found further out ("The Sunken
// Undercroft") takes its character from its name: the noun says what it is
// (an undercroft is a cellar, a wharf is waterside, a green is open
// parkland) and the qualifier leans it (sunken things lie underground, moss
// grows in forests, salt means marsh). The further from home, the less built
// up the world gets: towns near home, then parks and farmland, then forests,
// moors and marshes, and far out, more and more, the ground opens beneath
// you into tunnels and caverns.
//
// The builders lay each kind out round the plaza where you arrive: a town's
// streets lined with houses, shops, pubs, offices and its civic buildings,
// squares and car parks between; countryside's fields, meadows, woods,
// moors and marshes; and below ground, a vaulted cellar, brick tunnels or a
// cavern. They note nooks where a rift could hide, and what lies under foot.
//
// No DOM: unit-tested in Node (../../world.test.mjs).

import { hash, rng, signText } from "../look.js";
import { car as carModel, carFor, CAR_SIZE } from "./models.js";

const TAU = Math.PI * 2;
const scale = (c, f) => c.map((v) => Math.max(0, Math.min(255, v * f)));
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ── Character ────────────────────────────────────────────────────────────────

// FAMILY groups the kinds: built up, green, wild, and underground.
export const FAMILY = {
  town: "urban", "high-street": "urban", civic: "urban", waterside: "urban", railway: "urban",
  parkland: "green", meadow: "green", farmland: "green", ruins: "green",
  forest: "wild", moor: "wild", marsh: "wild",
  cellar: "under", tunnels: "under", cavern: "under",
};

// TERRAIN is the lie of each kind's land: how high its hills rise (amp, in
// metres), how far apart they are (wave), and whether they rise from a
// valley floor (hills: the moor) rather than rolling above and below.
export const TERRAIN = {
  town: { amp: 1.2, wave: 40 }, "high-street": { amp: 0.8, wave: 45 }, civic: { amp: 0.8, wave: 45 },
  waterside: { amp: 0.6, wave: 50 }, railway: { amp: 0.6, wave: 50 },
  parkland: { amp: 2.5, wave: 38 }, meadow: { amp: 2.6, wave: 34 }, farmland: { amp: 2, wave: 42 }, ruins: { amp: 2.4, wave: 30 },
  forest: { amp: 3.2, wave: 22 }, moor: { amp: 9, wave: 46, hills: true }, marsh: { amp: 0.5, wave: 30 },
};

// The named places, as they always are.
const NAMED = { home: "town", station: "railway", park: "parkland", "city-centre": "civic", "kirkstall-abbey": "ruins", well: "well" };

// How many steps each named place lies from home.
const ROOT_DISTANCE = { home: 0, park: 1, station: 1, "city-centre": 2, well: 2, "kirkstall-abbey": 3 };

// remotenessOf is how far a place lies from home, in steps: its root's
// distance and one more for each place found beyond it ("park-1-2" is two
// out from the park).
export function remotenessOf(place) {
  const m = /^(.*?)((?:-\d+)+)$/.exec(place || "");
  const root = m ? m[1] : place;
  const out = m ? m[2].split("-").length - 1 : 0;
  return (ROOT_DISTANCE[root] ?? 2) + out;
}

// NOUNS: what each place-noun can be, most likely first.
const NOUNS = {
  Wharf: ["waterside"], Quay: ["waterside"], Landing: ["waterside", "town"], Embankment: ["waterside", "civic"],
  Towpath: ["waterside", "meadow"], Weir: ["waterside", "marsh", "meadow"], Ford: ["meadow", "farmland", "waterside"],
  Reach: ["waterside", "moor", "meadow"], Bank: ["meadow", "waterside", "moor"],
  Passage: ["town", "tunnels"], Alley: ["town", "high-street"], Snicket: ["town"], Ginnel: ["town"], Wynd: ["town", "high-street"],
  Mews: ["town"], Court: ["town", "civic"], Close: ["town"], Row: ["town", "high-street"], Terrace: ["town"],
  Steps: ["town", "civic", "moor"], Approach: ["civic", "town"], Gate: ["civic", "town", "parkland"],
  Arcade: ["high-street", "civic"], Lane: ["town", "farmland", "meadow"], Yard: ["railway", "town", "farmland"],
  Junction: ["railway", "town"], Crossing: ["railway", "town", "meadow"], Sidings: ["railway"], Cutting: ["railway", "moor", "forest"],
  Spur: ["railway", "moor"], Green: ["parkland", "meadow"], Verge: ["meadow", "farmland"], Hollow: ["forest", "cavern", "meadow"],
  Causeway: ["marsh", "waterside"], Footbridge: ["waterside", "parkland", "marsh"], Cloister: ["cellar", "ruins"],
  Undercroft: ["cellar"], Vault: ["cellar", "cavern"], Culvert: ["tunnels"], Bailey: ["ruins", "civic"],
};

// QUALIFIERS: how each qualifier leans a place.
const UNDER = { cellar: 3, tunnels: 3, cavern: 3 };
const QUALIFIERS = {
  Sunken: UNDER, Sunless: UNDER, Hidden: { ...UNDER, forest: 1.5 }, Hollow: { ...UNDER, forest: 1.5 }, Hushed: { cellar: 2, forest: 1.5 },
  Moss: { forest: 3, marsh: 1.5 }, Gloaming: { forest: 3, moor: 1.5 }, Whispering: { forest: 3 }, Twilight: { forest: 2, cavern: 1.5 },
  Veiled: { forest: 2, marsh: 2 }, Murmuring: { forest: 2, waterside: 2 }, Silent: { forest: 2, cellar: 1.5 },
  Marsh: { marsh: 4, waterside: 1.5 }, Brackish: { marsh: 4, waterside: 2 }, Salt: { marsh: 2, waterside: 3 },
  Frostbitten: { moor: 4 }, Grey: { moor: 2, railway: 1.5 }, Pale: { moor: 2, meadow: 1.5 }, Ashen: { moor: 2, ruins: 2 },
  Iron: { railway: 3, tunnels: 1.5 }, Rusted: { railway: 3, ruins: 1.5 }, Cinder: { railway: 2, cavern: 2 }, Ember: { cavern: 2, railway: 2 },
  Lantern: { "high-street": 3, town: 2 }, Amber: { "high-street": 2, meadow: 2 }, Quiet: { town: 2, meadow: 1.5 },
  Shuttered: { "high-street": 3, town: 2 }, Narrow: { town: 3, tunnels: 1.5 }, Crooked: { town: 3, forest: 1.5 }, Threadbare: { town: 2 },
  Forgotten: { ruins: 3, cellar: 1.5 }, Broken: { ruins: 3 }, Vanished: { ruins: 2, forest: 1.5 }, Fading: { ruins: 2, meadow: 1.5 },
  Weathered: { ruins: 2, moor: 2 }, Drifting: { meadow: 2, moor: 2 }, Wandering: { meadow: 2, moor: 2 }, Restless: { moor: 2, marsh: 1.5 },
  Winding: { meadow: 2, forest: 1.5, tunnels: 1.5 }, Distant: { moor: 2, forest: 1.5 },
};

// familyWeights is how likely each family is at a given remoteness: built
// up near home, wilder and stranger further out.
function familyWeights(remote) {
  if (remote <= 1) return { urban: 6, green: 1.5, wild: 0.2, under: 0.3 };
  if (remote <= 3) return { urban: 3, green: 3, wild: 1, under: 0.7 };
  if (remote <= 5) return { urban: 1, green: 3, wild: 3, under: 1.5 };
  return { urban: 0.3, green: 1.5, wild: 4, under: 3 };
}

// characterOf is a place's kind (see FAMILY) and how far it lies from home.
// place is its ID ("park-1-2"), name its display name.
export function characterOf(place, name) {
  const remote = remotenessOf(place);
  if (NAMED[place]) return { kind: NAMED[place], remote };
  const words = String(name || "").replace(/\s+\d+$/, "").split(/\s+/).filter(Boolean);
  const noun = words[words.length - 1];
  const qualifier = words.slice(0, -1).filter((w) => w !== "The");
  const fam = familyWeights(remote);
  const counts = {};
  for (const k of Object.keys(FAMILY)) counts[FAMILY[k]] = (counts[FAMILY[k]] || 0) + 1;
  const weights = {};
  const named = NOUNS[noun];
  for (const k of Object.keys(FAMILY)) {
    let w = fam[FAMILY[k]] / counts[FAMILY[k]];
    // The noun decides what a place can be; the first it names, most of all.
    if (named) w *= named.includes(k) ? 12 / (1 + named.indexOf(k) * 0.6) : 0.01;
    for (const q of qualifier) w *= (QUALIFIERS[q] && QUALIFIERS[q][k]) || 1;
    weights[k] = w;
  }
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = rng(hash("character", place, name))() * total;
  for (const [k, w] of Object.entries(weights)) { r -= w; if (r <= 0) return { kind: k, remote }; }
  return { kind: "town", remote };
}

// ── The plan of a place ──────────────────────────────────────────────────────

// The plaza where you arrive, which every kind leaves open.
const PLAZA = { x0: -22, x1: 22, z0: -26, z1: 9 };
const inRect = (r, x, z, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
const overlaps = (a, b) => a.x1 > b.x0 && a.x0 < b.x1 && a.z1 > b.z0 && a.z0 < b.z1;

// ── Town: streets of buildings ───────────────────────────────────────────────

// MIX is what a town's lots hold, by kind of town.
const MIX = {
  town: { house: 10, shop: 2, pub: 1, square: 0.6, carpark: 0.6, green: 1, church: 0.4, community: 0.5, warehouse: 0.4, office: 0.3 },
  "high-street": { shop: 8, house: 3, pub: 2, square: 1, carpark: 1, office: 1, library: 0.4, museum: 0.3, community: 0.3, church: 0.3 },
  civic: { office: 5, shop: 4, house: 1.5, pub: 1, square: 1.5, carpark: 1, museum: 0.6, library: 0.6, townhall: 0.5, church: 0.4, community: 0.3 },
  waterside: { warehouse: 5, house: 3, pub: 2, shop: 1, carpark: 0.6, green: 0.4, office: 1 },
  railway: { warehouse: 6, shed: 4, house: 2, pub: 1, carpark: 1, office: 0.6 },
};
const ONCE = new Set(["museum", "library", "townhall", "church", "community"]);

const SHOPS = ["BAKERY", "BOOKS", "CAFÉ", "BUTCHER", "FLORIST", "HARDWARE", "GROCER", "CHEMIST", "NEWSAGENT", "TAILOR", "RECORDS", "LAUNDERETTE", "FISH & CHIPS", "HABERDASHER", "TOYS", "OPTICIAN"];
const PUBS = ["THE RED LION", "THE WHITE HART", "THE ROYAL OAK", "THE SWAN", "THE PACK HORSE", "THE FLEECE", "THE GREYHOUND", "THE KING'S ARMS", "THE BLACK BULL", "THE ROSE & CROWN", "THE FOX & HOUNDS", "THE NAG'S HEAD"];
const SHOP_COLOURS = [[164, 38, 44], [32, 76, 120], [36, 96, 60], [118, 70, 28], [92, 42, 98], [30, 30, 32], [196, 140, 30], [20, 110, 120]];
const RENDER = [[232, 222, 196], [236, 233, 226], [204, 216, 222], [226, 198, 190], [214, 222, 196], [240, 226, 170]];

// facade picks a building's wall: brick, stone, or painted render.
function facade(B, R) {
  const P = B.P, k = R();
  if (k < 0.55) return { rgb: scale(P.brick, 0.8 + R() * 0.35), mat: "brick" };
  if (k < 0.8) return { rgb: scale(P.stone, 0.82 + R() * 0.3), mat: "stone" };
  return { rgb: RENDER[Math.floor(R() * RENDER.length)], mat: "render" };
}

// sign is a board of text on a building's front, at height y.
function sign(B, x, y, z, text, bg, opts = {}) {
  B.label(x, y, z, signText(B.L, text), { size: opts.size || 0.3, bg: `rgb(${bg.join(",")})`, fg: opts.fg || "#fff", range: opts.range || 26 });
}

// The kinds of building and open lot a street is lined with. Each fills the
// lot x0..x1 (west to east) by z0..z1 (south to north), facing south onto
// the street; R is the plan's random stream.
const LOTS = {
  house(B, l, R) {
    const f = facade(B, R), h = 6 + R() * 3;
    B.building(l.x0, l.x1, l.z0, l.z1, h, f.rgb, { roof: R() < 0.75 ? "pitched" : undefined, group: "outskirts", mat: f.mat });
    if (R() < 0.6) B.box(l.x1 - 1.6, l.x1 - 0.8, h, h + 1.8 + (R() < 0.5 ? 2.6 : 0), (l.z0 + l.z1) / 2 - 0.4, (l.z0 + l.z1) / 2 + 0.4, scale(f.rgb, 0.7));
  },
  shop(B, l, R) {
    const f = facade(B, R), h = 6.5 + R() * 4;
    const w = l.x1 - l.x0, col = SHOP_COLOURS[Math.floor(R() * SHOP_COLOURS.length)];
    B.building(l.x0, l.x1, l.z0, l.z1, h, f.rgb, { roof: R() < 0.5 ? "pitched" : undefined, group: "outskirts", ground: false, mat: f.mat });
    // The shopfront: a glass window, a painted fascia with its name, a door.
    B.group = "outskirts";
    B.face([[l.x0 + 0.4, 0.4, l.z0 - 0.06], [l.x1 - 0.4, 0.4, l.z0 - 0.06], [l.x1 - 0.4, 2.4, l.z0 - 0.06], [l.x0 + 0.4, 2.4, l.z0 - 0.06]], B.P.glass, { from: [l.x0 + w / 2, 1.4, l.z0 + 1], mat: B.night ? "window-lit" : "glass" });
    B.box(l.x0 + 0.2, l.x1 - 0.2, 2.5, 3.2, l.z0 - 0.3, l.z0, col, { mat: "wood" });
    if (R() < 0.6) { // A striped awning.
      B.face([[l.x0 + 0.3, 2.45, l.z0 - 0.05], [l.x1 - 0.3, 2.45, l.z0 - 0.05], [l.x1 - 0.3, 2.0, l.z0 - 1.3], [l.x0 + 0.3, 2.0, l.z0 - 1.3]], blend(col, [240, 240, 240], 0.35), { double: true });
    }
    B.group = null;
    B.door(l.x0 + w / 2 - 0.5, l.z0, 1.0, 2.2, scale(col, 0.7));
    sign(B, l.x0 + w / 2, 2.85, l.z0 - 0.35, SHOPS[Math.floor(R() * SHOPS.length)], col);
  },
  pub(B, l, R) {
    const f = facade(B, R), h = 7 + R() * 2.5, w = l.x1 - l.x0;
    const col = [[24, 52, 36], [86, 22, 30], [24, 24, 26], [40, 40, 72]][Math.floor(R() * 4)];
    B.building(l.x0, l.x1, l.z0, l.z1, h, f.rgb, { roof: "pitched", group: "outskirts", ground: false, mat: f.mat });
    B.group = "outskirts";
    B.box(l.x0, l.x1, 0, 3.0, l.z0 - 0.12, l.z0, col, { mat: "wood" });
    B.group = null;
    for (let x = l.x0 + 0.8; x < l.x1 - 1.6; x += 2.4) if (Math.abs(x + 0.7 - (l.x0 + w / 2)) > 1.2) B.window(x, 0.9, l.z0 - 0.12, 1.4, 1.4, -1, true);
    B.door(l.x0 + w / 2 - 0.55, l.z0 - 0.12, 1.1, 2.3, scale(col, 0.6));
    // The hanging sign, on an iron arm.
    B.box(l.x1 - 0.4, l.x1 - 0.32, 3.2, 3.3, l.z0 - 1.2, l.z0, [30, 30, 30]);
    sign(B, l.x1 - 0.36, 2.7, l.z0 - 1.1, PUBS[Math.floor(R() * PUBS.length)], col, { size: 0.28, range: 30 });
  },
  office(B, l, R) {
    const h = 14 + R() * 14, glass = blend(B.P.glass, [70, 90, 110], 0.35 + R() * 0.3);
    B.building(l.x0, l.x1, l.z0, l.z1, h, scale(B.P.stone, 0.75 + R() * 0.3), { group: "outskirts", mat: "concrete", cols: Math.max(2, Math.round((l.x1 - l.x0) / 1.8)) });
    // Bands of glass across every floor.
    B.group = "outskirts";
    for (let y = 1.2; y < h - 1.5; y += 3) B.face([[l.x0 + 0.3, y, l.z0 - 0.05], [l.x1 - 0.3, y, l.z0 - 0.05], [l.x1 - 0.3, y + 1.6, l.z0 - 0.05], [l.x0 + 0.3, y + 1.6, l.z0 - 0.05]], glass, { from: [l.x0, y, l.z0 + 1], mat: "glass" });
    B.group = null;
  },
  warehouse(B, l, R) {
    const h = 7 + R() * 4, rgb = scale(B.P.brick, 0.7 + R() * 0.25);
    B.building(l.x0, l.x1, l.z0, l.z1, h, rgb, { roof: R() < 0.5 ? "pitched" : undefined, group: "outskirts", mat: "brick", rows: Math.floor(h / 2.6), cols: Math.max(2, Math.round((l.x1 - l.x0) / 1.6)) });
    if (R() < 0.35) { // A mill chimney.
      const cx = l.x0 + 1.5, cz = l.z1 - 1.5;
      B.prism(cx, cz, 0.9, 0, h + 12, 8, scale(rgb, 0.85), { rTop: 0.6, mat: "brick" });
      B.post(cx, cz, 0.9);
    }
  },
  shed(B, l, R) {
    const h = 4 + R() * 2;
    const rgb = R() < 0.5 ? [96, 104, 110] : scale(B.P.wood, 0.9);
    B.group = "outskirts";
    B.box(l.x0, l.x1, 0, h, l.z0, l.z1, rgb, { solid: true, mat: "sheet" });
    B.gable(l.x0 - 0.2, l.x1 + 0.2, h, l.z0 - 0.2, l.z1 + 0.2, 1.4, scale(rgb, 0.8));
    B.face([[l.x0 + 1, 0, l.z0 - 0.05], [l.x0 + 4, 0, l.z0 - 0.05], [l.x0 + 4, 3.4, l.z0 - 0.05], [l.x0 + 1, 3.4, l.z0 - 0.05]], scale(rgb, 0.6), { from: [l.x0 + 2, 1, l.z0 + 1] });
    B.group = null;
  },
  church(B, l, R) {
    const stone = scale(B.P.stone, 0.85 + R() * 0.2), cx = (l.x0 + l.x1) / 2;
    B.group = "outskirts";
    B.box(l.x0 + 1, l.x1 - 1, 0, 8, l.z0 + 2.5, l.z1, stone, { solid: true, mat: "stone" });
    B.gable(l.x0 + 0.7, l.x1 - 0.7, 8, l.z0 + 2.2, l.z1 + 0.3, 3.5, scale(B.P.stone, 0.55));
    // The tower at the west end, and its spire.
    B.box(cx - 2, cx + 2, 0, 14, l.z0, l.z0 + 4, stone, { solid: true, mat: "stone" });
    B.cone(cx, l.z0 + 2, 2.8, 14, 22, 4, scale(B.P.stone, 0.6), { mat: "roof" });
    B.group = null;
    B.door(cx - 0.8, l.z0, 1.6, 3, B.P.wood);
    for (const x of [l.x0 + 2, l.x1 - 3]) B.window(x, 2.5, l.z0 + 2.5, 1, 3.5, -1, B.night);
    B.clock(cx, 11, l.z0 - 0.05, 0.8);
  },
  museum(B, l, R) { civic(B, l, R, "CITY MUSEUM", 10, true); },
  library(B, l, R) { civic(B, l, R, "PUBLIC LIBRARY", 8.5, false); },
  townhall(B, l, R) {
    civic(B, l, R, "TOWN HALL", 10, true);
    const cx = (l.x0 + l.x1) / 2, cz = (l.z0 + l.z1) / 2 + 1;
    B.group = "outskirts";
    B.box(cx - 2, cx + 2, 10, 20, cz - 2, cz + 2, B.P.stone, { mat: "stone" });
    B.cone(cx, cz, 2.8, 20, 24, 4, scale(B.P.stone, 0.7));
    B.group = null;
    B.clock(cx, 17.5, cz - 2.05, 1.1);
  },
  community(B, l, R) {
    const h = 4.2, rgb = scale(B.P.brick, 0.95), w = l.x1 - l.x0;
    B.building(l.x0, l.x1, l.z0, l.z1, h, rgb, { group: "outskirts", ground: false, mat: "brick" });
    B.group = "outskirts";
    B.face([[l.x0 + 0.5, 0.5, l.z0 - 0.06], [l.x1 - 0.5, 0.5, l.z0 - 0.06], [l.x1 - 0.5, 3.0, l.z0 - 0.06], [l.x0 + 0.5, 3.0, l.z0 - 0.06]], B.P.glass, { from: [l.x0, 1, l.z0 + 1], mat: B.night ? "window-lit" : "glass" });
    B.box(l.x0 - 0.3, l.x1 + 0.3, h, h + 0.35, l.z0 - 0.6, l.z1 + 0.3, [214, 120, 40]);
    B.group = null;
    B.door(l.x0 + w / 2 - 0.8, l.z0 - 0.06, 1.6, 2.4, [214, 120, 40]);
    sign(B, l.x0 + w / 2, h - 0.3, l.z0 - 0.4, "COMMUNITY CENTRE", [214, 120, 40], { size: 0.3 });
  },
  square(B, l, R, plan) {
    // A paved square: a statue on a plinth, benches, trees in planters.
    plan.paved.push({ ...l, kind: "square" });
    const cx = (l.x0 + l.x1) / 2, cz = (l.z0 + l.z1) / 2;
    B.group = "outskirts";
    B.box(cx - 0.9, cx + 0.9, 0, 1.6, cz - 0.9, cz + 0.9, scale(B.P.stone, 0.9), { solid: true, mat: "stone" });
    const bronze = [74, 92, 70];
    B.box(cx - 0.25, cx + 0.25, 1.6, 3.0, cz - 0.2, cz + 0.2, bronze, { mat: "metal" });
    B.box(cx - 0.18, cx + 0.18, 3.0, 3.4, cz - 0.18, cz + 0.18, bronze, { mat: "metal" });
    B.group = null;
    if (l.x1 - l.x0 > 9) for (const x of [l.x0 + 2.2, l.x1 - 2.2]) { B.box(x - 0.8, x + 0.8, 0, 0.6, cz - 0.8, cz + 0.8, scale(B.P.stone, 0.8), { solid: true }); B.tree(x, cz, 0.7, true); }
    B.bench(cx - 2.2, l.z0 + 0.6);
    plan.nook(cx + 2.5, l.z1 - 1.2);
  },
  carpark(B, l, R, plan) {
    plan.paved.push({ ...l, kind: "carpark" });
    // Bays marked in white, and cars parked in some of them.
    for (let x = l.x0 + 0.5; x < l.x1 - 2.4; x += 2.6) {
      B.ground.push({ pts: [[x, 0.02, l.z1 - 5], [x + 0.1, 0.02, l.z1 - 5], [x + 0.1, 0.02, l.z1], [x, 0.02, l.z1]], rgb: [225, 225, 220], depthBias: 0.2 });
      if (R() < 0.55) car(B, x + 1.3, l.z1 - 2.5, R, true);
    }
    plan.nook((l.x0 + l.x1) / 2, l.z0 + 1.5);
  },
  green(B, l, R, plan) {
    for (let i = 0; i < 2 + Math.floor(R() * 3); i++) B.tree(l.x0 + 1.5 + R() * (l.x1 - l.x0 - 3), l.z0 + 1.5 + R() * (l.z1 - l.z0 - 3), 0.8 + R() * 0.6, true);
    if (R() < 0.6) B.bench((l.x0 + l.x1) / 2, l.z0 + 1);
    plan.nook((l.x0 + l.x1) / 2, (l.z0 + l.z1) / 2);
  },
};

// civic is a stone building with a portico: columns, a pediment, steps and
// its name above.
function civic(B, l, R, name, h, dome) {
  const stone = scale(B.P.stone, 1.05), cx = (l.x0 + l.x1) / 2, w = l.x1 - l.x0;
  B.building(l.x0, l.x1, l.z0 + 2.4, l.z1, h, stone, { group: "outskirts", ground: false, door: false, mat: "stone" });
  B.group = "outskirts";
  const cols = Math.max(4, Math.min(8, Math.floor(w / 2)));
  const span = Math.min(w - 2, cols * 2);
  for (let i = 0; i < cols; i++) {
    const x = cx - span / 2 + (span / (cols - 1)) * i;
    B.prism(x, l.z0 + 0.9, 0.32, 0.6, h - 1.4, 8, scale(stone, 1.08), { mat: "stone" });
    B.post(x, l.z0 + 0.9, 0.32);
  }
  B.box(cx - span / 2 - 0.6, cx + span / 2 + 0.6, h - 1.4, h - 0.7, l.z0 + 0.3, l.z0 + 2.4, stone, { mat: "stone" });
  B.face([[cx - span / 2 - 0.8, h - 0.7, l.z0 + 0.3], [cx + span / 2 + 0.8, h - 0.7, l.z0 + 0.3], [cx, h + 1.5, l.z0 + 0.3]], scale(stone, 0.95), { from: [cx, h, l.z0 + 2] });
  for (let s = 0; s < 3; s++) B.box(cx - span / 2 - 0.6, cx + span / 2 + 0.6, s * 0.2, (s + 1) * 0.2, l.z0 - 0.9 + s * 0.4, l.z0 + 2.4, scale(stone, 0.9));
  if (dome) B.prism(cx, (l.z0 + l.z1) / 2 + 1.5, 2.6, h, h + 2.6, 10, scale(B.P.glass, 0.8), { rTop: 0.6, mat: "metal" });
  B.group = null;
  B.door(cx - 0.9, l.z0 + 2.4, 1.8, 3.2, B.P.wood);
  sign(B, cx, h - 1.05, l.z0 + 0.2, name, [40, 40, 44], { size: 0.38, range: 40 });
}

// car is a parked car (a hatchback, a saloon, a van): nose out across the
// car park's bays, or along the kerb.
function car(B, x, z, R, across) { B.on(x, z, () => carAt(B, x, z, R, across)); }
function carAt(B, x, z, R, across) {
  const r = R(), { kind, rgb } = carFor((r * 7919) % 1, r);
  const [w, l] = CAR_SIZE[kind];
  const [hw, hl] = across ? [w, l] : [l, w];
  B.colliders.push({ x0: x - hw, x1: x + hw, z0: z - hl, z1: z + hl });
  B.model(carModel(kind, rgb, blend(rgb, B.P.glass, 0.75)), x, z, across ? (r < 0.5 ? 0 : Math.PI) : (r < 0.5 ? 1 : -1) * Math.PI / 2);
}

// town lays out streets round the plaza: rows of lots, each facing the
// street to its south, the streets alternately roads (with parked cars and
// lamps) and narrow alleys, and the lots filled by kind (MIX). Returns what
// lies under foot.
export function town(B, kind, area) {
  const R = rng(hash("town", B.L.name || B.L.place)), mix = MIX[kind] || MIX.town;
  const plan = { paved: [], roads: [], nook: (x, z) => B.nooks.push({ x, z, yaw: 0 }) };
  const used = new Set();
  const pick = () => {
    const opts = Object.entries(mix).filter(([k]) => !(ONCE.has(k) && used.has(k)));
    let r = R() * opts.reduce((s, [, w]) => s + w, 0);
    for (const [k, w] of opts) { r -= w; if (r <= 0) return k; }
    return "house";
  };
  const half = area.half;
  let z = -half + 2, road = true;
  while (z < half - 6) {
    const depth = 7 + Math.floor(R() * 3);
    const lane = road ? 8 : 4;
    const street = { x0: -half, x1: half, z0: z, z1: z + lane };
    if (road) plan.roads.push(street); else plan.paved.push({ ...street, kind: "alley" });
    const z0 = z + lane, z1 = Math.min(half - 1, z0 + depth);
    if (z1 - z0 >= 5) row(z0, z1, street, road);
    z = z1;
    road = !road;
  }
  function row(z0, z1, street, road) {
    let x = -half + 1 + R() * 2;
    while (x < half - 5) {
      // Squares and car parks take a wider lot.
      let k = pick();
      const wide = k === "square" || k === "carpark" || k === "museum" || k === "library" || k === "townhall" || k === "church";
      const w = wide ? 12 + Math.floor(R() * 5) : 6 + Math.floor(R() * 6);
      const lot = { x0: x, x1: Math.min(half - 1, x + w), z0, z1 };
      const blocked = area.keepOut.some((r) => overlaps(r, { x0: lot.x0 - 1, x1: lot.x1 + 1, z0: lot.z0 - 1, z1: lot.z1 + 1 }));
      if (lot.x1 - lot.x0 >= 5 && !blocked) {
        if (ONCE.has(k)) used.add(k);
        LOTS[k](B, lot, R, plan);
        // Now and then, the street's lamp and a car at the kerb.
        if (road && R() < 0.4) B.lamp(lot.x0 + 0.6, street.z1 - 0.6);
        if (road && R() < 0.35) car(B, lot.x0 + 3, street.z1 - 1.6, R, false);
      }
      // The gap after it: a passage between buildings, room enough now and then for a rift.
      const gap = R() < 0.4 ? 4.2 + R() * 1.4 : 1.4 + R() * 1.2;
      if (gap > 4 && lot.x1 + gap < half - 3 && !area.keepOut.some((r) => inRect(r, lot.x1 + gap / 2, (z0 + z1) / 2, 2))) {
        plan.paved.push({ x0: lot.x1, x1: lot.x1 + gap, z0, z1, kind: "alley" });
        plan.nook(lot.x1 + gap / 2, (z0 + z1) / 2);
      }
      x = lot.x1 + gap;
    }
  }
  // Streets, squares and car parks lie level.
  for (const r of [...plan.roads, ...plan.paved]) B.flats.push(r);
  // The roads' white lines.
  for (const r of plan.roads) {
    const mid = (r.z0 + r.z1) / 2;
    for (let x = -half; x < half; x += 6) {
      if (area.keepOut.some((k) => inRect(k, x + 1.5, mid, 1))) continue;
      B.ground.push({ pts: [[x, 0.02, mid - 0.08], [x + 3, 0.02, mid - 0.08], [x + 3, 0.02, mid + 0.08], [x, 0.02, mid + 0.08]], rgb: [235, 232, 220], depthBias: 0.2 });
    }
  }
  const P = B.P, asphalt = scale(P.road, 0.9), flags = scale(P.stone, 0.88), setts = scale(P.stone, 0.72);
  return (x, zz) => {
    if (area.keepOut.some((r) => inRect(r, x, zz))) return null;
    for (const r of plan.roads) if (inRect(r, x, zz)) return zz < r.z0 + 1.6 || zz > r.z1 - 1.6 ? flags : asphalt;
    for (const r of plan.paved) if (inRect(r, x, zz)) return r.kind === "carpark" ? asphalt : r.kind === "square" ? setts : flags;
    return null;
  };
}

// ── Countryside ──────────────────────────────────────────────────────────────

// USES are what a field of countryside holds, by kind of country.
const USES = {
  parkland: { lawn: 5, copse: 2, pond: 1, flowers: 1.5, bandstand: 0.3 },
  meadow: { meadow: 6, copse: 1.5, hedgerow: 2, pond: 0.5 },
  farmland: { crops: 5, pasture: 3, farmyard: 0.5, hedgerow: 1.5, copse: 0.6 },
  ruins: { meadow: 3, ruin: 3, copse: 2 },
  forest: { forest: 8, clearing: 2, pond: 0.4 },
  moor: { heather: 5, crag: 3, pasture: 1, wall: 1.5 },
  marsh: { marsh: 6, reeds: 2, copse: 0.8 },
  wild: { forest: 5, meadow: 3, clearing: 1.5 },
};
const ONCE_USE = new Set(["farmyard", "bandstand"]);

// countryside lays fields round the plaza (and, for a place that is all
// country, where the place would stand too), each given a use; returns
// what lies under foot.
export function countryside(B, kind, area) {
  const R = rng(hash("country", B.L.name || B.L.place)), uses = USES[kind] || USES.meadow;
  const P = B.P, cells = [], size = 16, half = area.half;
  const used = new Set();
  const pick = () => {
    const opts = Object.entries(uses).filter(([k]) => !(ONCE_USE.has(k) && used.has(k)));
    let r = R() * opts.reduce((s, [, w]) => s + w, 0);
    for (const [k, w] of opts) { r -= w; if (r <= 0) return k; }
    return opts[0][0];
  };
  // Fields aligned so a row begins at z = 0, just past the plaza.
  for (let x = -half; x < half - 4; x += size) {
    for (let z = -48; z < half - 4; z += size) {
      const c = { x0: x, x1: x + size >= half - 4 ? half : x + size, z0: z === -48 ? -half : z, z1: z + size >= half - 4 ? half : z + size };
      if (area.keepOut.some((r) => overlaps(r, c))) continue;
      const use = pick();
      if (ONCE_USE.has(use)) used.add(use);
      cells.push({ ...c, use, tint: R() });
      FIELDS[use](B, c, R);
    }
  }
  const ground = {
    lawn: scale(P.ground, 1.08), meadow: blend(P.ground, [170, 160, 80], 0.25), crops: [196, 168, 92], pasture: scale(P.ground, 1.0),
    heather: blend(P.ground, [110, 70, 96], 0.45), marsh: blend(P.ground, [70, 72, 50], 0.5), forest: scale(P.ground, 0.62),
    clearing: scale(P.ground, 0.85), farmyard: scale(P.road, 1.1), flowers: scale(P.ground, 1.05), reeds: blend(P.ground, [90, 96, 60], 0.5),
  };
  return (x, z) => {
    for (const c of cells) {
      if (!inRect(c, x, z)) continue;
      if (c.use === "crops") { // Rows of a crop: wheat, barley, or something green.
        const base = c.tint < 0.4 ? [204, 176, 96] : c.tint < 0.7 ? [168, 160, 84] : scale(P.ground, 1.12);
        return Math.floor(x / 1.5) % 2 ? base : scale(base, 0.88);
      }
      return ground[c.use] || null;
    }
    return null;
  };
}

// FIELDS fill a field of countryside, c.x0..c.x1 by c.z0..c.z1.
const at = (c, R, m = 2) => [c.x0 + m + R() * (c.x1 - c.x0 - 2 * m), c.z0 + m + R() * (c.z1 - c.z0 - 2 * m)];
const FIELDS = {
  lawn(B, c, R) { for (let i = 0; i < 2; i++) { const [x, z] = at(c, R); B.tree(x, z, 0.9 + R() * 0.7, true); } if (R() < 0.5) B.bench(...at(c, R, 3)); B.nooks.push(mid(c)); },
  copse(B, c, R) { for (let i = 0; i < 6; i++) { const [x, z] = at(c, R); B.tree(x, z, 0.8 + R() * 0.9, R() < 0.7); } },
  pond(B, c, R) { const [x, z] = mid2(c); const r = 3 + R() * 2; B.flats.push({ x, z, r: r + 3.5 }); B.disc(x, z, 0.03, r, B.P.glass, { ground: true, sides: 18, mat: "water" }); B.post(x, z, r - 0.4); B.nooks.push({ x: x + r + 2, z, yaw: Math.PI / 2 }); },
  flowers(B, c, R) {
    const cols = [[214, 60, 80], [240, 200, 60], [150, 90, 200], [240, 240, 240]];
    for (let i = 0; i < 6; i++) { const [x, z] = at(c, R); B.disc(x, z, 0.04, 0.9 + R() * 0.8, cols[Math.floor(R() * cols.length)], { ground: true, sides: 8 }); }
    B.nooks.push(mid(c));
  },
  bandstand(B, c) {
    const [x, z] = mid2(c);
    B.group = "outskirts";
    B.prism(x, z, 3.2, 0, 0.6, 8, scale(B.P.stone, 0.9), { mat: "stone" });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; B.prism(x + Math.cos(a) * 2.9, z + Math.sin(a) * 2.9, 0.08, 0.6, 3.4, 5, [40, 70, 50], { mat: "metal" }); B.post(x + Math.cos(a) * 2.9, z + Math.sin(a) * 2.9, 0.12); }
    B.cone(x, z, 3.6, 3.4, 5.2, 8, [40, 90, 60], { mat: "roof" });
    B.group = null;
  },
  meadow(B, c, R) {
    // Long grass, and wildflowers in it.
    const cols = [[240, 230, 120], [230, 100, 120], [250, 250, 250], [170, 120, 220]];
    for (let i = 0; i < 5; i++) { const [x, z] = at(c, R, 1); B.disc(x, z, 0.03, 0.6 + R() * 0.6, cols[Math.floor(R() * cols.length)], { ground: true, sides: 7, alpha: 0.85 }); }
    // Tufts of long grass, and now and then a lone oak.
    for (let i = 0; i < 6; i++) { const [x, z] = at(c, R, 1); for (let k = 0; k < 3; k++) B.cone(x + (R() - 0.5), z + (R() - 0.5), 0.22, 0, 0.6 + R() * 0.5, 4, blend(B.P.ground, [190, 180, 90], 0.3), { mat: "leaf" }); }
    if (R() < 0.35) B.tree(...at(c, R, 4), 1.5 + R() * 0.5, true);
    B.nooks.push(mid(c));
  },
  hedgerow(B, c, R) {
    // Hedges along two sides, each with a gap for a gate.
    const leaf = scale(B.P.ground, 0.62), h = 1.4;
    // In short lengths, each on the ground where it stands, following the slope.
    const hedge = (x0, x1, z0, z1) => segments(B, x0, x1, z0, z1, 0, h, leaf, "leaf");
    const gx = c.x0 + 5 + R() * (c.x1 - c.x0 - 10);
    hedge(c.x0, gx - 2, c.z0, c.z0 + 0.8); hedge(gx + 2, c.x1, c.z0, c.z0 + 0.8);
    const gz = c.z0 + 5 + R() * (c.z1 - c.z0 - 10);
    hedge(c.x0, c.x0 + 0.8, c.z0 + 0.8, gz - 2); hedge(c.x0, c.x0 + 0.8, gz + 2, c.z1);
    FIELDS.meadow(B, c, R);
  },
  crops(B, c, R) { if (R() < 0.4) for (let i = 0; i < 4; i++) bale(B, ...at(c, R, 3)); B.nooks.push({ x: c.x0 + 2, z: (c.z0 + c.z1) / 2, yaw: Math.PI / 2 }); },
  pasture(B, c, R) {
    // Sheep, grazing.
    for (let i = 0; i < 3 + Math.floor(R() * 4); i++) {
      const [x, z] = at(c, R);
      B.on(x, z, () => {
        B.box(x - 0.45, x + 0.45, 0.35, 0.95, z - 0.3, z + 0.3, [236, 234, 224]);
        B.box(x + 0.45, x + 0.7, 0.6, 0.95, z - 0.15, z + 0.15, [40, 36, 34]);
      });
      B.post(x, z, 0.5);
    }
    B.nooks.push(mid(c));
  },
  farmyard(B, c, R) {
    const [x, z] = mid2(c);
    // The farmhouse, and the barn across the yard.
    B.building(x - 6, x - 0.5, z + 1, z + 6, 6, scale(B.P.stone, 0.9), { roof: "pitched", group: "outskirts", mat: "stone" });
    B.group = "outskirts";
    B.box(x + 1, x + 7, 0, 5, z - 2, z + 6, [150, 52, 40], { solid: true, mat: "wood" });
    B.gable(x + 0.8, x + 7.2, 5, z - 2.2, z + 6.2, 3, [70, 60, 56]);
    B.prism(x + 7.5, z - 4, 1.6, 0, 9, 10, [190, 190, 196], { mat: "metal" });
    B.cone(x + 7.5, z - 4, 1.7, 9, 10.5, 10, [150, 150, 156]);
    B.group = null;
    B.post(x + 7.5, z - 4, 1.6);
    // A tractor.
    B.on(x - 2.8, z - 3.8, () => {
      B.box(x - 4, x - 1.6, 0.6, 1.8, z - 4.5, z - 3.1, [50, 120, 50], { solid: true, mat: "metal" });
      B.box(x - 3.6, x - 2.4, 1.8, 2.8, z - 4.4, z - 3.2, blend([50, 120, 50], B.P.glass, 0.6));
    });
    B.flats.push({ x0: x - 7, x1: x + 8, z0: z - 6, z1: z + 7 }); // the yard
  },
  ruin(B, c, R) {
    B.group = "outskirts";
    const [x, z] = mid2(c);
    B.box(x - 4, x + 4, 0, 1.5 + R() * 4, z - 0.6, z + 0.6, scale(B.P.stone, 0.85), { solid: true, mat: "stone" });
    if (R() < 0.6) B.box(x - 4, x - 2.8, 0, 2 + R() * 3, z + 0.6, z + 5, scale(B.P.stone, 0.8), { solid: true, mat: "stone" });
    B.group = null;
    B.nooks.push({ x, z: z + 2.5, yaw: 0 });
  },
  forest(B, c, R) {
    // Close-set trees, dark and tall, leaving few ways through.
    for (let i = 0; i < 6; i++) { const [x, z] = at(c, R, 1); B.tree(x, z, 1.3 + R() * 1.0); }
    if (R() < 0.4) { const [x, z] = at(c, R, 3); B.on(x, z, () => B.box(x - 2, x + 2, 0, 0.6, z - 0.35, z + 0.35, scale(B.P.wood, 0.7), { solid: true, mat: "wood", low: true })); }
  },
  clearing(B, c, R) { for (let i = 0; i < 4; i++) { const a = R() * TAU; const [x, z] = mid2(c); B.tree(x + Math.cos(a) * 6.5, z + Math.sin(a) * 6.5, 1.3 + R() * 0.6); } B.nooks.push(mid(c)); },
  heather(B, c, R) { if (R() < 0.5) rock(B, ...at(c, R, 3), 0.8 + R() * 1.2); B.nooks.push(mid(c)); },
  crag(B, c, R) { const [x, z] = mid2(c); rock(B, x, z, 3 + R() * 3); rock(B, x + 3, z + 2, 1.5 + R() * 1.5); },
  wall(B, c, R) {
    // A drystone wall across the field, a gap in it.
    const z = c.z0 + 4 + R() * (c.z1 - c.z0 - 8), gx = c.x0 + 4 + R() * (c.x1 - c.x0 - 8), stone = scale(B.P.stone, 0.75);
    segments(B, c.x0, gx - 1.5, z - 0.3, z + 0.3, 0, 1.1, stone, "stone");
    segments(B, gx + 1.5, c.x1, z - 0.3, z + 0.3, 0, 1.1, stone, "stone");
    B.nooks.push({ x: gx, z: z + 3, yaw: 0 });
  },
  marsh(B, c, R) {
    // Dark pools, reeds round them, a drowned tree.
    for (let i = 0; i < 4; i++) {
      const [x, z] = at(c, R, 4), r = 2.5 + R() * 2;
      B.disc(x, z, 0.04, r, blend(B.P.glass, [50, 60, 44], 0.5), { ground: true, sides: 14, mat: "water" });
      for (let k = 0; k < 6; k++) { const a = R() * TAU; reed(B, x + Math.cos(a) * (r + 0.3), z + Math.sin(a) * (r + 0.3), R); }
    }
    if (R() < 0.7) { const [x, z] = at(c, R, 3); B.prism(x, z, 0.22, 0, 3.5 + R() * 2.5, 5, [64, 56, 50], { rTop: 0.05, mat: "wood" }); B.post(x, z, 0.25); }
    B.nooks.push(mid(c));
  },
  reeds(B, c, R) { for (let i = 0; i < 12; i++) { const [x, z] = at(c, R, 1); for (let k = 0; k < 4; k++) reed(B, x + (R() - 0.5) * 1.5, z + (R() - 0.5) * 1.5, R); } },
};
// segments builds a long low thing (a hedge, a drystone wall) in lengths of
// about four metres, each anchored where it stands, so it follows the land.
function segments(B, x0, x1, z0, z1, y0, y1, rgb, mat) {
  const along = x1 - x0 >= z1 - z0, len = along ? x1 - x0 : z1 - z0;
  const n = Math.max(1, Math.round(len / 4));
  for (let i = 0; i < n; i++) {
    const a = along ? [x0 + (len * i) / n, x0 + (len * (i + 1)) / n, z0, z1] : [x0, x1, z0 + (len * i) / n, z0 + (len * (i + 1)) / n];
    B.on((a[0] + a[1]) / 2, (a[2] + a[3]) / 2, () => B.box(a[0], a[1], y0, y1, a[2], a[3], rgb, { solid: true, mat, low: true }));
  }
}

const mid = (c) => ({ x: (c.x0 + c.x1) / 2, z: (c.z0 + c.z1) / 2, yaw: 0 });
const mid2 = (c) => [(c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2];

// reed is a tall reed, swaying nowhere.
function reed(B, x, z, R) { B.on(x, z, () => B.cone(x, z, 0.12, 0, 1.8 + R() * 1.1, 3, blend([150, 140, 80], [90, 110, 60], R()), { mat: "leaf" })); }

function rock(B, x, z, r) { B.on(x, z, () => rockAt(B, x, z, r)); }
function rockAt(B, x, z, r) {
  B.group = "outskirts";
  B.cone(x, z, r, 0, r * 1.3, 6, scale(B.P.stone, 0.7), { mat: "stone" });
  B.group = null;
  B.post(x, z, r * 0.8);
}

function bale(B, x, z) { B.on(x, z, () => baleAt(B, x, z)); }
function baleAt(B, x, z) {
  B.prism(x, z, 0.75, 0, 1.2, 10, [212, 186, 110], { mat: "wood" });
  B.post(x, z, 0.75);
}

// ── Below ground ─────────────────────────────────────────────────────────────

// UNDER_HALF is how far a place underground reaches each way.
export const UNDER_HALF = 24;

// underground builds a place below ground: walls all round and a ceiling
// over all, lit by lanterns. keep are the spots (the gates, the steps back,
// where you arrive) to keep open.
export function underground(B, kind, keep) {
  B.indoor = true;
  const R = rng(hash("under", B.L.name || B.L.place)), half = UNDER_HALF, P = B.P;
  const stone = kind === "cavern" ? blend(P.stone, [90, 80, 70], 0.5) : kind === "tunnels" ? scale(P.brick, 0.75) : scale(P.stone, 0.72);
  const mat = kind === "tunnels" ? "brick" : "stone";
  const near = (x, z, r) => keep.some((k) => Math.hypot(k.x - x, k.z - z) < r);
  const H = kind === "cavern" ? 9 : kind === "tunnels" ? 4.5 : 5.5;
  B.group = "outskirts";
  // The walls all round.
  for (const [x0, x1, z0, z1] of [[-half - 1, half + 1, -half - 1, -half], [-half - 1, half + 1, half, half + 1], [-half - 1, -half, -half, half], [half, half + 1, -half, half]]) {
    B.box(x0, x1, 0, H + 7, z0, z1, stone, { solid: true, mat });
  }
  if (kind === "cellar") cellar();
  else if (kind === "tunnels") tunnels();
  else cavern();
  B.group = null;

  function lantern(x, y, z) {
    B.sprite([x, y, z], (ctx, sx, sy, sc) => {
      ctx.fillStyle = "rgb(255,200,120)"; ctx.shadowColor = "rgb(255,190,110)"; ctx.shadowBlur = 0.5 * sc;
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.5, 0.14 * sc), 0, TAU); ctx.fill();
    }, 50);
    B.anim.lamps.push([x, y + 0.2, z]);
  }

  // A vaulted cellar: rows of pillars, each bay a groin vault, side rooms
  // behind walls with doorways, barrels and racks.
  function cellar() {
    const bay = 6;
    for (let x = -half; x < half; x += bay) {
      for (let z = -half; z < half; z += bay) {
        const cx = x + bay / 2, cz = z + bay / 2, low = H - 1.4;
        const pts = [[x, low, z], [x + bay, low, z], [x + bay, low, z + bay], [x, low, z + bay]];
        for (let i = 0; i < 4; i++) B.face([pts[i], pts[(i + 1) % 4], [cx, H, cz]], scale(stone, 0.9), { from: [cx, 0, cz], double: true, mat: "stone" });
        if (x > -half && z > -half && !near(x, z, 2.6)) {
          B.prism(x, z, 0.45, 0, low, 8, stone, { mat: "stone" });
          B.post(x, z, 0.45);
          if (R() < 0.35) lantern(x, low - 0.6, z - 0.5);
        }
      }
    }
    // Side rooms along east and west, through doorways.
    for (const side of [-1, 1]) {
      const wx = side * 18.5, [ox0, ox1] = side < 0 ? [-half, wx] : [wx, half];
      for (let z = -half; z < half; z += 8) {
        const door = z + 3 + R() * 2;
        B.box(wx - 0.3, wx + 0.3, 0, H, z, door - 0.9, stone, { solid: true, mat });
        B.box(wx - 0.3, wx + 0.3, 0, H, door + 0.9, z + 8, stone, { solid: true, mat });
        B.box(ox0, ox1, 0, H, z + 7.7, z + 8, stone, { solid: true, mat });
        const rx = side * (half + 18.5) / 2, rz = z + 4;
        if (!near(rx, rz, 3)) { B.nooks.push({ x: rx, z: rz, yaw: Math.PI / 2 }); lantern(wx + side * 0.6, H - 1.8, door); }
        for (let i = 0; i < 3; i++) if (R() < 0.6) barrel(side * (half - 1.2), z + 1.5 + i * 2.2);
      }
    }
    for (let i = 0; i < 6; i++) { // Barrels and crates about the hall.
      const x = (R() - 0.5) * 22, z = (R() - 0.5) * 36;
      if (!near(x, z, 4)) R() < 0.5 ? barrel(x, z) : crate(x, z);
    }
    B.face([[-half, H, -half], [half, H, -half], [half, H, half], [-half, H, half]], scale(stone, 0.6), { from: [0, H + 10, 0], mat: "stone" });
  }

  // Tunnels: brick-lined passages on a grid, a channel of water down the
  // north–south ones, chambers where the ways on stand.
  function tunnels() {
    const xs = [-18, -6, 6, 18], zs = [-14, -2, 10, 20], w = 2.2;
    const open = (x, z) => xs.some((cx) => Math.abs(x - cx) < w) || zs.some((cz) => Math.abs(z - cz) < w) || near(x, z, 3.2);
    const cell = 2;
    for (let x = -half; x < half; x += cell) {
      // Solid runs down each column, one block each.
      let from = null;
      for (let z = -half; z <= half; z += cell) {
        const solid = z < half && !open(x + cell / 2, z + cell / 2);
        if (solid && from === null) from = z;
        if (!solid && from !== null) { B.box(x, x + cell, 0, H, from, z, stone, { solid: true, mat: "brick" }); from = null; }
      }
    }
    for (const x of xs) B.ground.push({ pts: [[x - 0.5, 0.02, -half], [x + 0.5, 0.02, -half], [x + 0.5, 0.02, half], [x - 0.5, 0.02, half]], rgb: blend(P.glass, [40, 50, 40], 0.5), mat: "water", depthBias: 0.2 });
    for (const x of xs) for (const z of zs) if (R() < 0.6) lantern(x + w - 0.3, H - 1.2, z + w - 0.3);
    // Dead ends and far junctions, for the rifts.
    for (const x of xs) for (const z of zs) B.nooks.push({ x, z, yaw: 0 });
    for (const x of xs) B.nooks.push({ x, z: half - 2, yaw: 0 });
    B.face([[-half, H, -half], [half, H, -half], [half, H, half], [-half, H, half]], scale(stone, 0.55), { from: [0, H + 10, 0], mat: "brick" });
  }

  // A cavern: a rough rock roof at many heights, stalagmites rising to meet
  // the stalactites, still pools, crystals giving their own light.
  function cavern() {
    const cell = 4, rockC = scale(stone, 0.75);
    const roof = (x, z) => 7 + 4 * Math.sin(x * 0.21 + z * 0.13) * Math.cos(z * 0.17 - x * 0.07) + 2 * Math.sin(x * 0.5 + z * 0.4);
    for (let x = -half; x < half; x += cell) {
      for (let z = -half; z < half; z += cell) {
        B.face([[x, roof(x, z), z], [x + cell, roof(x + cell, z), z], [x + cell, roof(x + cell, z + cell), z + cell], [x, roof(x, z + cell), z + cell]], rockC, { from: [x, 0, z], double: true, mat: "stone" });
      }
    }
    for (let i = 0; i < 40; i++) {
      const x = (R() - 0.5) * 2 * (half - 3), z = (R() - 0.5) * 2 * (half - 3);
      if (near(x, z, 3.5)) continue;
      const r = 0.4 + R() * 1.0;
      if (R() < 0.55) { B.cone(x, z, r, 0, 1.5 + R() * 3.5, 6, rockC, { mat: "stone" }); B.post(x, z, r * 0.8); }
      B.cone(x + 1, z, r * 0.8, roof(x + 1, z), roof(x + 1, z) - 1.5 - R() * 3, 6, rockC, { mat: "stone" });
    }
    const glow = [[120, 230, 255], [190, 120, 255], [120, 255, 170]][Math.floor(R() * 3)];
    for (let i = 0; i < 9; i++) {
      const x = (R() - 0.5) * 2 * (half - 4), z = (R() - 0.5) * 2 * (half - 4);
      if (near(x, z, 3.5)) continue;
      B.prism(x, z, 0.25, 0, 1.2 + R(), 5, glow, { rTop: 0.05, mat: "glow" });
      B.post(x, z, 0.35);
      B.anim.lamps.push([x, 1.4, z]);
    }
    for (let i = 0; i < 3; i++) {
      const x = (R() - 0.5) * 30, z = (R() - 0.5) * 30;
      if (!near(x, z, 6)) B.disc(x, z, 0.03, 2 + R() * 2.5, blend(P.glass, [20, 30, 40], 0.6), { ground: true, sides: 14, mat: "water" });
    }
  }

  function barrel(x, z) { B.prism(x, z, 0.5, 0, 1.1, 10, scale(P.wood, 0.9), { mat: "wood" }); B.post(x, z, 0.55); }
  function crate(x, z) { B.box(x - 0.6, x + 0.6, 0, 1.0, z - 0.6, z + 0.6, scale(P.wood, 1.1), { solid: true, mat: "wood" }); }

  const floor = kind === "cavern" ? blend(P.stone, [70, 64, 58], 0.6) : kind === "tunnels" ? scale(P.stone, 0.55) : scale(P.stone, 0.66);
  return () => floor;
}
