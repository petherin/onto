// Onto Reality Map — the shared page around the views: the header (address,
// axes, cost, energy, objective), the log, the header toggles and help, the
// command buttons, the home confirmation and the console drawer. It knows
// nothing about any view; a theme change is announced ("theme" event) for the
// views to follow.

import { axisActive, escapeHtml, HUD_AXES, modeStyle, TRANSITIONS_BY_COST } from "./logic.js";
import { claim, player, resetMap, run, runMove, state } from "./api.js";
import { emit } from "./views.js";

const brandEl = document.getElementById("brand");
const axesEl = document.getElementById("axes");
const costEl = document.getElementById("cost-value");
const budgetEl = document.getElementById("budget"); // energy pool chip (id kept for CSS)
const budgetValueEl = document.getElementById("budget-value");
const objectiveEl = document.getElementById("objective");
const logEl = document.getElementById("log");
const cmdInput = document.getElementById("cmd");
const confirmEl = document.getElementById("confirm");
const saveBtn = document.getElementById("save-btn");
const questBtn = document.getElementById("quest-btn");
const dailyBtn = document.getElementById("daily-btn");
const gameBtn = document.getElementById("game-btn");
const debtEl = document.getElementById("debt");
const debtFill = document.getElementById("debt-fill");
const debtValue = document.getElementById("debt-value");

let logCount = 0;
// Mirrors stateDTO.Dirty: true when the session has unsaved mutations. Drives
// the save-button indicator and the beforeunload guard.
let dirty = false;

// renderConfirm shows the Confirm/Cancel bar and locks the free-text input
// while the server is awaiting a 'home' confirmation, so the two-step flow is
// obvious and can't be sidestepped by typing an unrelated command.
export function renderConfirm(s) {
  if (s.awaitingHomeConfirm) {
    confirmEl.classList.remove("hidden");
    cmdInput.disabled = true;
  } else {
    confirmEl.classList.add("hidden");
    cmdInput.disabled = false;
  }
}

// ── Header and log ───────────────────────────────────────────────────────────

function badge(label, value, active, extraClass = "") {
  const cls = "badge" + (active ? " active" : "") + (extraClass ? " " + extraClass : "");
  return `<span class="${cls}">${escapeHtml(label)} <b>${escapeHtml(value)}</b></span>`;
}

