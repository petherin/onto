// @ts-check
// Showing what has been tapped: a ring stays round each change already found,
// the one just tapped flashes and is named, and it chimes.
import { audioOut, isMuted } from "../audio.js";
import { W } from "./layout.js";

const FLASH = 2; // seconds

function ring(g, [x, y, w, h], grow, width, colour) {
  g.lineWidth = width;
  g.strokeStyle = colour;
  g.beginPath();
  g.roundRect(x - grow, y - grow, w + grow * 2, h + grow * 2, 18);
  g.stroke();
}

// drawFound rings the found places. tapped is the one just touched and age how
// many seconds ago; calm leaves out the movement.
export function drawFound(g, places, found, tapped, age, calm) {
  g.save();
  for (const v of found) ring(g, places[v].hit, 4, 3, "rgba(143,240,196,0.75)");
  if (tapped && places[tapped] && age < FLASH) {
    const box = places[tapped].hit, [x, y, w, h] = box;
    ring(g, box, 8, 9, "#ffffff");
    if (!calm) {
      const k = (age * 1.4) % 1;
      ring(g, box, 8 + k * 60, 6, `rgba(143,240,196,${1 - k})`);
    }
    const name = `✓ ${tapped.replace(/-/g, " ")}`;
    g.font = "bold 34px system-ui, sans-serif";
    g.textAlign = "center";
    const width = g.measureText(name).width + 32;
    const cx = Math.max(width / 2 + 6, Math.min(W - width / 2 - 6, x + w / 2));
    const top = y > 80 ? y - 66 : y + h + 16;
    g.fillStyle = "rgba(13,15,26,0.92)";
    g.beginPath();
    g.roundRect(cx - width / 2, top, width, 50, 14);
    g.fill();
    g.fillStyle = "#8ff0c4";
    g.fillText(name, cx, top + 37);
  }
  g.restore();
}

// chime sounds a find, rising; one found before only ticks. It follows the
// header's mute.
export function chime(fresh) {
  const out = !isMuted() && audioOut();
  if (!out) return;
  const { ctx, bus } = out;
  if (ctx.state === "suspended") ctx.resume();
  const notes = fresh ? [660, 880, 1320] : [520];
  notes.forEach((freq, i) => {
    const at = ctx.currentTime + i * 0.09;
    const tone = ctx.createOscillator(), level = ctx.createGain();
    tone.type = "sine";
    tone.frequency.value = freq;
    level.gain.setValueAtTime(0.0001, at);
    level.gain.linearRampToValueAtTime(fresh ? 0.25 : 0.12, at + 0.02);
    level.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    tone.connect(level).connect(bus);
    tone.start(at);
    tone.stop(at + 0.55);
  });
}
