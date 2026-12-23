/** Browser regression checks for the isolated demo container. No production traffic. */
import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { homedir } from "node:os";
import { chromium } from "playwright";
import axe from "axe-core";
const url = process.argv[2];
assert(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url));
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_BIN ||
    (process.platform === "darwin" && !process.env.PLAYWRIGHT_BROWSERS_PATH
      ? globSync(
          homedir() +
            "/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell",
        )
          .sort()
          .at(-1)
      : undefined),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.setDefaultTimeout(7000);
const btn = (name) => page.getByRole("button", { name, exact: true });
const find = (s) => page.locator(s);
const done = () =>
  find(".layout:not([inert]) main h1").waitFor({ state: "attached" });
const click = async (name) => {
  await btn(name).click();
  await done();
};
const draft = page.getByLabel("Draft reply");
const check = async (screen) => {
  await page.evaluate(() => document.fonts.ready);
  const failed = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return result.violations.map((v) => [
      v.id,
      v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
    ]);
  });
  const overflow = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        "body,header,main,aside,.actions,.ticketHead,.composer,dialog,.queryField",
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
  );
  if (failed.length || overflow.length)
    errors.push({ screen, failed, overflow });
  console.log(
    screen,
    "axe violations",
    failed.length,
    "overflow",
    overflow.length,
  );
};
try {
  await page.goto(url);
  await draft.waitFor();
  await page.evaluate(axe.source);
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [1024, 768],
    [390, 844],
    [320, 650],
  ]) {
    await page.setViewportSize({ width, height });
    await check(width);
    if (width === 1440 || width === 1280 || width === 390) {
      for (const name of ["Approve", "Reject", "Regenerate", "Ask"]) {
        const b = await btn(name).boundingBox();
        assert(
          b && b.y >= 0 && b.y + b.height <= height,
          "control outside viewport: " + name,
        );
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Show evidence");
  await check("mobile evidence");
  await find(".source.cited").click();
  await find("dialog").waitFor();
  await check("source dialog");
  await page.keyboard.press("Escape");
  await find(".source.cited:focus").waitFor();
  await click("Ticket");
  await click("Inbox");
  await check("mobile inbox");
  await page.getByLabel("Filter tickets").selectOption("unread");
  assert.equal(await find("button.ticket").count(), 7);
  await click("Mark visible tickets as read");
  await click("Clear filters");
  await find(".ticket.active").click();
  await draft.waitFor();
  await click("Compare in Harbor");
  assert.match(await draft.inputValue(), /30 days/);
  await click("Compare in Cedar");
  assert.match(await draft.inputValue(), /14 days/);
  await click("Review guide");
  await check("guide");
  await click("Try a question");
  await check("examples");
  await find(".sample").filter({ hasText: "Test a refusal" }).click();
  await click("Ask");
  assert.equal(await find("textarea").count(), 0);
  assert.match(await find(".status").innerText(), /Insufficient evidence/);
  await check("refusal");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.keyboard.press("/");
  assert(
    await find(".search input").evaluate((el) => el === document.activeElement),
  );
  await find(".search input").fill("Maya");
  await find("button.ticket").click();
  await draft.waitFor();
  assert(await btn("Next ticket").isDisabled());
  await click("Clear search");
  await click("Reject");
  await find(".actions strong").waitFor();
  await click("Regenerate");
  await click("Approve");
  assert.equal(await find(".event").count(), 2);
  await find(".actions strong:focus").waitFor();
  await check("decision history");
  await find(".event").last().click();
  await find("dialog").waitFor();
  assert.match(await find("dialog").innerText(), /Rejected/);
  await page.keyboard.press("Escape");
  await find(".event:focus").waitFor();
  await click("Guest privacy");
  await check("privacy");
  await click("Close");
  assert.deepEqual(errors, []);
  console.log(
    "PASS workspace comparison, filtered navigation, keyboard, examples, refusal, review history and accessibility",
  );
} finally {
  if (errors.length) console.log(JSON.stringify(errors).slice(0, 2100));
  await browser.close();
}