export function renderHUD(sess) {
  if (!sess) return;
  // The brand label carries the proper onto:// address of the current location
  // (URL form): "onto" and "://" keep their styling, the rest is the address.
  const rest = (sess.ShortOntoAddress || "").replace(/^onto:\/\//, "");
  brandEl.innerHTML = `onto<span>://</span><b class="brand-addr">${escapeHtml(rest)}</b>`;
  brandEl.title = sess.OntoAddress || sess.ShortOntoAddress || "";
  // One chip per reality axis (HUD_AXES), lit while you are away from base.
  const parts = HUD_AXES.map((t) => badge(t.badge, sess[t.axis], axisActive(t, sess[t.axis])));
  axesEl.innerHTML = parts.join("");
  costEl.textContent = Math.round(sess.CumulativeCost || 0);
  renderGame(sess);
}

// renderGame updates the energy chip and objective badge from the session's
// game state. Both are hidden entirely when no energy/target is in force, so a
// non-game session shows only the cost chip.
function renderGame(sess) {
  // The 'new quest' button only re-rolls a quest in game mode; outside game mode
  // there is no energy pool or objective pool to draw from, so disable it. HasEnergy
  // is the game-mode signal — game mode always installs energy, non-game
  // sessions never do.
  if (questBtn) questBtn.disabled = !sess.HasEnergy;
  if (dailyBtn) dailyBtn.hidden = !sess.HasEnergy;
  renderCollapse(sess.Collapse);
  const creditEl = document.getElementById("credit");
  if (creditEl) {
    creditEl.hidden = !sess.CreditOn;
    document.getElementById("credit-value").textContent = sess.Credit || 0;
  }
  if (debtEl) {
    // Reality debt: a bar filling toward the limit, amber once unsettled,
    // red once slipping.
    debtEl.hidden = !sess.DebtOn;
    const debt = sess.Debt || 0, limit = sess.DebtLimit || 100;
    debtFill.style.width = `${Math.min(100, (100 * debt) / limit)}%`;
    debtValue.textContent = Math.round(debt);
    debtEl.dataset.state = sess.DebtState || "steady";
  }
  if (budgetEl) {
    // Zero max energy is not shown at all: no limit is in force (unlimited
    // spending). Finite energy spent down to nothing is shown as
    // "exhausted" — a limit is in force but no money is left — so the two are
    // never confused.
    if (sess.HasEnergy) {
      budgetEl.style.display = "";
      const remaining = sess.RemainingEnergy ?? sess.Energy ?? 0;
      const exhausted = remaining <= 0;
      // No energy comes back while reality debt has you unsettled.
      const halted = sess.DebtOn && sess.DebtState && sess.DebtState !== "steady";
      const regen = halted ? " (no regen)" : sess.RegenPerMove ? " (+".concat(Math.round(sess.RegenPerMove), "/move)") : "";
      budgetValueEl.textContent = (exhausted ? "exhausted" : Math.round(remaining)) + regen;
      budgetEl.classList.toggle("low", exhausted);
      budgetEl.title = (exhausted ? "Energy exhausted — no spending left" : "Energy remaining") +
        ` of ${Math.round(sess.EnergyMax || 0)}` + (sess.Rank ? ` — the pool of a ${sess.Rank}; learn a move to rank up` : "");
      // The traveller's rank, while moves are to be learned, heads the chip.
      const label = document.getElementById("budget-label");
      if (label) label.textContent = sess.Rank ? `${sess.Rank} · energy` : "energy";
    } else {
      budgetEl.style.display = "none";
    }
  }
  if (!objectiveEl) return;
  if (!sess.HasTarget) { objectiveEl.style.display = "none"; return; }
  objectiveEl.style.display = "";
  const target = (sess.TargetShortAddress || "").replace(/^onto:\/\//, "");
  const par = Math.round(sess.Par || 0);
  const count = sess.ObjectiveCount || 0;
  const done = sess.ObjectivesDone || 0;
  const objectives = sess.Objectives || [];
  const current = objectives[Math.min(done, objectives.length - 1)] || {};
  const quest = sess.Quest || {};
  const best = quest.Best ? ` · best ${stars(quest.Best.Stars)} ${Math.round(quest.Best.Cost)}` : "";
  objectiveEl.title = [quest.Label || "Objective"].concat(objectives.map((o, i) => `${o.Reached ? "✓" : i === done ? "→" : " "} ${i + 1}. ${o.Label || o.ShortAddress}`)).join("\n");
  if (sess.Won) {
    objectiveEl.className = "objective won";
    objectiveEl.textContent = `✓ you win — ${stars(sess.Stars)} (${Math.round(sess.CumulativeCost || 0)} / par ${par})${best}`;
  } else if (sess.Carrying) {
    objectiveEl.className = "objective reached";
    objectiveEl.textContent = `${done + 1}/${count}: carrying ${sess.Carrying} — take it home (par ${par})`;
  } else if (sess.ArtefactHere) {
    objectiveEl.className = "objective reached";
    objectiveEl.textContent = `${done + 1}/${count}: ${sess.ArtefactHere.Name} is somewhere here — find it (par ${par})`;
  } else if (sess.ReachedTarget) {
    objectiveEl.className = "objective reached";
    objectiveEl.textContent = `objective ${done + 1}/${count} reached — return home to complete it (par ${par})`;
  } else if (current.Artefact) {
    objectiveEl.className = "objective";
    objectiveEl.textContent = `${done + 1}/${count}: ${current.Label.replace(/^Recover/, "recover")} (par ${par}${best})`;
  } else {
    objectiveEl.className = "objective";
    objectiveEl.textContent = `objective ${done + 1}/${count}: reach ${target} & return home (par ${par})`;
  }
}

// stars renders a 0..3 efficiency rating as filled and empty stars, matching
// the CLI win banner.
function stars(n) {
  n = Math.max(0, Math.min(3, n | 0));
  return "★".repeat(n) + "☆".repeat(3 - n);
}

export function renderLog(s) {
  const hist = (s.session && s.session.History) || [];
  // Only re-render when something changed to avoid flicker/scroll resets.
  const signature = (s.response || "") + "|" + hist.length;
  if (signature === logEl.dataset.sig) return;
  logEl.dataset.sig = signature;
  if (s.response) {
    const div = document.createElement("div");
    div.className = "entry";
    div.textContent = s.response;
    logEl.appendChild(div);
    scrollLog();
    if (++logCount > 40) logEl.removeChild(logEl.firstChild);
  }
}

// scrollLog keeps the newest response in view: the bottom of the whole log
// when the console is open, or the start of the latest entry when it is
// collapsed to a short preview (so a long answer reads from its first line).
function scrollLog() {
  const last = logEl.lastElementChild;
  if (consoleEl && consoleEl.classList.contains("collapsed") && last) logEl.scrollTop = last.offsetTop;
  else logEl.scrollTop = logEl.scrollHeight;
}



// renderQuestButton shows "new quest" only when rolling one can work (an
// objective pool is configured); otherwise the quest is fixed.
export function renderQuestButton(s) {
  if (questBtn) questBtn.hidden = !(s && s.canRollQuest);
}

// renderGameButton shows whether game mode (the energy limit and objectives)
// is on; the button turns it the other way.
export function renderGameButton(s) {
  if (!gameBtn || !s) return;
  const on = !!s.game;
  gameBtn.classList.toggle("on", on);
  gameBtn.setAttribute("aria-pressed", String(on));
  gameBtn.querySelector(".btn-label").textContent = on ? "game on" : "game off";
  gameBtn.title = on
    ? "Game mode is on: energy limit and objectives. Click to turn it off and explore freely."
    : "Game mode is off: no energy limit or objectives. Click to start a fresh game from here.";
}
if (gameBtn) gameBtn.addEventListener("click", () => run(`game ${state && state.game ? "off" : "on"}`));

// renderDirty mirrors stateDTO.Dirty onto the save button (a dot appears when
// there are unsaved mutations) and keeps the module `dirty` flag the
// beforeunload guard reads in sync.
export function renderDirty(s) {
  dirty = !!(s && s.dirty);
  if (saveBtn) saveBtn.classList.toggle("dirty", dirty);
}

// ── Header toggles (theme, labels) and help ──────────────────────────────────

// Theme toggle: flips the colour scheme, persists the choice, and announces it
// ("theme" event) so the views follow the DOM. Dark is the default; the choice is
// remembered across reloads. renderTheme() applies the current state, so calling
// it on load restores a saved light preference before the first paint.
const themeBtn = document.getElementById("theme");
let light = localStorage.getItem("onto.theme") === "light";
function renderTheme() {
  document.body.classList.toggle("light", light);
  emit("theme");
  if (themeBtn) {
    themeBtn.textContent = light ? "☀️" : "🌙";
    themeBtn.title = light ? "Light scheme — click for dark" : "Dark scheme — click for light";
  }
}
if (themeBtn) {
  themeBtn.addEventListener("click", () => {
    light = !light;
    localStorage.setItem("onto.theme", light ? "light" : "dark");
    renderTheme();
  });
}
renderTheme();

// Label-mode toggle: cycles the control buttons between text + icons, text only,
// and icons only, persisting the choice. A mode class on the controls container
// drives the CSS that hides the label or the icon span; the toggle's own glyph
// reflects the current mode.
const LABEL_MODES = ["both", "text", "icons"];
const controlsEl = document.querySelector(".controls");
const labelsBtn = document.getElementById("labels");
let labelMode = localStorage.getItem("onto.labels") || "both";
if (!LABEL_MODES.includes(labelMode)) labelMode = "both";
function renderLabels() {
  if (controlsEl) {
    controlsEl.classList.toggle("labels-text", labelMode === "text");
    controlsEl.classList.toggle("labels-icons", labelMode === "icons");
  }
  if (labelsBtn) {
    labelsBtn.textContent = labelMode === "both" ? "Aa🙂" : labelMode === "text" ? "Aa" : "🙂";
    const desc = labelMode === "both" ? "text + icons" : labelMode === "text" ? "text only" : "icons only";
    labelsBtn.title = `Button labels: ${desc} — click to cycle`;
  }
}
if (labelsBtn) {
  labelsBtn.addEventListener("click", () => {
    labelMode = LABEL_MODES[(LABEL_MODES.indexOf(labelMode) + 1) % LABEL_MODES.length];
    localStorage.setItem("onto.labels", labelMode);
    renderLabels();
  });
}
renderLabels();

// renderCollapse counts down a reality coming apart in the header, so it is
// seen in every view, ticking until it ends or you get out.
let collapseTimer = 0;
function renderCollapse(c) {
  const chip = document.getElementById("collapse-chip");
  if (!chip) return;
  clearInterval(collapseTimer);
  chip.hidden = !c;
  if (!c) return;
  const offset = c.Now - Date.now();
  const tick = () => {
    const left = Math.max(0, Math.ceil((c.EndsAt - (Date.now() + offset)) / 1000));
    document.getElementById("collapse-left").textContent = `${left}s`;
    chip.classList.toggle("final", left <= 10);
  };
  tick();
  collapseTimer = setInterval(tick, 250);
}

// renderCeremony marks a rank gained or proven (the server's RankInfo) with
// a ceremony: the title, what the rank brought and gives, and its trial. It
// stays quiet on the first state seen, so a page load is never a ceremony.
let lastRank = null;
// forgetRank starts afresh, for a change of traveller (no ceremony for that).
export function forgetRank() { lastRank = null; }
export function renderCeremony(s) {
  const info = s && s.session && s.session.RankInfo;
  const prev = lastRank;
  lastRank = info || null;
  if (!info || !prev) return;
  const modal = document.getElementById("rank-modal");
  if (!modal) return;
  let kicker, lines;
  if (info.Level > prev.Level) {
    kicker = "A new rank";
    lines = [
      info.Learned ? `You have learned to <b>${escapeHtml(info.Learned)}</b>.` : "",
      `Your energy pool is <b>${Math.round(info.Pool)}</b>, and full.`,
      info.Advantages ? `Your rank gives ${escapeHtml(info.Advantages)}.` : "",
      `Your trial awaits: <code>trial</code> sets out on it.`,
    ];
  } else if (info.Proven && !prev.Proven && info.Level === prev.Level) {
    kicker = "Trial passed";
    lines = [`You are <b>${escapeHtml(info.Title)} proven</b>.`, "Find the next shard to rank up again (<code>moves</code>)."];
  } else {
    return;
  }
  document.getElementById("rank-kicker").textContent = kicker;
  document.getElementById("rank-title").textContent = kicker === "Trial passed" ? `${info.Title} proven` : info.Title;
  document.getElementById("rank-body").innerHTML = lines.filter(Boolean).map((l) => `<p>${l}</p>`).join("");
  modal.classList.remove("hidden");
}
(function initCeremony() {
  const modal = document.getElementById("rank-modal");
  if (!modal) return;
  const close = () => modal.classList.add("hidden");
  for (const id of ["rank-close", "rank-backdrop"]) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("click", close);
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) close();
  });
})();

