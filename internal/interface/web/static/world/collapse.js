// @ts-check
// Onto Reality Map — the signs of a reality coming apart, in the walkable
// world (world.js): closed rifts dark and dead, those about to close
// flickering red, cracks and a quickening red pulse at the edges, the view
// shaking, a rumble and, at the last, an alarm; a banner over the view and
// the countdown along the bottom. It keeps to the server's clock, so the
// rifts close when the server closes them.

import { project, toCamera } from "./engine.js";

const TAU = Math.PI * 2;

// createCollapse returns the collapse's signs, drawn on canvas (through ctx)
// with sound, the banner element and the GPU's canvas (glCanvas()), calling
// finish once the end has come so the server throws the traveller out:
// sync(collapse) keeps to the server's clock, closed(portal, collapse) says
// whether a rift has closed, draw(cam, warp, t, world, collapse) draws the
// signs, hint(world, collapse) is the countdown's line.
export function createCollapse({ canvas, ctx, sound, reduced, banner, glCanvas, finish }) {
  // The server's clock, as the last state gave it (its time less ours), so the
  // countdown and the rifts closing keep to the server's schedule.
  let serverOffset = 0;
  const serverNow = () => Date.now() + serverOffset;
  // The command that takes each rift, as the server's collapse names it.
  const RIFT_KEY = { quantum: "shift", hubble: "hubble", universe: "universe", math: "mathematical", simulation: "simulate", consensus: "drift", observer: "observe", time: "time" };
  const riftKey = (p) => (p.back ? p.command : RIFT_KEY[p.mode] || p.command);
  // riftClosed reports whether a rift has closed in the collapse under way.
  function riftClosed(p, c) {
    if (!c || p.kind !== "rift") return false;
    const at = c.Closes[riftKey(p)];
    return at !== undefined && serverNow() >= at;
  }
  let collapseSent = 0;

  // collapseFx shows a reality coming apart: closed rifts dark and dead,
  // those about to close flickering red, the edges of the view reddening and
  // cracking, debris falling and the view shaking as the end nears, a rumble
  // growing and, at the last, an alarm; and at the end, it asks the server to
  // finish it. The cracks are white edged in black, and the banner over the
  // view (collapseBanner) is plain HTML, so whatever tints a creature's senses
  // put on the world, the signs still stand out.
  function collapseFx(cam, warp, t, world, c) {
    collapseBanner(c);
    if (!c) { sound.quake(0); shake(0); return; }
    const now = serverNow(), left = Math.max(0, c.EndsAt - now);
    const span = Math.max(1000, c.EndsAt - (c.StartAt || c.EndsAt - 60000));
    const k = Math.max(0, Math.min(1, 1 - left / span));
    sound.quake(Math.max(0.15, k));
    if (left < 15000) sound.alarm(1 - left / 15000);
    shake(reduced ? 0 : 1.5 + 6 * k);
    const W = canvas.width, H = canvas.height;
    ctx.save();
    for (const p of world.portals) {
      if (p.kind !== "rift") continue;
      const at = c.Closes[riftKey(p)];
      if (at === undefined) continue;
      const q = [p.x, (p.y || 0) + p.h / 2 + 0.3, p.z], w = warp ? warp(q) : q;
      const v = toCamera(cam, w[0], w[1], w[2]);
      if (v[2] < 0.5) continue;
      const [sx, sy] = project(cam, v), r = (p.w * cam.f) / v[2], ry = r * (p.h / 2) / p.w;
      if (now >= at) {
        ctx.fillStyle = "rgba(12,10,16,0.82)";
        ctx.beginPath(); ctx.ellipse(sx, sy, r * 1.05, ry * 1.05, 0, 0, TAU); ctx.fill();
      } else if (at - now < 4000 && !reduced) {
        ctx.strokeStyle = `rgba(255,60,60,${0.4 + 0.4 * Math.sin(t / 60)})`;
        ctx.lineWidth = Math.max(2, r * 0.08);
        ctx.beginPath(); ctx.ellipse(sx, sy, r * 1.1, ry * 1.1, 0, 0, TAU); ctx.stroke();
      }
    }
    // The edges pulse, dark and red, like a heartbeat quickening.
    const beat = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(t / (520 - 320 * k));
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * (0.55 - 0.3 * k), W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, "rgba(120,0,0,0)");
    g.addColorStop(0.7, `rgba(150,10,10,${(0.25 + 0.35 * k) * (0.6 + 0.4 * beat)})`);
    g.addColorStop(1, `rgba(20,0,0,${0.55 + 0.35 * k})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    cracks(W, H, k);
    if (!reduced) {
      ctx.strokeStyle = "rgba(230,220,210,0.5)";
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 10 + 30 * k; i++) {
        const x = ((i * 137.7) % 1) * W + Math.sin(i) * 40, y = ((t / (700 - 300 * k) + i * 0.173) % 1) * H;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 2, y + 10 + 20 * k); ctx.stroke();
      }
    }
    ctx.restore();
    // The end: the server throws you out (once; it answers with the new state).
    if (left === 0 && performance.now() - collapseSent > 5000) {
      collapseSent = performance.now();
      finish();
    }
  }

  // cracks splits the view from its edges: more cracks, reaching further, as
  // the end nears, each white edged in black so it shows over any colour.
  function cracks(W, H, k) {
    const n = 4 + Math.floor(10 * k), reach = 0.12 + 0.3 * k;
    for (const [style, width] of [["rgba(0,0,0,0.85)", 4], ["rgba(255,255,255,0.95)", 1.6]]) {
      ctx.strokeStyle = style; ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const side = i % 4, along = ((i * 0.618) % 1);
        let x = side === 0 ? along * W : side === 1 ? W : side === 2 ? along * W : 0;
        let y = side === 0 ? 0 : side === 1 ? along * H : side === 2 ? H : along * H;
        const dx = (W / 2 - x), dy = (H / 2 - y), len = Math.hypot(dx, dy);
        ctx.moveTo(x, y);
        for (let s = 1; s <= 6; s++) {
          const j = Math.sin(i * 12.9 + s * 78.2) * 0.35;
          x += (dx / len) * (len * reach / 6) - (dy / len) * j * 22;
          y += (dy / len) * (len * reach / 6) + (dx / len) * j * 22;
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
  }

  // shake jiggles the view by up to amp pixels (0: still).
  let shook = false;
  function shake(amp) {
    const gl = glCanvas();
    if (amp <= 0) { if (shook) { canvas.style.transform = ""; if (gl) gl.style.transform = ""; shook = false; } return; }
    const tf = `translate(${((Math.random() - 0.5) * amp).toFixed(1)}px, ${((Math.random() - 0.5) * amp).toFixed(1)}px)`;
    canvas.style.transform = tf;
    if (gl) gl.style.transform = tf;
    shook = true;
  }

  // collapseBanner is the warning over the view while a reality comes apart:
  // plain HTML, high in contrast, untouched by the way a creature sees.
  const bannerEl = banner;
  function collapseBanner(c) {
    if (!bannerEl) return;
    bannerEl.hidden = !c;
    if (!c) return;
    const left = Math.max(0, Math.ceil((c.EndsAt - serverNow()) / 1000));
    const text = `⚠ Reality collapsing — ${left}s`;
    if (bannerEl.textContent !== text) bannerEl.textContent = text;
    bannerEl.classList.toggle("final", left <= 10);
  }

  // collapseHint is the countdown, for the bar along the bottom.
  function collapseHint(world, c) {
    if (!c || !world) return null;
    const left = Math.max(0, Math.ceil((c.EndsAt - serverNow()) / 1000));
    const open = world.portals.filter((p) => p.kind === "rift" && c.Closes[riftKey(p)] !== undefined && !riftClosed(p, c)).length;
    return `This reality is coming apart: ${left}s! ${open ? `${open} ${open === 1 ? "rift is" : "rifts are"} still open here.` : "Every rift here has closed."} Get out, or go home.`;
  }

  return {
    sync(c) { if (c) serverOffset = c.Now - Date.now(); },
    closed: riftClosed,
    draw: collapseFx,
    hint: collapseHint,
  };
}
