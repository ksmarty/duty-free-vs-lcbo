// Browser probe for the /api/ catalogue page.
import { chromium } from "playwright-core";

const BASE = process.argv[2] || "http://localhost:4191";
const shots = process.argv[3] || "";

const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
const errors = [];

async function view(width, height, tag) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("console", (m) => { if (m.type() === "error") errors.push(tag + ": " + m.text()); });
  page.on("pageerror", (e) => errors.push(tag + " pageerror: " + e.message));

  await page.goto(BASE + "/api/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".card-btn", { timeout: 20000 });
  await page.waitForTimeout(400);

  const first = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".card-btn")].slice(0, 3).map((c) => c.innerText.replace(/\n/g, " | "));
    return {
      status: document.getElementById("status").textContent,
      cards: document.querySelectorAll(".card-btn").length,
      sample: cards,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      h1: document.querySelector("h1").textContent,
    };
  });
  console.log(tag, "list:", JSON.stringify(first));

  // open a product sheet
  await page.click(".card-btn");
  await page.waitForSelector("#sheet-body:not([hidden])", { timeout: 20000 });
  await page.waitForTimeout(300);
  const sheet = await page.evaluate(() => {
    const box = document.querySelector(".sheet").getBoundingClientRect();
    return {
      title: document.getElementById("sheet-title").textContent,
      price: document.getElementById("sheet-price").textContent,
      sub: document.getElementById("sheet-sub").textContent,
      facts: [...document.querySelectorAll("#sheet-facts div")].map((d) => d.innerText.replace(/\n/g, ": ")),
      cats: [...document.querySelectorAll(".sheet-chip")].map((c) => c.textContent),
      stockShown: !document.getElementById("sheet-stock-wrap").hidden,
      stockLine: document.getElementById("sheet-stock-line").textContent,
      stockRows: document.querySelectorAll("#sheet-stock li").length,
      rawChars: document.getElementById("sheet-raw").textContent.length,
      box: [Math.round(box.width), Math.round(box.height)],
      top: Math.round(box.top),
      scrolls: document.querySelector(".sheet").scrollHeight > document.querySelector(".sheet").clientHeight,
      focus: document.activeElement && document.activeElement.className,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  console.log(tag, "sheet:", JSON.stringify(sheet));
  if (shots) await page.screenshot({ path: shots + "/cat-sheet-" + tag + ".png" });

  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  const closed = await page.evaluate(() => document.getElementById("backdrop").hidden);
  console.log(tag, "escape closes:", closed);

  // categories tab
  await page.click("#tab-categories");
  await page.waitForSelector(".cat-btn", { timeout: 20000 });
  const cats = await page.evaluate(() => ({
    status: document.getElementById("cat-status").textContent,
    rows: [...document.querySelectorAll(".cat-btn")].map((b) => b.innerText.replace(/\n/g, " | ")).slice(0, 4),
  }));
  console.log(tag, "categories:", JSON.stringify(cats));

  // drill into a parent category, then into a leaf, then browse its bottles
  await page.click(".cat-btn");
  await page.waitForTimeout(1200);
  const drilled = await page.evaluate(() => ({
    status: document.getElementById("cat-status").textContent,
    back: document.querySelector(".cat-back") ? document.querySelector(".cat-back").textContent : null,
    rows: [...document.querySelectorAll(".cat-btn")].map((b) => b.innerText.replace(/\n/g, " | ")).slice(0, 3),
  }));
  console.log(tag, "category drill:", JSON.stringify(drilled));

  // down one more level (Whisky), then a leaf shelf with actual bottles
  await page.locator(".cat-btn").filter({ has: page.locator(".cat-count") }).first().click();
  await page.waitForTimeout(1200);
  const deep = await page.evaluate(() => document.getElementById("cat-status").textContent);
  console.log(tag, "category deep:", JSON.stringify(deep));

  // one level deeper still (Canadian Whisky) so the children are real leaf shelves
  await page.locator(".cat-btn").filter({ has: page.locator(".cat-count") }).first().click();
  await page.waitForTimeout(1200);
  const deeper = await page.evaluate(() => document.getElementById("cat-status").textContent);
  console.log(tag, "category deeper:", JSON.stringify(deeper));

  const leaf = page.locator(".cat-btn").filter({ hasNot: page.locator(".cat-count") }).first();
  await leaf.click();
  await page.waitForTimeout(1800);
  const browse = await page.evaluate(() => ({
    status: document.getElementById("status").textContent,
    cards: document.querySelectorAll(".card-btn").length,
    panel: document.getElementById("panel-bottles").hidden ? "bottles hidden" : "bottles shown",
  }));
  console.log(tag, "category search:", JSON.stringify(browse));

  // stores tab
  await page.click("#tab-stores");
  await page.waitForSelector(".store", { timeout: 20000 });
  await page.fill("#city", "Toronto");
  await page.click("#store-form button");
  await page.waitForTimeout(1200);
  const stores = await page.evaluate(() => ({
    status: document.getElementById("store-status").textContent,
    rows: [...document.querySelectorAll(".store")].slice(0, 2).map((s) => s.innerText.replace(/\n/g, " | ")),
    count: document.querySelectorAll(".store").length,
  }));
  console.log(tag, "stores:", JSON.stringify(stores));
  if (shots) await page.screenshot({ path: shots + "/cat-stores-" + tag + ".png", fullPage: true });

  // reference collapsed by default
  const ref = await page.evaluate(() => ({
    open: document.querySelector(".reference").open,
    blocks: document.querySelectorAll(".ref-block").length,
  }));
  console.log(tag, "reference:", JSON.stringify(ref));

  await page.close();
}

await view(1280, 900, "1280");
await view(390, 844, "390");

console.log("console errors:", errors.length, JSON.stringify(errors.slice(0, 8)));
await browser.close();
