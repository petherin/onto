// @ts-check
// Onto Reality Map — the body you walk in when you see as another creature
// (world.js, ambience.js). Each observer has its own: how high its eyes are,
// whether it flies (and how it hovers or wheels), how quickly it moves, what
// its steps sound like (STEPS in acoustics.js, or none at all for those that
// fly or slither), and the sound it makes as it goes: a bee's buzz, an
// eagle's wingbeats, a bat's flutter and clicks. Anyone not listed walks as
// a person does.

// BODIES are by observer, as the server spells them (lower case).
//   eye    the eyes' height above the ground (m)
//   fly    for a flier, how far it rises and falls as it goes (m)
//   bob    how quickly it rises and falls (radians a second)
//   speed  how quickly it moves, against a person's
//   steps  the footstep it makes ("" for none: it flies, swims or slithers)
//   sound  the sound of it going (ambience.js), "" for none
export const BODIES = {
  human: { eye: 1.65, speed: 1, steps: "foot", sound: "" },
  child: { eye: 1.05, speed: 0.85, steps: "small-foot", sound: "" },
  bee: { eye: 1.2, fly: 0.35, bob: 6, speed: 1.15, steps: "", sound: "buzz" },
  eagle: { eye: 9, fly: 1.2, bob: 0.7, speed: 1.7, steps: "", sound: "wings" },
  owl: { eye: 3.5, fly: 0.5, bob: 1.1, speed: 1.2, steps: "", sound: "hush" },
  bat: { eye: 2.6, fly: 0.6, bob: 3.5, speed: 1.35, steps: "", sound: "flutter" },
  dog: { eye: 0.55, speed: 1.15, steps: "paw", sound: "pant" },
  cat: { eye: 0.3, speed: 1, steps: "soft-paw", sound: "" },
  spider: { eye: 0.06, speed: 0.45, steps: "skitter", sound: "" },
  snake: { eye: 0.1, speed: 0.7, steps: "", sound: "slither" },
  "mantis shrimp": { eye: 0.12, speed: 0.6, steps: "click", sound: "" },
  octopus: { eye: 0.35, speed: 0.6, steps: "squelch", sound: "" },
  dolphin: { eye: 0.8, fly: 0.15, bob: 1.6, speed: 1.4, steps: "", sound: "whistle" },
  machine: { eye: 1.8, speed: 0.9, steps: "clank", sound: "servo" },
  alien: { eye: 2.3, fly: 0.08, bob: 2.4, speed: 1, steps: "", sound: "drone" },
};

// bodyFor is the body of the observer named (any spelling), a person's for
// anyone not listed.
export function bodyFor(observer) {
  return BODIES[String(observer || "human").trim().toLowerCase()] || BODIES.human;
}

// hover is how far above its eye height a body is, t seconds on: a flier
// rising and falling, everyone else steady.
export function hover(body, t) {
  return body.fly ? body.fly * Math.sin(t * (body.bob || 1)) : 0;
}
