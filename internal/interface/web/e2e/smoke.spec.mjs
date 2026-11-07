// Browser smoke test: load the map in a real browser and play moves, failing on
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
  });
  return errors;
}

test.beforeEach(async ({ request }) => {
  // Start every test from the built-in map, whatever an earlier test did.
  expect((await request.post("/api/reset", { data: {} })).ok()).toBeTruthy();
});

test("loads the map and plays a move from the command line", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");

  // The HUD, legends and help are filled in by the modules once state arrives.
  await expect(page.locator("#axes .badge")).toHaveCount(7);
  await expect(page.locator("#brand .brand-addr")).not.toBeEmpty();
  await expect(page.locator("#legend-transitions .legend-item").first()).toBeVisible();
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
  await page.goto("/");
  await expect(page.locator("#axes .badge")).toHaveCount(7);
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
  const box = await map.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const inspector = page.locator("#inspector");
  let ghost = null;
  for (let r = 20; r <= 120 && !ghost; r += 6) {
    for (let a = 0; a < 360; a += 6) {
      const x = cx + r * Math.cos((a * Math.PI) / 180);
      const y = cy + r * Math.sin((a * Math.PI) / 180);
      await page.mouse.move(x, y);
      const text = await inspector.textContent();
      if (/new .* reality/.test(text) && /to go/.test(text)) { ghost = { x, y }; break; }
    }
  }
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
