// Onto Reality Map — the views and the events they listen to.
//
// The page has a shared core (the server connection in api.js, the header,
// log and console in ui.js, sound in audio.js) and one or more views that
// show the game: the 3D map (map/) and the scene (scene/). The core never
// imports a view. Instead each view registers itself here and listens for
// the core's events, so a view can be added or removed without touching the
// core:
//
//   on("state", ({ state, prev, mode, intensity }) => …)
//       a new server state was applied. prev is the previous session (null at
//       boot or after a map reset); mode is the reality transition it made,
//       if any, and intensity how dramatic that was (logic.js).
//   on("reset", () => …)      the map was reset: drop anything cached.
//   on("theme", () => …)      the light/dark theme changed.
//
// A view is registered with registerView({ id, label, icon, root, show,
// hide, secret, minimap }):
//   id      a short name ("map"), also its ?<id> unlock parameter if secret
//   label   what the view button says when it offers this view ("map")
//   icon    the button's icon in icon-only mode
//   root    the view's element: shown while it is active, hidden otherwise
//   show / hide   optional, called as the view becomes active or inactive
//   secret  hidden from everyone until unlocked (see below)
//   minimap optional: minimap(on) shows the view as a small inset while
//           another view is active (the map offers this; the scene uses it)
//
// The first view registered is the default. When more than one view is
// available the header's view button and the V key switch to the next one,
// and the choice is remembered per browser. Elements tagged
// data-view="<id>" (for example the map's fit and find-me buttons) are only
// shown while that view is active.
//
// A secret view is offered to nobody until this browser opens the site with
// ?<id> in the address, which unlocks it (remembered) and switches to it;
// ?<id>=0 locks it again. The parameter is removed from the address bar once
// read, so a copied link never passes the switch on.

const listeners = new Map();

// on subscribes fn to a core event; emit calls every subscriber in order.
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, []);
  listeners.get(event).push(fn);
}
export function emit(event, payload) {
  for (const fn of listeners.get(event) || []) fn(payload);
}

const views = [];
let active = null;
const viewBtn = document.getElementById("view-mode");

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

// unlocked reports whether a secret view has been unlocked in this browser,
// applying (and then stripping) a ?<id> or ?<id>=0 in the address.
function unlocked(view) {
  const url = new URL(location.href);
  if (url.searchParams.has(view.id)) {
    const on = url.searchParams.get(view.id) !== "0";
    store.set("onto.unlock." + view.id, on ? "1" : "0");
    if (on) store.set("onto.view", view.id);
    url.searchParams.delete(view.id);
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return store.get("onto.unlock." + view.id) === "1";
}

export function registerView(view) {
  view.available = !view.secret || unlocked(view);
  views.push(view);
}

// availableViews lists the views this browser can switch between.
export function availableViews() { return views.filter((v) => v.available); }
export function activeView() { return active; }
export function isActive(id) { return !!active && active.id === id; }
// findView returns the registered view with the given id, if any.
export function findView(id) { return views.find((v) => v.id === id) || null; }

// switchTo makes the view with the given id active (if it is available),
// remembering the choice.
export function switchTo(id, remember = true) {
  const next = availableViews().find((v) => v.id === id);
  if (!next || next === active) return;
  const prev = active;
  active = next;
  if (prev) {
    if (prev.root) prev.root.hidden = true;
    if (prev.hide) prev.hide();
  }
  if (next.root) next.root.hidden = false;
  if (next.show) next.show();
  for (const el of document.querySelectorAll("[data-view]")) el.hidden = el.dataset.view !== next.id;
  // The active view's id, for styles that depend on it (not data-view, which
  // marks elements belonging to a view).
  document.body.dataset.activeView = next.id;
  if (remember) store.set("onto.view", next.id);
  renderViewButton();
}

// nextView switches to the next available view after the active one.
export function nextView() {
  const list = availableViews();
  if (list.length < 2) return;
  switchTo(list[(list.indexOf(active) + 1) % list.length].id);
}

// renderViewButton shows the view button only when there is somewhere to
// switch to, labelled with the view it would switch to.
function renderViewButton() {
  if (!viewBtn) return;
  const list = availableViews();
  viewBtn.hidden = list.length < 2;
  if (list.length < 2) return;
  const next = list[(list.indexOf(active) + 1) % list.length];
  viewBtn.querySelector(".btn-label").textContent = next.label;
  viewBtn.querySelector(".btn-icon").textContent = next.icon;
  viewBtn.title = `Show the ${next.label} (V)`;
}

// startViews hides every view, then shows the remembered one (or the first
// registered). Called once by app.js after every view module has loaded.
export function startViews() {
  for (const v of views) if (v.root) v.root.hidden = true;
  const remembered = availableViews().find((v) => v.id === store.get("onto.view"));
  const first = remembered || availableViews()[0];
  if (first) switchTo(first.id, false);
}

if (viewBtn) viewBtn.addEventListener("click", nextView);

// V switches view, unless you are typing, holding a modifier, or a dialog
// owns the keyboard.
window.addEventListener("keydown", (e) => {
  if (e.code !== "KeyV" || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
  const help = document.getElementById("help-modal");
  if (help && !help.classList.contains("hidden")) return;
  if (availableViews().length < 2) return;
  e.preventDefault();
  nextView();
});
