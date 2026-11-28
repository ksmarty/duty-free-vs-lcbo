import { chromium } from "/tmp/pw/node_modules/playwright-core/index.mjs";

const URL = "http://localhost:4100/preview/2d5cb5b3e4c0/";
const errors = [];

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

async function open(width, height, label) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[${label}] console: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  await page.goto(URL, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  const info = await page.evaluate(() => {
    const de = document.documentElement;
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const issues = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.right > de.clientWidth + 1 && getComputedStyle(el).position !== "fixed") {
        issues.push(`right+${Math.round(r.right - de.clientWidth)} <${el.tagName.toLowerCase()} class="${el.className}">`);
      }
    }
    return {
      overflowX: de.scrollWidth - de.clientWidth,
      docHeight: de.scrollHeight,
      header: box(".hero"),
      layout: box(".layout"),
      left: box(".col-left"),
      right: box(".col-right"),
      formCard: box(".form-card"),
      verdict: box(".verdict"),
      placeholderCard: box(".col-right .card"),
      results: box(".results"),
      issues: issues.slice(0, 10),
    };
  });
  console.log(`\n=== ${label} ${width}x${height} ===`);
  console.log(JSON.stringify(info));
  await page.screenshot({ path: `/tmp/pw/${label}.png`, fullPage: true });
  return page;
}

const desktop = await open(1440, 1000, "desktop");
await open(390, 844, "mobile");

// --- happy path -------------------------------------------------------------
const page = desktop;
await page.fill("#df-name", "Grey Goose");
await page.fill("#df-price", "45");
await page.fill("#df-volume", "1000");
await page.fill("#df-abv", "40");
await page.click('button:has-text("1 L")');
await page.click('button:has-text("40%")');
await page.waitForTimeout(3000);

const state = await page.evaluate(() => {
  const t = (sel) => document.querySelector(sel)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
  return {
    verdictHead: t(".verdict h2"),
    verdictSub: t(".verdict-sub"),
    rows: [...document.querySelectorAll(".compare-table tbody tr")].map((r) =>
      r.textContent.replace(/\s+/g, " ").trim(),
    ),
    savedLabel: t(".verdict-save"),
    bars: [...document.querySelectorAll(".bar-fill")].map((b) => b.className),
    results: document.querySelectorAll(".result:not(.skeleton)").length,
    selected: t(".result.is-selected .result-name") || t(".result.is-selected"),
    firstResult: t(".result .result-name"),
    placeholder: !!document.querySelector(".verdict-placeholder"),
    copy: document.querySelector(".compare-table tbody")?.textContent?.replace(/\s+/g, " ").trim(),
  };
});
console.log("\n=== happy path: 1 L @ 40% for $45 vs LCBO ===");
console.log(JSON.stringify(state, null, 1));
await page.screenshot({ path: "/tmp/pw/filled.png", fullPage: true });

// --- click a different match -----------------------------------------------
const picks = await page.$$(".result:not(.skeleton) .result-hit");
if (picks.length > 1) {
  await picks[1].click();
  await page.waitForTimeout(600);
  const afterClick = await page.evaluate(() => {
    const el = document.querySelector(".result.is-selected");
    return el ? el.textContent.replace(/\s+/g, " ").trim().slice(0, 90) : null;
  });
  console.log("\n=== after clicking match #2 ===\nselected:", afterClick);
}

// --- currency switch --------------------------------------------------------
await page.selectOption("#df-currency", "USD");
await page.waitForTimeout(400);
const usd = await page.evaluate(() => ({
  prefix: document.querySelector(".prefix")?.textContent,
  rate: document.querySelector('.rate-row input, input[aria-label*="Rate"]')?.value,
  hint: document.querySelector(".form-card .hint:last-of-type")?.textContent,
}));
console.log("\n=== USD selected ===", JSON.stringify(usd));

await browser.close();
console.log("\n=== console/page errors ===");
console.log(errors.length ? errors.join("\n") : "none");
