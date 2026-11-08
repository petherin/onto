# Front-end views

The browser front end (`static/`) is a shared core plus views. The core
(`api.js`, `views.js`, `ui.js`, `audio.js`, `logic.js`) never imports a view;
views register with `views.js` and listen to its events. `map/` is the
reference view. The core also has `look.js` (what a reality looks like, from
the state) and `seeing.js` (how other observers see), shared by the views
that picture a place (`scene/` and `world/`).

## Adding a view `foo`

1. Create `static/foo/foo.js`:

   ```js
   import { on, registerView } from "../views.js";
   import { runMove } from "../api.js";      // to make moves, if needed

   const root = document.getElementById("foo-view");

   // Every applied state: s is the full /api/state payload, prev the previous
   // session (null at boot/reset), mode the reality transition made (or null).
   on("state", ({ state: s, prev, mode, intensity }) => { /* render s */ });
   on("reset", () => { /* drop anything cached */ });   // optional
   on("theme", () => { /* re-read colours */ });        // optional

   registerView({ id: "foo", label: "foo", icon: "🔭", root });
   ```

   `registerView` also takes `show()` / `hide()` (called on switching) and
   `minimap(on)` (offer an inset of this view while another is active).
2. Add `static/foo/foo.css`, styling only elements inside `#foo-view`.
3. In `static/index.html`: add `<link rel="stylesheet" href="foo/foo.css" />`
   and a `<div id="foo-view">…</div>` block inside `#stage`, beside the others.
   Header buttons that belong to the view get `data-view="foo"` so they only
   show while it is active.
4. In `static/app.js`: add `import "./foo/foo.js";` with the other views.
   Import order is registration order, and the first registered view is the
   default.

## Rules

- Build the view from the `state` payload, never from another view's
  modules. To use another view, go through the registry
  (`findView("map")?.minimap?.(true)`, as `scene/` does) and cope with it being
  absent.
- Keep keyboard handlers inert unless `isActive("foo")` (see `map/input.js`).
  V (switch view) and L (console) belong to the core.
- Don't put a `data-view` attribute on `<body>`: the registry hides every
  `[data-view]` element that isn't the active view. It sets
  `data-active-view` on body instead.

## Dropping a view

Delete its folder, its import in `app.js`, its stylesheet link and its block
in `index.html`, plus any header buttons tagged with its `data-view`. Then
check that the page loads with no console errors, and run the smoke tests
(`make test-e2e`), removing any tests that exercise the dropped view.