// Help modal: an About/Help overlay explaining reality transitions. Its axis
// table is built from the same cost-sorted view the legend uses, so the colours,
// commands, and costs never drift from the map and it reads cheapest-first.
(function initHelp() {
  const modal = document.getElementById("help-modal");
  const openBtn = document.getElementById("help-btn");
  const closeBtn = document.getElementById("help-close");
  const backdrop = document.getElementById("help-backdrop");
  const axesBox = document.getElementById("help-axes");
  if (!modal || !openBtn) return;
  if (axesBox) {
    axesBox.innerHTML = TRANSITIONS_BY_COST.map(({ mode, label, command, cost, what, refs }) => {
      const st = modeStyle(mode);
      const links = (refs || [])
        .map((r) => `<a class="help-ref" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.label)} ↗</a>`)
        .join("");
      const refsRow = links ? `<span class="help-axis-refs">${links}</span>` : "";
      return (
        '<div class="help-axis">' +
        `<i class="line" style="background:rgb(${st.rgb})"></i>` +
        `<span class="help-axis-name">${escapeHtml(label)}</span>` +
        `<span class="cmd-chip" style="border-color:rgba(${st.rgb},0.5);color:rgb(${st.rgb})">${escapeHtml(command)}</span>` +
        `<span class="help-axis-cost">${escapeHtml(cost || "")}</span>` +
        `<span class="help-axis-what">${escapeHtml(what || "")}</span>` +
        refsRow +
        "</div>"
      );
    }).join("");
  }
  // Your traveller: the recovery code, and a form to carry on as another.
  const traveller = document.getElementById("traveller");
  const codeEl = document.getElementById("player-code");
  const claimForm = document.getElementById("claim-form");
  const claimInput = document.getElementById("claim-code");
  const claimMsg = document.getElementById("claim-msg");
  const showTraveller = async () => {
    if (!traveller) return;
    const p = await player();
    traveller.classList.toggle("hidden", !!p.shared || !p.code);
    if (p.code) codeEl.textContent = p.code;
  };
  if (claimForm) {
    claimForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = claimInput.value.trim();
      if (!code) return;
      const err = await claim(code);
      claimMsg.textContent = err || "Welcome back.";
      if (!err) { claimInput.value = ""; await showTraveller(); }
    });
  }
  const open = () => { modal.classList.remove("hidden"); if (claimMsg) claimMsg.textContent = ""; showTraveller(); };
  const close = () => modal.classList.add("hidden");
  openBtn.addEventListener("click", open);
  if (closeBtn) closeBtn.addEventListener("click", close);
  if (backdrop) backdrop.addEventListener("click", close);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) {
      e.preventDefault();
      close();
    }
  });
})();

