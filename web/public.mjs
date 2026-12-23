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

async function verify(mobile) {
  const page = await browser.newPage(
    mobile
      ? {
          isMobile: true,
          hasTouch: true,
          viewport: { width: 390, height: 844 },
        }
      : { viewport: { width: 1440, height: 920 } },
  );
  page.setDefaultTimeout(45000);
  const bad = [];
  page.on("request", (r) => {
    if (!r.url().startsWith(url) || /minilm|\.wasm|index\.json/.test(r.url()))
      bad.push("unexpected request");
  });
  page.on("pageerror", () => bad.push("script error"));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const draft = page.getByLabel("Draft reply");
  const workspace = page.getByLabel("Workspace", { exact: true });
  const question = page.getByLabel("Ask a policy question", { exact: false });
  const ask = async (text) => {
    await question.fill(text);
    const pending = page.waitForResponse(
      (r) => r.url() === url + "api/questions",
    );
    await button("Ask").click();
    const response = await pending;
    assert(response.ok());
    assert(response.headers()["x-request-id"]);
    const item = await response.json();
    assert.equal(item.retrieval, "semantic");
    assert.equal(item.sources.length, 3);
    return item;
  };
  try {
    const home = await page.goto(url);
    assert.equal(home.status(), 200);
    if (url.startsWith("https:"))
      assert((await home.securityDetails()).protocol.startsWith("TLS"));
    await draft.waitFor();
    assert.match(await draft.inputValue(), /14 days/);
    assert(await draft.evaluate((e) => e.readOnly));
    assert.equal(await button("Import policy").count(), 0);
    assert.equal(await page.getByLabel("Demo role").count(), 0);
    const q =
      "My unused jacket was delivered today. How many days do I have to return it?";
    for (const [ws, days] of [
      ["harbor", 30],
      ["cedar", 14],
    ]) {
      await workspace.selectOption(ws);
      await page
        .getByText(ws === "cedar" ? "#1048" : "#2048", { exact: true })
        .waitFor();
      const d = await ask(q);
      assert(
        d.answer.includes(days + " days") &&
          d.sources[0].article === ws + "-returns",
      );
      await page.getByText("#" + d.ticket, { exact: true }).waitFor();
      assert.equal(await draft.inputValue(), d.answer);
      await page.locator(".citations button").click();
      assert.equal(await page.locator("blockquote").innerText(), d.answer);
      assert(
        (await page.locator("dialog").innerText()).includes(
          ws + "-returns · v1",
        ),
      );
      await button("Close").click();
    }
    await button("Approve").click();
    await page
      .locator(".actions strong")
      .filter({ hasText: "Approved" })
      .waitFor();
    await page.reload();
    await page
      .locator(".actions strong")
      .filter({ hasText: "Approved" })
      .waitFor();
    const d = await ask("Do you give a student discount?");
    assert.equal(d.status, "abstained");
    await page
      .getByText("Insufficient evidence", { exact: true })
      .filter({ visible: true })
      .first()
      .waitFor();
    assert.equal(await draft.count(), 0);
    assert.deepEqual(bad, []);
    console.log(
      "PASS",
      mobile ? "mobile" : "desktop",
      "React → FastAPI → MiniLM, exact sources, approval after reload and refusal",
    );
  } finally {
    await page.close();
  }
}
try {
  await verify(false);
  await verify(true);
} finally {
  await browser.close();
}
