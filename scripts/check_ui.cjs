// Optional, local smoke tests. Start the static site on 8765 and run with Playwright installed.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const clubs = require("../data/orgs.json").filter(o => o.status !== "removed");

async function check(page, mobile) {
  const get = selector => page.locator(selector);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  // Simulate unavailable clipboard permission without writing to the machine's clipboard.
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto("/");
  await get('#results[aria-busy="false"]').waitFor();
  const total = clubs.filter(o => o.org_type !== "office_program").length;
  assert.match(await get("#count").textContent(), new RegExp(total.toLocaleString("en-US")));
  assert((await get(".row").count()) < total, "rows should load progressively");

  await page.keyboard.press("/");
  assert(await get("#q").evaluate(input => input === document.activeElement));
  await get("#q").fill("robotics");
  await get("#q").press("Enter");
  const first = get(".row").first();
  const id = await first.getAttribute("data-id");
  const name = await first.locator(".name").textContent();
  assert(await first.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Enter");
  await get("#card").waitFor();
  assert.equal(await get("#card-title").textContent(), name);
  assert.equal(decodeURIComponent(new URL(page.url()).hash.slice(1)), id);
  assert.equal(await get("#card .primary").count(), 1);
  await get("#card .copy-link").click();
  const share = new URL(await get("#manual-link").inputValue());
  assert.equal(decodeURIComponent(share.hash.slice(1)), id);
  assert.equal(share.search, "");
  await get("#card .save").click();
  await page.goBack();
  await get("#card").waitFor({state: "hidden"});
  assert.equal(await get("#q").inputValue(), "robotics");
  assert(await first.evaluate(el => el === document.activeElement));
  await page.goForward();
  await get("#card").waitFor();
  await page.keyboard.press("Escape");
  await get("#card").waitFor({state: "hidden"});
  await get("#saved").click();
  assert.equal(await get(".row").count(), 1);
  assert.equal(await first.getAttribute("data-id"), id);
  await get(".save").first().click();
  await get("#reset-results").click();

  await get("#filter-button").click();
  await get("#school").selectOption({label: "HLS"});
  await get("#done").click();
  assert((await get(".row .meta").allTextContents()).every(t => t.includes("HLS")));
  await get("#clear").click();
  await get("#q").fill("qzxjvmnonexistent");
  await get("#reset-results").click();
  await get("#coverage").click();
  assert(await get("#info").isVisible());
  await page.keyboard.press("Escape");

  // Navigate the map by keyboard, then check a cluster, a club, and both levels of Back.
  if (mobile) {
    await get("#tab-list").press("ArrowRight");
    await get("#map").waitFor();
  }
  await get('.glabel[data-group="Arts"]').press("Enter");
  await get('.tlabel[data-theme="Dance"]').waitFor();
  await get('.tlabel[data-theme="Dance"]').press("Enter");
  await get("#detail").waitFor();
  await get(".node").first().click();
  await get("#card").waitFor();
  await get("#card .close").click();
  await get("#card").waitFor({state:"hidden"});
  assert.equal(await get("#detail-title").textContent(), "Dance");
  await page.keyboard.press("Escape");
  await get("#detail").waitFor({state:"hidden"});
  await page.keyboard.press("Escape");
  assert.equal(await get('.chip[aria-pressed="true"]').getAttribute("data-g"), "");
  if (mobile) await get("#tab-list").click();

  // Opening a row loaded in a later batch must not reset progress through the directory.
  await get("#results").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.waitForFunction(() => document.querySelectorAll(".row").length > 40);
  const later = get(".row").nth(50);
  await later.scrollIntoViewIfNeeded();
  const scroll = await get("#results").evaluate(el => el.scrollTop);
  await later.click();
  await get("#card .close").click();
  await get("#card").waitFor({state:"hidden"});
  assert.equal(await get("#results").evaluate(el => el.scrollTop), scroll);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);

  // Check the most crowded area with only a short phone screen available.
  if (page.viewportSize().width === 375) {
    await page.setViewportSize({ width: 320, height: 640 });
    await get("#tab-map").click();
    await get('.glabel[data-group="Culture & identity"]').press("Enter");
    const labels = await get(".tlabel text:visible").evaluateAll(nodes => nodes.map(node => {
      const { left, right, top, bottom } = node.getBoundingClientRect();
      return { name: node.textContent, left, right, top, bottom };
    }));
    assert(labels.length > 1);
    for (const [i, a] of labels.entries()) {
      assert(a.left >= 0 && a.right <= 320, a.name);
      for (const b of labels.slice(i + 1)) {
        assert(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
          `Overlapping labels: ${a.name} and ${b.name}`);
      }
    }
  }
  assert.deepEqual(errors, []);
}

async function main() {
  const browser = await chromium.launch();
  try {
    for (const width of [375, 768, 1440]) {
      const page = await browser.newPage({
        baseURL: "http://127.0.0.1:8765",
        viewport: { width, height: 900 },
        reducedMotion: width === 768 ? "no-preference" : "reduce",
      });
      page.setDefaultTimeout(5000);
      await check(page, width <= 860);
      await page.close();
      console.log(`Passed at ${width}px`);
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
