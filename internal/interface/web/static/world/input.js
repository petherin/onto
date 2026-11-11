// @ts-check
// Onto Reality Map — the walkable world's input (world.js): the keys held
// down (W A S D, the arrows, shift to hurry; P to photograph), dragging to
// look, a click (a press that barely moved) to pick what is under it, and
// the on-screen pad on a phone.

// MOVE_KEYS are the keys that walk and turn.
export const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"]);

// typing reports whether a key went to a field being typed in, not the world.
const typing = (e) => { const t = e.target; return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable); };

// attachInput listens for the world's input: keys and pad presses are kept
// in the keys and pad sets (while live() says the world is listening),
// dragging turns the player (a mouse turns the way it moves; a finger
// pushes the scene instead: drag left and the view swings right, drag down
// and it tilts up), a click calls onPick, and P onPhotograph.
export function attachInput({ canvas, padEl, keys, pad, player, live, onPhotograph, onPick }) {
  window.addEventListener("keydown", (e) => {
    if (!live() || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "KeyP" && !e.repeat) { onPhotograph(); return; }
    if (!MOVE_KEYS.has(e.code)) return;
    keys.add(e.code);
    if (e.code.startsWith("Arrow")) e.preventDefault();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => { keys.clear(); pad.clear(); });

  let drag = null;
  if (canvas) {
    canvas.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId, sign: e.pointerType === "touch" ? -1 : 1 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX; drag.y = e.clientY;
      player.yaw += drag.sign * dx * 0.006;
      player.pitch = Math.max(-1.2, Math.min(1.25, player.pitch - drag.sign * dy * 0.005));
    });
    canvas.addEventListener("pointerup", (e) => {
      const was = drag;
      drag = null;
      if (!was || was.moved > 6) return;
      onPick(e);
    });
    canvas.addEventListener("pointercancel", () => { drag = null; });
  }

  if (padEl) {
    for (const b of padEl.querySelectorAll("[data-pad]")) {
      const dir = b.dataset.pad;
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); pad.add(dir); b.setPointerCapture(e.pointerId); });
      for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => pad.delete(dir));
    }
  }
}