// Warn before leaving with unsaved mutations, so a branch-heavy session isn't
// lost to an accidental navigation. Armed only while the server reports dirty.
window.addEventListener("beforeunload", (e) => {
  if (!dirty) return;
  e.preventDefault();
  e.returnValue = "";
});

// ── Header buttons and the command line ──────────────────────────────────────

// Commands that legitimately don't move the session (they manage the session or
// map, not the position) are run plainly; everything else goes through runMove so
// a refused transition/travel flashes the button and sounds the blocked cue.
const NON_MOVE_CMDS = new Set(["save", "home", "quest", "daily"]);
document.querySelectorAll("button[data-cmd]").forEach((b) => {
  b.addEventListener("click", () => {
    const cmd = b.dataset.cmd;
    if (NON_MOVE_CMDS.has(cmd.split(" ")[0])) run(cmd);
    else runMove(cmd, b);
  });
});

// Reset map: full server-side reset back to the starting realities (resetMap
// in api.js). Distinct from the view buttons, which only move the camera.
document.getElementById("reset-map").addEventListener("click", resetMap);

document.getElementById("cmdform").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = cmdInput.value.trim();
  cmdInput.value = "";
  if (v) run(v);
});

// Home confirmation: buttons plus y / n / Esc shortcuts, active only while the
// server reports it is awaiting confirmation.
document.getElementById("confirm-yes").addEventListener("click", () => run("y"));
document.getElementById("confirm-no").addEventListener("click", () => run("n"));
window.addEventListener("keydown", (e) => {
  if (!state || !state.awaitingHomeConfirm) return;
  if (e.key === "y" || e.key === "Y") { e.preventDefault(); run("y"); }
  else if (e.key === "n" || e.key === "N" || e.key === "Escape") { e.preventDefault(); run("n"); }
});

