// Browser smoke test: load the page in a real browser and play moves, failing on
// any script error. The unit tests (../logic.test.mjs) cover the pure logic; this
// catches what they can't: a module that fails to load or link, a missing
// import, or a handler that throws once it runs against the real DOM.
import { test, expect } from "@playwright/test";

// watchErrors collects uncaught exceptions and console errors for the page.
function watchErrors(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    // The GPU's complaints come as warnings, but each is a drawing bug.
    else if (/GL_INVALID|WebGL: INVALID/.test(msg.text())) errors.push(`WebGL: ${msg.text()}`);
  });
  return errors;
}

// openOnWalk remembers the walk as the chosen view, for the tests that play
// from it (the street is the default).
const openOnWalk = (page) => page.addInitScript(() => {
  if (!localStorage.getItem("onto.view.v3")) localStorage.setItem("onto.view.v3", "world");
});

// showScene switches from the walkable world to the scene; showMap goes on from there to the map.
async function showScene(page) {
  await expect(page.locator("#world-view")).toBeVisible();
  await page.locator("#view-mode").click();
  await expect(page.locator("#scene")).toBeVisible();
  await expect(page.locator("#world-view")).toBeHidden();
}
async function showMap(page) {
  await showScene(page);
  await page.locator("#view-mode").click();
  await expect(page.locator("#map")).toBeVisible();
  await expect(page.locator("#scene")).toBeHidden();
}

// Each test has a browser of its own, so a traveller of its own: a fresh game
// on the built-in map, whatever an earlier test did. (Requests a test makes
// itself go through page.request, which shares the page's cookies, so they
// play the same traveller as the page.)

