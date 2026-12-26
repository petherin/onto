// @ts-check
// Which picture a session gets, worked out from the state alone (no DOM, so
// it is unit-tested in Node: ../../street.test.mjs).

// pictureFor names the picture closest to the session's reality: the flooded
// street for a distant Hubble volume, the green door for another quantum
// branch, otherwise home. The pictures illustrate; the server's scene notes
// say what is actually different.
export function pictureFor(sess) {
  if (!sess) return "home";
  if (sess.HubbleVolume && sess.HubbleVolume !== "Local") return "flood";
  if (sess.Quantum && sess.Quantum !== "Q0") return "q1";
  return "home";
}

// unpainted lists the changed axes that no picture or effect shows yet.
export function unpainted(sess) {
  if (!sess) return [];
  const out = [];
  if (sess.Universe && sess.Universe !== "Origin") out.push("universe");
  if (sess.Mathematics && sess.Mathematics !== "Classical") out.push("mathematics");
  const t = Date.parse(sess.Time);
  if (Number.isFinite(t) && new Date(t).getUTCFullYear() > 1) out.push("time");
  return out;
}
