import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync, globSync } from "node:fs";
import { homedir } from "node:os";
let executablePath = process.env.CHROME_BIN;
if (
  !executablePath &&
  !process.env.PLAYWRIGHT_BROWSERS_PATH &&
  process.platform === "darwin"
) {
  executablePath = globSync(
    homedir() +
      "/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell",
  )
    .sort()
    .at(-1);
}
const browser = await chromium.launch({
  executablePath,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 930 } });
const url = process.argv[2];
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(url));
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(9000);
const label = (name) => page.getByLabel(name, { exact: true });
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const see = (text) =>
  page
    .getByText(text, { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor();
const path = process.env.SCREENSHOTS || ".run/screens";
mkdirSync(path, { recursive: true });
const snapshot = async (name) => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path + "/" + name + ".png" });
};
try {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await see("Needs review");
  const original = await label("Draft reply").inputValue();
  assert.match(original, /14 days/);
  assert.match(await label("Actual generation mode").innerText(), /Extractive/);
  await snapshot("inbox");
  await page.locator(".citations button").click();
  assert.equal(await page.locator("blockquote").innerText(), original);
  await see("cedar-returns · v1 · Passage #1");
  await snapshot("source");
  await page.keyboard.press("Escape");
  await click("Add note");
  await label("Review note").fill(
    "Checked the return window and packaging requirements.",
  );
  await click("Approve");
  await see("Approved by Alex Morgan");
  await snapshot("approved");
  console.log("PASS Cedar 14 days, exact source, approval and review history");
  await label("Workspace").selectOption("harbor");
  await see("#2048");
  assert.match(await label("Draft reply").inputValue(), /30 days/);
  const denied = await page.request.get(url + "/api/tickets/1048");
  assert.equal(denied.status(), 404);
  await snapshot("harbor");
  console.log("PASS Harbor 30 days, Cedar direct access denied with HTTP 404");
  await page.getByText("Student discount", { exact: true }).click();
  await click("Generate draft");
  await see("Insufficient evidence");
  assert.equal(await page.locator("textarea").count(), 0);
  await snapshot("refusal");
  console.log("PASS Unsupported question withheld");
  await page.getByText("Return window for my order", { exact: true }).click();
  await label("Demo role").selectOption("agent");
  await see("Awaiting reviewer decision");
  await label("Draft reply").fill(
    "Hello! " + (await label("Draft reply").inputValue()),
  );
  await click("Save changes");
  await see("v2");
  await label("Demo role").selectOption("reviewer");
  await see("Approve");
  await click("Import policy");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Article key").fill("returns");
  await dialog.getByLabel("Policy title").fill("Return policy");
  await dialog.locator("input[type=file]").setInputFiles({
    name: "returns.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "## Return window\nYou can return unused items within 21 days of delivery. Items must be in their original packaging with proof of purchase.",
    ),
  });
  await dialog.getByRole("button", { name: "Import policy" }).click();
  await see("Source changed");
  assert.equal(
    await page.getByRole("button", { name: "Approve", exact: true }).count(),
    0,
  );
  await snapshot("stale");
  await click("Regenerate");
  await see("Needs review");
  assert.match(await label("Draft reply").inputValue(), /21 days/);
  await click("Reject");
  await see("Rejected by Alex Morgan");
  console.log(
    "PASS Agent edit, reviewer import, stale warning, regeneration and rejection",
  );
  await label("Workspace").selectOption("cedar");
  await see("#1048");
  if (process.env.BROWSER_MODEL) {
    page.setDefaultTimeout(30000);
    await label("Next draft mode").selectOption("grounded");
    await click("Regenerate");
    await page
      .locator("footer")
      .getByText(/Grounded ·/)
      .waitFor();
    await snapshot("grounded");
    await label("Next draft mode").selectOption("validated");
    await click("Regenerate");
    await page.locator(".layout:not([inert])").waitFor();
    assert.match(
      await label("Actual generation mode").innerText(),
      /Validated ·|Extractive/,
    );
    await snapshot("validated");
    await label("Next draft mode").selectOption("extractive");
    await click("Regenerate");
    await page.locator(".layout:not([inert])").waitFor();
    assert.equal(await label("Draft reply").inputValue(), original);
    console.log("PASS Live grounded, validated and extractive mode controls");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await snapshot("mobile");
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await click("Show evidence");
  await page.locator(".source.cited").click();
  assert.equal(await page.locator("blockquote").innerText(), original);
  await click("Close");
  await click("Ticket");
  await click("Inbox");
  await label("Search tickets").fill("no-match");
  await see("Clear filters");
  await page.goto(url + "/docs", { waitUntil: "domcontentloaded" });
  await page.locator(".swagger-ui .opblock").first().waitFor();
  console.log("PASS Interactive OpenAPI documentation");
  assert.deepEqual(errors, []);
  console.log(
    "PASS Mobile navigation, source and search empty state. Chromium " +
      browser.version(),
  );
} finally {
  await browser.close();
}
