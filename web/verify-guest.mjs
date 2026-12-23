import { chromium } from "playwright";
import assert from "node:assert/strict";
import { globSync } from "node:fs";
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
const url = process.argv[2];
assert(/^https:\/\//.test(url) || /^http:\/\/127\.0\.0\.1:\d+\/$/.test(url));

async function check(mobile) {
  const ctx = await browser.newContext(
    mobile
      ? {
          isMobile: true,
          hasTouch: true,
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: 2,
        }
      : { viewport: { width: 1400, height: 900 } },
  );

  assert.equal((await ctx.cookies()).length, 0);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [],
    files = new Set();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (!r.ok() && r.status() !== 304) errors.push([r.status(), r.url()]);
    files.add(new URL(r.url()).pathname.split("/").at(-1));
  });
  page.on("request", (r) => {
    if (!r.url().startsWith(url) || r.method() !== "GET") errors.push(r.url());
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const see = (text) =>
    page
      .getByText(text, { exact: !text.endsWith("by guest") })
      .filter({ visible: true })
      .first()
      .waitFor();
  const q = page.getByLabel("Customer question");
  const button = page.getByLabel("Workspace", { exact: true });
  const answer = page.getByTestId("answer");
  async function ask(question) {
    await q.fill(question);
    await click("Ask");
  }
  async function cite(ws, days) {
    await answer.waitFor({ timeout: 300000 });
    const quote = await answer.innerText();
    assert(quote.includes(days + " days"), quote);
    await page.locator(".citations button").click();
    assert(
      (await page.locator("dialog").innerText()).includes(ws + "-returns · v1"),
    );
    assert.equal(await page.locator("blockquote").innerText(), quote);
    await click("Close");
  }
  const t = Date.now();
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  assert.equal(response.status(), 200);
  assert.equal(page.url(), url);
  if (url.startsWith("https:"))
    assert((await response.securityDetails())?.protocol.startsWith("TLS"));
  await page
    .locator('[data-testid="keyword-answer"],[data-testid="answer"]')
    .first()
    .waitFor();
  console.log("First usable quote (ms)", Date.now() - t);
  await answer.waitFor({ timeout: 300000 });
  console.log(
    mobile ? "Mobile" : "Desktop",
    "cold first result (ms)",
    Date.now() - t,
    (await response.securityDetails())?.protocol,
  );
  for (const f of [
    "minilm.bin",
    "tokenizer.json",
    "index.json",
    "ort.wasm.bundle.min.mjs",
    "ort-wasm-simd-threaded.wasm",
  ])
    assert(files.has(f), f);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await see("Needs review");
  await cite("cedar", 14);
  const original = await q.inputValue();
  await button.selectOption("harbor");
  await cite("harbor", 30);
  assert.equal(await q.inputValue(), original);
  await ask(
    "If my unopened parcel arrived this morning, how many days do I get to send the purchase back?",
  );
  await cite("harbor", 30);
  await button.selectOption("cedar");
  await cite("cedar", 14);
  await ask("Could I get a special graduate discount on an order?");
  await see("Insufficient evidence");
  assert.equal(await answer.count(), 0);
  await ask(original);
  await click("Approve");
  await see("Approved by guest");
  await page.reload({ waitUntil: "domcontentloaded" });
  await answer.waitFor({ timeout: 300000 });
  await see("Approved by guest");
  await click("Review history");
  await see("Approved · cedar-returns · v1");
  await click("Close");
  await button.selectOption("harbor");
  await see("Needs review");
  await click("Reject");
  await see("Rejected by guest");
  await button.selectOption("cedar");
  await see("Approved by guest");
  assert.deepEqual(errors, []);
  console.log(
    "PASS both workspaces, citation equality, paraphrase, refusal, review, reload, scoped decisions, same-origin assets",
  );
  return { page, click, see };
}
try {
  const desktop = await check(false);
  const mobile = await check(true);
  await mobile.click("Reset demo");
  await mobile.click("Clear and reset");
  await mobile.see("Needs review");
  await mobile.click("Review history");
  await mobile.see("No decisions in this workspace yet.");
  await desktop.see("Approved by guest");
  console.log("PASS separate guests and reset");
  const failure = await browser.newPage();
  await failure.route("**/minilm.bin", (r) => r.abort());
  await failure.goto(url);
  await failure.getByText(/MiniLM could not load/).waitFor();
  assert.equal(await failure.getByTestId("answer").count(), 0);
  assert.match(
    await failure.getByTestId("keyword-answer").innerText(),
    /14 days/,
  );
  await failure.getByLabel("Workspace", { exact: true }).selectOption("harbor");
  assert.match(
    await failure.getByTestId("keyword-answer").innerText(),
    /30 days/,
  );
  await failure.unroute("**/minilm.bin");
  await failure.getByRole("button", { name: "Retry" }).click();
  await failure.getByTestId("answer").waitFor({ timeout: 300000 });
  console.log("PASS blocked model and retry");
} finally {
  await browser.close();
}