test("opens on the street, a game of spotting what changed", async ({ page }) => {
  test.setTimeout(60_000); // a long game
  const errors = watchErrors(page);
  // A clear day, so that the only found line in the notes is the count.
  await page.goto("/?weather=clear");
  const view = page.locator("#street-view");
  await expect(view).toBeVisible();
  await expect(view).toHaveAttribute("data-picture", "home");
  await expect(page.locator("#view-mode .btn-label")).toHaveText("walk");
  // The walk's readouts and command box are put away.
  for (const id of ["#axes", "#cost", "#objective", "#daily-btn", "#console"]) await expect(page.locator(id)).toBeHidden();
  await expect.poll(() => page.evaluate(() => {
    const c = /** @type {HTMLCanvasElement} */ (document.getElementById("street-picture"));
    const d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data;
    return d[0] + d[1] + d[2];
  })).toBeGreaterThan(40);

  // Sealed until enough has been found.
  await page.locator('.street-move[data-mode="simulation"]').click();
  await expect(page.locator(".street-said")).toContainText("Find 3 more");

  // Drift, and tap each change where it is in the picture.
  const drift = page.locator('.street-move[data-mode="consensus"]');
  for (let level = 1; level <= 3; level++) {
    await drift.click();
    await expect(page.locator("#street-notes li").first()).toContainText(`consensus ${level}`);
    await page.waitForTimeout(1000); // the crossing
    const points = await page.evaluate(async () => {
      const path = "/street/overlays.js";
      const { OVERLAYS } = await import(path);
      const drawn = "/street/drawn.js";
      const { DRAWN } = await import(drawn);
      const c = /** @type {HTMLCanvasElement} */ (document.getElementById("street-picture"));
      const box = c.getBoundingClientRect(), cw = box.width, ch = box.height;
      const s = Math.min(cw / 900, ch / 1200);
      const spots = (document.getElementById("street-view").dataset.spots || "").split(" ").filter(Boolean);
      return spots.map((v) => {
        const [x, y, w, h] = (OVERLAYS[v] || DRAWN[v]).hit;
        return { x: box.left + (cw - 900 * s) / 2 + (x + w / 2) * s, y: box.top + ch - 1200 * s + (y + h / 2) * s };
      });
    });
    for (const p of points) await page.mouse.click(p.x, p.y);
  }
  await expect(page.locator(".street-found")).not.toContainText("found 0");
  await expect(page.locator('.street-move[data-mode="simulation"]')).not.toHaveClass(/sealed/);

  // Its address is shown, one change can be rewound, and it can go home itself.
  const address = page.locator("#street-address b");
  await expect(address).toContainText("cons:3");
  await page.locator("[data-rewind]").click();
  await expect(address).toContainText("cons:2");
  await page.waitForTimeout(1000);
  await page.locator("[data-home]").click();
  await expect(page.locator("#street-home")).toBeHidden({ timeout: 10000 });
  await expect(address).not.toContainText("cons:");

  // Another observer's eyes change the picture itself.
  await page.locator('.street-move[data-mode="observer"]').click();
  await page.locator('input[aria-label="Observer"]').fill("bat");
  await page.locator('input[aria-label="Observer"]').press("Enter");
  await expect(page.locator("#street-view")).toHaveAttribute("data-seeing", "echo");
  await page.waitForTimeout(1000);
  await page.locator("[data-home]").click();
  await expect(page.locator("#street-home")).toBeHidden({ timeout: 10000 });

  // Leaving for the walk asks first, and saying no stays put.
  page.once("dialog", (d) => d.dismiss());
  await page.locator("#view-mode").click();
  await expect(page.locator("#street-view")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.locator("#view-mode").click();
  await expect(page.locator("#world-view")).toBeVisible();
  await page.locator("#view-mode").click(); // to the scene
  await page.locator("#view-mode").click(); // to the map
  await page.locator("#view-mode").click(); // and back to the street
  await expect(page.locator("#street-view")).toBeVisible();

  // The finds are kept, and there is nowhere to walk.
  const found = await page.locator(".street-found").textContent();
  await page.reload();
  await expect(page.locator(".street-found")).toHaveText(found || "");
  await expect(page.locator('#street-view [data-command^="travel "]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("loads and plays a move from the command line", async ({ page }) => {
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");

  // The HUD, legends and help are filled in by the modules once state arrives.
  await expect(page.locator("#axes .badge")).toHaveCount(7);
  await expect(page.locator("#brand .brand-addr")).not.toBeEmpty();
  await expect(page.locator("#legend-transitions .legend-item")).toHaveCount(8);
  await expect(page.locator("#legend-shells .legend-item")).toHaveCount(3);
  await expect(page.locator("#help-axes .help-axis").first()).toBeAttached();

  const quantum = page.locator("#axes .badge", { hasText: "quantum" });
  await expect(quantum).toHaveText("quantum Q0");
  const cost = page.locator("#cost-value");
  await expect(cost).toHaveText("0");

  // A quantum shift typed into the console moves you into a new branch.
  await page.fill("#cmd", "shift");
  await page.press("#cmd", "Enter");
  await expect(quantum).toHaveText("quantum Q1");
  await expect(quantum).toHaveClass(/active/);
  await expect(cost).not.toHaveText("0");
  await expect(page.locator("#log .entry").last()).not.toBeEmpty();

  // Let a few frames run the transition effect and the redraw.
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test("plays a move by picking a ghost on the map", async ({ page }) => {
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  await expect(page.locator("#axes .badge")).toHaveCount(7);
  await showMap(page);
  // The axis badges show the reality you are in; a ghost move changes one.
  const axes = page.locator("#axes");
  const before = await axes.textContent();

  // Centre the camera on where you are (C), so the ring of ghost moves sits
  // around the middle of the canvas, then let the flight and layout settle.
  const map = page.locator("#map");
  await map.click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("KeyC");
  await page.waitForTimeout(2000);

  // Sweep rings around the centre until the inspector describes a ghost move
  // that can be made straight away ("double-click to go", not "to choose").
  // The sweep runs inside the page in one go: a synthetic mousemove at each
  // point runs the map's hover handler, which updates the inspector at once.
  // (Moving the real mouse point by point costs a round trip per point and
  // could take most of the test's time on a slow CI machine.)
  const inspector = page.locator("#inspector");
  const ghost = await page.evaluate(() => {
    const canvas = document.getElementById("map");
    const insp = document.getElementById("inspector");
    const b = canvas.getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    for (let r = 16; r <= 140; r += 3) {
      for (let a = 0; a < 360; a += 3) {
        const x = cx + r * Math.cos((a * Math.PI) / 180);
        const y = cy + r * Math.sin((a * Math.PI) / 180);
        canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
        const text = insp.textContent;
        if (/new .* reality/.test(text) && /to go/.test(text)) return { x, y };
      }
    }
    return null;
  });
  expect(ghost, "no ghost move found around your location").not.toBeNull();

  // Click selects the ghost, then Enter makes its move (as a double-click
  // would; Enter acts on the selection, so it can't miss a ghost that drifted).
  await page.mouse.click(ghost.x, ghost.y);
  await expect(inspector).toContainText("or Enter to go");
  await page.keyboard.press("Enter");
  await expect(axes).not.toHaveText(before);
  await expect(page.locator("#cost-value")).not.toHaveText("0");

  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test("switches through the views from the walk", async ({ page }) => {
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  await expect(page.locator("#axes .badge")).toHaveCount(7);

  // From the walk, the view button offers the scene next.
  await expect(page.locator("#world-view")).toBeVisible();
  await expect(page.locator("#view-mode")).toBeVisible();
  await expect(page.locator("#view-mode .btn-label")).toHaveText("scene");
  await expect(page.locator("#view-fit")).toBeHidden();

  // The button goes on through the scene to the map, whose own buttons
  // appear, and the choice survives a reload; V goes round to the world.
  await showMap(page);
  await expect(page.locator("#view-fit")).toBeVisible();
  await page.reload();
  await expect(page.locator("#map")).toBeVisible();
  await expect(page.locator("#world-view")).toBeHidden();
  await page.locator("#map").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("KeyV");
  await expect(page.locator("#street-view")).toBeVisible();
  page.once("dialog", (d) => d.accept()); // leaving the street asks first
  await page.keyboard.press("KeyV");
  await expect(page.locator("#world-view")).toBeVisible();

  // There is no address switch: ?scene is just ignored.
  await page.goto("/?scene=0");
  await expect(page.locator("#world-view")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the game button turns the energy limit off and on", async ({ page }) => {
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  const game = page.locator("#game-btn");
  const energy = page.locator("#budget");
  await expect(game).toHaveText(/game on/);
  await expect(game).toHaveAttribute("aria-pressed", "true");
  await expect(energy).toBeVisible();
  await expect(page.locator("#objective")).toBeVisible();

  // Off: no energy chip, no objective, and a move the pool could never cover
  // (a universe hop costs 5,000 against a pool of 1,000) goes through.
  await game.click();
  await expect(game).toHaveText(/game off/);
  await expect(game).toHaveAttribute("aria-pressed", "false");
  await expect(energy).toBeHidden();
  await expect(page.locator("#objective")).toBeHidden();
  await page.fill("#cmd", "universe");
  await page.press("#cmd", "Enter");
  await expect(page.locator("#axes .badge", { hasText: "universe" })).toHaveText("universe U1");

  // On again: a fresh game from here, with a full pool.
  await game.click();
  await expect(game).toHaveText(/game on/);
  await expect(energy).toBeVisible();
  await expect(energy).toContainText("1000");
  expect(errors).toEqual([]);
});

test("plays moves from the scene view", async ({ page }) => {
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  await showScene(page);

  // The scene shows where you are, with no reality notes at home.
  await expect(page.locator("#view-mode")).toBeVisible();
  await expect(page.locator("#scene-title")).toHaveText("Home");
  await expect(page.locator("#scene-notes")).toBeHidden();
  // The picture paints the place as it is in base reality: nothing changed.
  const picture = page.locator("#scene-picture");
  await expect(picture).toHaveAttribute("data-place", "home");
  await expect(picture).toHaveAttribute("data-visuals", "");

  // Hovering a rift shows its peek; taking it lands in a reality that has
  // exactly what the peek promised.
  const rift = page.locator('.scene-rift[data-mode="quantum"]');
  await rift.hover();
  const peek = (await page.locator("#scene-peek").textContent()).replace(/^\S+\s*/u, "").trim();
  expect(peek.length).toBeGreaterThan(10);
  await rift.click();
  await expect(page.locator("#axes .badge", { hasText: "quantum" })).toHaveText("quantum Q1");
  const note = page.locator("#scene-notes li").first();
  await expect(note).toContainText("quantum Q1");
  await expect(note).toContainText(peek);
  // The picture shows the change the note describes, and is painted.
  await expect(picture).toHaveAttribute("data-visuals", /\S/);
  const painted = await picture.evaluate((c) => {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) lit++;
    return lit;
  });
  expect(painted).toBeGreaterThan(100);
  await expect(page.locator('.scene-rift.back[data-command="shift back"]')).toBeVisible();

  // The observer rift offers the observers as buttons: tapping one is the
  // move (a datalist's suggestions rarely show on a phone).
  await page.locator('.scene-rift[data-mode="observer"]').click();
  const chips = page.locator("#scene-peek .observer-chips button");
  await expect(chips.first()).toBeVisible();
  expect(await chips.count()).toBeGreaterThan(10);
  await chips.filter({ hasText: /^Bat$/ }).click();
  await expect(page.locator("#axes .badge", { hasText: "observer" })).toHaveText("observer bat"); // one spelling, whatever the button says

  // A door is ordinary travel within this reality.
  const door = page.locator(".scene-door[data-travel]").first();
  const dest = (await door.locator(".door-name").textContent()).trim();
  await door.click();
  await expect(page.locator("#scene-title")).toHaveText(dest);

  // V switches to the next view, the map, and the choice survives a reload;
  // V twice more comes round through the walkable world to the scene.
  await page.locator("body").click({ position: { x: 5, y: 200 } });
  await page.keyboard.press("KeyV");
  await expect(page.locator("#scene")).toBeHidden();
  await expect(page.locator("#map")).toBeVisible();
  // The moves above left unsaved changes, so leaving asks first; say yes.
  page.on("dialog", (d) => d.accept());
  await page.reload({ waitUntil: "load" });
  await expect(page.locator("#scene-title")).not.toBeEmpty();
  await expect(page.locator("#map")).toBeVisible();
  await page.locator("#map").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("KeyV");
  await expect(page.locator("#street-view")).toBeVisible();
  await page.keyboard.press("KeyV");
  await page.keyboard.press("KeyV");
  await expect(page.locator("#scene")).toBeVisible();

  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

// The 3D world's tests draw with three.js on the CPU (no GPU here): two at
// once starve each other of time, so these run one after another, in a
// worker of their own, while the lighter tests run alongside.
test.describe("the 3D world", () => {
test.describe.configure({ mode: "default" });

test("draws the 3D world with three.js, through a change of reality", async ({ page }) => {
  // three.js even where WebGL is drawn in software (as on CI), which would
  // otherwise keep plain WebGL: too slow there to walk about, but enough to
  // see it take over and draw.
  test.setTimeout(90000);
  const errors = watchErrors(page);
  await openOnWalk(page);
  // In the rain, so the wet ground and puddles are drawn too.
  await page.goto("/?renderer=three&weather=rain");
  const view = page.locator("#world-view");
  await expect(view).toBeVisible();
  await expect(page.locator("#world-title")).toHaveText("Leeds/Home");
  test.skip(await view.evaluate((v) => v.walkState().renderer) === "canvas", "no WebGL2 here");
  await expect.poll(() => view.evaluate((v) => v.walkState().renderer), { timeout: 30_000 }).toBe("three");
  const drawn = () => view.evaluate((v) => {
    const c = v.querySelector("#world-canvas"), gs = v.querySelectorAll(".world-gl");
    return gs.length === 1 && !gs[0].hidden && gs[0].width === c.width && gs[0].height === c.height && c.width > 0;
  });
  await expect.poll(drawn).toBe(true);
  // People out walking are figures, not sprites.
  const life = await view.evaluate((v) => v.walkState().life);
  if (life.strollers) expect(life.figures).toBe(true);

  // A new reality is a new world for it to build.
  await page.fill("#cmd", "shift");
  await page.press("#cmd", "Enter");
  // Drawn by the CPU (no GPU here), with other tests running alongside, the
  // new world can take a while to build.
  await expect(page.locator("#world-title")).toHaveText("Q1/Leeds/Home", { timeout: 15000 });
  await page.waitForTimeout(3000);
  expect(await view.evaluate((v) => v.walkState().renderer)).toBe("three");
  await expect.poll(drawn).toBe(true);

  // The GPU drops the drawing (as phones do, short of memory): plain WebGL
  // takes over, not the canvas, and draws.
  await view.evaluate((v) => v.querySelector(".world-gl").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
  await expect.poll(() => view.evaluate((v) => v.walkState().renderer), { timeout: 10_000 }).toBe("webgl");
  await expect.poll(drawn).toBe(true);
  expect(errors.filter((e) => !/CONTEXT_LOST/.test(e))).toEqual([]);
});

test("a rift ahead shows the reality it leads to", async ({ page }) => {
  // Previews show at quality 0 and 1; pinned at 1, even where WebGL is drawn
  // in software (slow there, so the waits are long).
  test.setTimeout(120000);
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/?renderer=three&quality=1");
  const view = page.locator("#world-view");
  await expect(page.locator("#world-title")).toHaveText("Leeds/Home");
  test.skip(await view.evaluate((v) => v.walkState().renderer) === "canvas", "no WebGL2 here");
  await expect.poll(() => view.evaluate((v) => v.walkState().renderer), { timeout: 30_000 }).toBe("three");
  const rift = await view.evaluate((v) => v.walkState().portals.find((p) => p.command === "hubble"));
  await view.evaluate((v, pose) => v.walkPose(pose), { x: rift.x + Math.sin(rift.yaw) * 4, z: rift.z + Math.cos(rift.yaw) * 4, yaw: rift.yaw + Math.PI, pitch: 0 });
  await expect.poll(() => view.evaluate((v) => v.walkState().previews), { timeout: 60_000 }).toContain("hubble");
  expect(errors).toEqual([]);
});

test("walking through a rift near its rim takes it", async ({ page }) => {
  test.setTimeout(60000);
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  const view = page.locator("#world-view");
  await expect(page.locator("#world-title")).toHaveText("Leeds/Home");
  const rift = await view.evaluate((v) => v.walkState().portals.find((p) => p.command === "shift"));
  // Two metres in front of it and a metre off its middle, facing through.
  const nx = Math.sin(rift.yaw), nz = Math.cos(rift.yaw), ax = Math.cos(rift.yaw), az = -Math.sin(rift.yaw);
  await view.evaluate((v, pose) => v.walkPose(pose), { x: rift.x + nx * 2 + ax * 1.0, z: rift.z + nz * 2 + az * 1.0, yaw: rift.yaw + Math.PI, pitch: 0 });
  await page.waitForTimeout(300);
  await page.locator("#world-canvas").focus();
  await page.keyboard.down("KeyW");
  await expect(page.locator("#world-title")).toHaveText("Q1/Leeds/Home", { timeout: 15000 });
  await page.keyboard.up("KeyW");
  expect(errors).toEqual([]);
});

test("walks through a rift and a gate in the 3D world", async ({ page }) => {
  // The walks take real time: some twenty metres to the rift, more to the gate.
  test.setTimeout(90000);
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  await expect(page.locator("#axes .badge")).toHaveCount(7);
  const view = page.locator("#world-view");
  await expect(view).toBeVisible();
  await expect(page.locator("#world-title")).toHaveText("Leeds/Home");

  // The world is drawn: by the GPU on its own canvas underneath (sized to
  // the view), or on the 2D canvas, with sky above and ground below.
  await expect.poll(() => view.evaluate((v) => {
    const c = v.querySelector("#world-canvas");
    if (v.walkState().renderer !== "canvas") {
      const gs = v.querySelectorAll(".world-gl");
      const g = gs[0];
      return gs.length === 1 && !g.hidden && g.width === c.width && g.height === c.height && g.width > 0;
    }
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const at = (x, y) => d.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 3).join(",");
    return at(4, 4) !== at(4, c.height - 4) && d[3] > 0;
  })).toBe(true);

  // The game's objective (Q2 of home) puts the beacon over the quantum rift.
  await expect.poll(() => view.evaluate((v) => v.walkState().beacon)).toBe("shift");

  // Walking into the quantum rift (as clicking it does) shifts the reality
  // around you.
  expect(await view.evaluate((v) => v.walkInto("shift"))).toBe(true);
  await expect(page.locator("#axes .badge", { hasText: "quantum" })).toHaveText("quantum Q1", { timeout: 30000 });
  await expect(page.locator("#world-title")).toHaveText("Q1/Leeds/Home");

  // After the crossing the controls still answer: a step aside with the
  // keyboard, and a turn with a drag.
  const before = await view.evaluate((v) => v.walkState().player);
  await page.locator("#world-canvas").focus();
  await page.keyboard.down("KeyA");
  await expect.poll(() => view.evaluate((v, b) => Math.hypot(v.walkState().player.x - b.x, v.walkState().player.z - b.z), before)).toBeGreaterThan(0.2);
  await page.keyboard.up("KeyA");
  const box = await page.locator("#world-canvas").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 3, { steps: 6 });
  await page.mouse.up();
  // A mouse turns the way it moves: dragging right turns right.
  await expect.poll(() => view.evaluate((v, b) => v.walkState().player.yaw - b.yaw, before)).toBeGreaterThan(0.2);

  // A finger pushes the scene the other way: drag left and the view turns
  // right; drag down and it tilts up.
  const cdp = await page.context().newCDPSession(page);
  const touchDrag = async (fx, fy, tx, ty) => {
    const at = (x, y) => [{ x: box.x + x, y: box.y + y, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(fx, fy) });
    for (let i = 1; i <= 6; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(fx + ((tx - fx) * i) / 6, fy + ((ty - fy) * i) / 6) });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const beforeTouch = await view.evaluate((v) => v.walkState().player);
  const cx = box.width / 2, cy = box.height / 3;
  await touchDrag(cx, cy, cx - 80, cy);
  await expect.poll(() => view.evaluate((v, b) => v.walkState().player.yaw - b.yaw, beforeTouch)).toBeGreaterThan(0.2);
  await touchDrag(cx, cy, cx, cy + 60);
  await expect.poll(() => view.evaluate((v, b) => v.walkState().player.pitch - b.pitch, beforeTouch)).toBeGreaterThan(0.1);

  // Walking through the gate to the station takes you there, in this reality.
  const gate = await view.evaluate((v) => v.walkState().portals.find((p) => p.kind === "door" && p.title.includes("Station")).command);
  expect(await view.evaluate((v, c) => v.walkInto(c), gate)).toBe(true);
  await expect(page.locator("#world-title")).toHaveText("Q1/Leeds/Station", { timeout: 40000 });
  expect(await view.evaluate((v) => v.walkState().portals.some((p) => p.kind === "door" && p.title.includes("Home")))).toBe(true);

  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});
});

test("sets out on the day's expedition and finds the first artefact by walking to it", async ({ page }) => {
  test.setTimeout(90000);
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  const view = page.locator("#world-view");
  await expect(page.locator("#world-title")).toHaveText("Leeds/Home");
  await page.fill("#cmd", "daily");
  await page.press("#cmd", "Enter");
  await expect(page.locator("#objective")).toContainText("recover");
  // Reality debt shows beside the energy, and builds as you go out.
  await expect(page.locator("#debt")).toBeVisible();
  await expect(page.locator("#debt-value")).toHaveText("0");

  // To where the first artefact lies (by the server's moves: the walk there
  // is another test's business).
  const exec = async (command) => (await (await page.request.post("/api/execute", { data: { command } })).json()).session;
  let sess = await exec("where");
  // The artefact is described by a clue; no beacon until it's solved. A hint
  // gives it away.
  expect(sess.Objectives[0].Solved).toBe(false);
  expect(sess.Goal).toBe(null);
  sess = await exec("hint");
  expect(sess.Objectives[0].Solved).toBe(true);
  const goal = sess.Goal;
  for (let i = 0; i < Number(goal.Quantum.slice(1)); i++) sess = await exec("shift");
  for (let i = 0; i < goal.Simulation; i++) sess = await exec("simulate");
  for (let i = 0; i < goal.Consensus; i++) sess = await exec("drift");
  if (goal.Observer !== "Human") sess = await exec(`observe ${goal.Observer}`);
  if (goal.Location !== "Home") sess = await exec(`travel ${goal.Location}`);
  expect(sess.ArtefactHere).toBeTruthy();
  await page.reload();

  // It lies hidden about the place; walk up to it and it is taken.
  await expect.poll(() => view.evaluate((v) => v.walkState().artefact), { timeout: 30_000 }).toBeTruthy();
  const a = await view.evaluate((v) => v.walkState().artefact);
  expect(a.name).toBe(sess.ArtefactHere.Name);
  await view.evaluate((v, p) => v.walkPose({ x: p.x + 1, z: p.z, yaw: -Math.PI / 2, pitch: 0 }), a);
  await expect(page.locator("#objective")).toContainText("carrying", { timeout: 15_000 });
  if (sess.Debt > 0) await expect(page.locator("#debt-value")).not.toHaveText("0");
  await expect.poll(() => view.evaluate((v) => v.walkState().artefact)).toBe(null);
  expect((await exec("where")).Carrying).toBe(a.name);
  expect(errors).toEqual([]);
});

test("photographs the oddities of another reality for the field journal", async ({ page }) => {
  test.setTimeout(60000);
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  await expect(page.locator("#world-title")).toHaveText("Leeds/Home");
  await expect(page.locator("#world-camera")).toBeVisible();
  await page.fill("#cmd", "shift");
  await page.press("#cmd", "Enter");
  await expect(page.locator("#world-title")).toHaveText("Q1/Leeds/Home");
  // Something odd here, not yet in the journal: the camera says so.
  await expect(page.locator("#world-camera")).toHaveClass(/has-new/);
  await page.locator("#world-camera").click();
  await expect(page.locator("#world-camera")).not.toHaveClass(/has-new/);
  await expect(page.locator("#log")).toContainText("Click");
  expect(errors).toEqual([]);
});

test("a reality coming apart counts down, and getting out in time is a relief", async ({ page }) => {
  test.setTimeout(60000);
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  await expect(page.locator("#world-title")).toHaveText("Leeds/Home");
  // Q2, two drifts from consensus, is unstable (universe.IsUnstable).
  const exec = async (command) => (await (await page.request.post("/api/execute", { data: { command } })).json());
  for (const c of ["shift", "shift", "drift"]) await exec(c);
  const arrived = await exec("drift");
  expect(arrived.response).toContain("coming apart");
  expect(arrived.session.Collapse).toBeTruthy();
  await page.reload();
  await expect(page.locator("#world-peek")).toContainText("coming apart", { timeout: 15000 });
  // Signs no creature's senses can tint away: a banner over the view, and a
  // countdown in the header that every view shows.
  await expect(page.locator("#world-collapse")).toBeVisible();
  await expect(page.locator("#world-collapse")).toContainText("Reality collapsing");
  await expect(page.locator("#collapse-chip")).toBeVisible();
  await expect(page.locator("#collapse-left")).toHaveText(/^\d+s$/);
  await page.screenshot({ path: "test-results/collapse.png" });
  const out = await exec("align");
  expect(out.response).toContain("You're out");
  expect(out.session.Collapse).toBe(null);
  await page.reload();
  await expect(page.locator("#collapse-chip")).toBeHidden();
  await expect(page.locator("#world-collapse")).toBeHidden();
  expect(errors).toEqual([]);
});

test("another you, in a far reality, helps when you walk up to them", async ({ page }) => {
  test.setTimeout(60000);
  const errors = watchErrors(page);
  await openOnWalk(page);
  await page.goto("/");
  await expect(page.locator("#world-title")).toHaveText("Leeds/Home");
  // Q1, one drift from consensus, holds another you with a gift (universe.OtherSelfOf).
  const exec = async (command) => (await (await page.request.post("/api/execute", { data: { command } })).json());
  await exec("shift");
  const there = await exec("drift");
  expect(there.session.Self).toBeTruthy();
  await page.reload();
  const view = page.locator("#world-view");
  await expect.poll(() => view.evaluate((v) => v.walkState().self), { timeout: 30_000 }).toBeTruthy();
  const me = await view.evaluate((v) => v.walkState().self);
  await view.evaluate((v, p) => v.walkPose({ x: p.x + 1.2, z: p.z, yaw: -Math.PI / 2, pitch: 0 }), me);
  await expect(page.locator("#world-peek")).toContainText("Another you", { timeout: 15000 });
  expect((await exec("where")).session.Self.Spoken).toBe(true);
  expect(errors).toEqual([]);
});

test("two travellers each have a game of their own, kept between visits", async ({ browser }) => {
  test.setTimeout(60000);
  const alice = await browser.newContext(), bob = await browser.newContext();
  const run = async (ctx, command) => (await (await ctx.request.post("/api/execute", { data: { command } })).json()).session;
  expect((await run(alice, "shift")).Quantum).toBe("Q1");
  expect((await run(bob, "where")).Quantum).toBe("Q0");

  // Alice's code carries her game to another device.
  const code = (await (await alice.request.get("/api/player")).json()).code;
  expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  const phone = await browser.newContext();
  const page = await phone.newPage();
  await page.goto("/");
  await page.locator("#help-btn").click();
  await expect(page.locator("#player-code")).not.toHaveText(code);
  await page.fill("#claim-code", code);
  await page.locator("#claim-go").click();
  await expect(page.locator("#world-title")).toHaveText("Q1/Leeds/Home");
  await expect(page.locator("#player-code")).toHaveText(code);
  for (const c of [alice, bob, phone]) await c.close();
});

