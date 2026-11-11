// @ts-check
// Onto Reality Map — how much detail the walkable world draws (world.js).
// QUALITY lists the levels; the governor steps down them while frames are
// slow and back up after a long run of quick ones, so a slow machine stays
// responsive in the costliest realities.

// QUALITY is what each level of detail draws: the share of the view's
// pixels, the shadow map's size (0: no shadows), whether water reflects, and
// (with three.js) soft shadows in corners and bloom. The view starts at 0
// (one step down on a touch screen).
export const QUALITY = [
  { scale: 1, shadows: 2048, reflections: true, ao: true, bloom: true },
  { scale: 0.85, shadows: 1024, reflections: true, ao: false, bloom: true },
  { scale: 0.7, shadows: 1024, reflections: false, ao: false, bloom: false },
  { scale: 0.55, shadows: 0, reflections: false, ao: false, bloom: false },
];

// coarse is a touch screen, likely a phone's.
export const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

// GOVERN tunes the governor: how long frames must be slow before the
// quality steps down (soon when they are very slow, two steps at once when
// they are dire), and how long after a step down before it may step back
// up, so the view settles rather than swinging between a level it can't
// keep and one it can.
export const GOVERN = { slowMs: 45, verySlowMs: 90, direMs: 180, slowFor: 1500, verySlowFor: 400, quickMs: 22, quickFor: 5000, settle: 30000 };

// pinnedLevel is ?quality=0 (finest) to 3 in the address: the level, left
// there however the frames go (null when not pinned).
function pinnedLevel(search) {
  try {
    const q = new URLSearchParams(search).get("quality");
    return q !== null && /^[0-3]$/.test(q) ? Number(q) : null;
  } catch { return null; }
}

// createGovernor returns the level of detail and what steps it: frame(ms)
// takes each frame's time, and onChange is called when the level changes.
// level can also be set (a lost GPU drops it a step).
export function createGovernor(onChange, { search = typeof location === "object" ? location.search : "", touch = coarse, clock = () => performance.now() } = {}) {
  const pinned = pinnedLevel(search);
  let level = pinned ?? (touch ? 1 : 0);
  let frameMs = 16, slowFor = 0, quickFor = 0, steppedDown = -Infinity;
  return {
    get level() { return level; },
    set level(v) { level = v; },
    get frameMs() { return frameMs; },
    pinned,
    frame(ms) {
      if (pinned !== null) { frameMs = ms; return; }
      frameMs += (Math.min(ms, 500) - frameMs) * 0.1;
      const G = GOVERN, now = clock();
      if (frameMs > G.slowMs) { slowFor += ms; quickFor = 0; } else if (frameMs < G.quickMs) { quickFor += ms; slowFor = 0; } else { slowFor = quickFor = 0; }
      const limit = frameMs > G.verySlowMs ? G.verySlowFor : G.slowFor;
      if (slowFor > limit && level < QUALITY.length - 1) {
        level = Math.min(QUALITY.length - 1, level + (frameMs > G.direMs ? 2 : 1));
        slowFor = 0; frameMs = (frameMs + G.slowMs) / 2; steppedDown = now;
        onChange();
      }
      if (quickFor > G.quickFor && level > 0 && now - steppedDown > G.settle) { level--; quickFor = 0; onChange(); }
    },
  };
}