// ── Console drawer ───────────────────────────────────────────────────────────
// The log, home confirmation and command line live in a drawer under the map.
// Collapsed it shows just the latest response; expanded (L, or the "log"
// button) it shows the whole log at a height set by dragging its top edge.
const consoleEl = document.getElementById("console");
const consoleToggle = document.getElementById("console-toggle");
function setConsoleOpen(open) {
  consoleEl.classList.toggle("collapsed", !open);
  consoleToggle.textContent = open ? "log ▾" : "log ▴";
  try { localStorage.setItem("onto.console", open ? "1" : "0"); } catch { /* storage blocked */ }
  scrollLog();
}
export function toggleConsole() { setConsoleOpen(consoleEl.classList.contains("collapsed")); }
consoleToggle.addEventListener("click", toggleConsole);
// L opens or closes the console, unless you are typing, holding a modifier, or
// the help dialog or home confirmation owns the keyboard.
window.addEventListener("keydown", (e) => {
  if (e.code !== "KeyL" || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
  const help = document.getElementById("help-modal");
  if ((help && !help.classList.contains("hidden")) || (state && state.awaitingHomeConfirm)) return;
  e.preventDefault();
  toggleConsole();
});
try { setConsoleOpen(localStorage.getItem("onto.console") === "1"); } catch { setConsoleOpen(false); }
(function initConsoleResizer() {
  const resizer = document.getElementById("console-resizer");
  const MIN = 120;      // keep a few log lines
  const MAP_MIN = 240;  // always leave room for the map
  let active = false;
  resizer.addEventListener("mousedown", (e) => {
    e.preventDefault();
    active = true;
    resizer.classList.add("dragging");
    document.body.style.userSelect = "none";
  });
  window.addEventListener("mousemove", (e) => {
    if (!active) return;
    const bottom = consoleEl.getBoundingClientRect().bottom;
    const max = bottom - document.querySelector("main").getBoundingClientRect().top - MAP_MIN;
    consoleEl.style.height = Math.max(MIN, Math.min(max, bottom - e.clientY)) + "px";
  });
  window.addEventListener("mouseup", () => {
    if (!active) return;
    active = false;
    resizer.classList.remove("dragging");
    document.body.style.userSelect = "";
  });
})();

// ── Choosing an observer ─────────────────────────────────────────────────────

// observerNames lists the observers offered by name (the #observer-list
// datalist in index.html), with Human, the way back, first unless you are
// already human. Any other observer can still be typed.
export function observerNames(current = "Human") {
  const names = [...document.querySelectorAll("#observer-list option")].map((o) => o.value);
  return String(current).toLowerCase() === "human" ? names : ["Human", ...names];
}

// observerChips is the observers as buttons to tap (data-observer), the one
// suggested picked out, for the views' observe forms: on a phone a datalist's
// suggestions rarely show, and never once the box holds a name.
export function observerChips(current, suggested) {
  return '<div class="observer-chips">' + observerNames(current)
    .map((n) => `<button type="button" data-observer="${escapeHtml(n)}"${n === suggested ? ' class="suggested"' : ""}>${escapeHtml(n)}</button>`)
    .join("") + "</div>";
}

// typingFirst reports whether a box should take the focus at once: not on a
// touch screen, where the keyboard would cover the choices.
export const typingFirst = () => !(typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
