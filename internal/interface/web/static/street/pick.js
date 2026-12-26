// @ts-check
// Which picture a session gets, worked out from the state alone (no DOM, so
// it is unit-tested in Node: ../../street.test.mjs).

// pictureFor names the base picture for the changes the scene notes describe:
// the flooded street only when they say the place is flooded, otherwise home.
// Everything else that differs is a cut-out on top, or is only in the notes.
export function pictureFor(visuals) {
  return visuals.includes("flooded") ? "flood" : "home";
}

// unpainted lists the changed axes that nothing in the picture shows.
export function unpainted(sess, visuals) {
  if (!sess) return [];
  const out = [];
  if (sess.HubbleVolume && sess.HubbleVolume !== "Local" && !visuals.includes("flooded")) out.push("hubble");
  if (sess.Universe && sess.Universe !== "Origin") out.push("universe");
  if (sess.Mathematics && sess.Mathematics !== "Classical") out.push("mathematics");
  const t = Date.parse(sess.Time);
  if (Number.isFinite(t) && new Date(t).getUTCFullYear() > 1) out.push("time");
  return out;
}

export const WEATHERS = ["clear", "rain", "fog", "snow"];

// weatherFor is a day's weather: the same all day, so that it can't be taken
// for a change to spot. Snow falls only from November to March.
export function weatherFor(date) {
  const month = date.getMonth();
  const choices = month >= 10 || month <= 2 ? WEATHERS : WEATHERS.filter((w) => w !== "snow");
  let h = 2166136261;
  for (const c of `${date.getFullYear()}-${month + 1}-${date.getDate()}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return choices[(h >>> 0) % choices.length];
}
