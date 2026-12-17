// Browser checks for ornament placement, against the committed export (repository-root dist/).
// Usage (from web/): node tests/e2e/placement.mjs [screenshot-dir] [--mainnet]
// Serves ../dist under /preview/ from this process (relative asset URLs are exercised), then:
//  - fixture view (?fixture=100, no chain reads, no wallet): automatic random free branch on start,
//    3D preview kind and colour, camera focus, Shuffle position, Choose manually on the tree,
//    Advanced slot input, taken-slot suggestion that must be confirmed, draft kept on reload,
//    phone sheet leaving the framed branch visible, no horizontal overflow at 320/390/1440.
//  - --mainnet: reads the live V4 contract with an injected EIP-6963 test wallet (no keys, it cannot
//    sign). When Buy is enabled it answers the pre-purchase ornaments(slot) read with an occupied
//    owner and checks that the purchase stops, a suggested branch appears and the draft is kept.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeFunctionData, encodeFunctionResult, toFunctionSelector } from "viem";

const args = process.argv.slice(2);
const shots = args.find((a) => !a.startsWith("--"));
const mainnet = args.includes("--mainnet") || args.includes("--mainnet-only");
const fixtures = !args.includes("--mainnet-only");
const root = fileURLToPath(new URL("../../../dist/", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".bin": "application/octet-stream", ".gltf": "model/gltf+json", ".txt": "text/plain" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (!path.startsWith("/preview/")) { res.writeHead(404).end(); return; }
  let rel = normalize(path.slice("/preview/".length)).replace(/^(\.\.[/\\])+/, "");
  if (rel === "" || rel === ".") rel = "index.html";
  try { const body = await readFile(join(root, rel)); res.writeHead(200, { "content-type": TYPES[extname(rel)] ?? "application/octet-stream" }).end(body); }
  catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/preview/`;

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`); };
const via = process.env.HTTPS_PROXY ?? process.env.https_proxy;
const proxy = via ? (({ protocol, host, username, password }) => ({ server: `${protocol}//${host}`, bypass: "127.0.0.1,localhost", ...(username ? { username: decodeURIComponent(username), password: decodeURIComponent(password) } : {}) }))(new URL(via)) : undefined;
const browser = await chromium.launch({ proxy, executablePath: process.env.IMD_CHROMIUM || undefined, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });

async function open(width, height, { url = `${base}?fixture=100`, init } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: width < 600, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(120000); // software WebGL loads the tree slowly
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  // an aborted document request (navigation replaced by the ?ref= sync or the reload) is not a missing file
  p.on("requestfailed", (r) => { if (r.url().startsWith(base) && !(r.resourceType() === "document" && /ABORTED/.test(r.failure()?.errorText ?? ""))) errors.push(`failed ${r.url()} ${r.failure()?.errorText}`); });
  if (init) await init(p);
  await p.goto(url, { waitUntil: "domcontentloaded" });
  return { p, ctx, errors };
}
const status = (p) => p.locator("[data-testid=placement-status]").innerText();
const freeSlot = async (p) => {
  await p.waitForFunction(() => /Slot \d+ is free/.test(document.querySelector("[data-testid=placement-status]")?.textContent ?? ""), null, { timeout: 240000 });
  return Number(/Slot (\d+) is free/.exec(await status(p))[1]);
};
const scene = (p) => p.evaluate(() => ({ preview: window.__tree?.preview ?? null, focused: window.__tree?.focusedSlot ?? null, pickEmpty: window.__tree?.pickEmpty }));
/** Where the slot's ornament lands on screen, and the free area between the header and the sheet or panel. */
const onScreen = (p, slot) => p.evaluate((s) => {
  const r = window.__tree.slots.slots[s], pt = window.__tree.project(r[3], r[4], r[5]);
  const top = document.querySelector(".top").getBoundingClientRect().bottom;
  const panel = document.querySelector(".panel:not([hidden])")?.getBoundingClientRect();
  const narrow = innerWidth <= 760;
  const bottom = narrow && panel ? panel.top : innerHeight, right = !narrow && panel ? panel.left : innerWidth;
  return { x: Math.round(pt.x), y: Math.round(pt.y), inside: pt.x > 0 && pt.x < right && pt.y > top && pt.y < bottom, sheetTop: panel ? Math.round(panel.top) : null, h: innerHeight };
}, slot);
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const settle = (p) => p.waitForTimeout(600);

try {
  // ---------- desktop, fixture ----------
  if (fixtures) {
    const { p, ctx, errors } = await open(1440, 900);
    const first = await freeSlot(p);
    check("desktop: a branch is chosen automatically on start", first >= 0 && first < 10000 && first % 100 !== 0, `slot ${first} (fixture occupies multiples of 100)`);
    await settle(p);
    let sc = await scene(p);
    check("desktop: 3D preview on the chosen branch in the draft kind and colour", sc.preview?.slot === first && sc.preview.kind === 1 && sc.preview.color === 0xc8102e, JSON.stringify(sc.preview));
    check("desktop: camera focused on the chosen branch", sc.focused === first, `focused ${sc.focused}`);
    const pos = await onScreen(p, first);
    check("desktop: chosen branch on screen, left of the panel", pos.inside, JSON.stringify(pos));
    await p.click("[data-testid=kind-3]");
    await p.locator(".sw", { has: p.locator('input[name=color][value="#e9b949"]') }).click();
    await settle(p);
    sc = await scene(p);
    check("desktop: preview follows kind and colour", sc.preview?.slot === first && sc.preview.kind === 3 && sc.preview.color === 0xe9b949, JSON.stringify(sc.preview));
    await p.fill("textarea", "Warm socks for everyone");
    await p.click("[data-testid=shuffle]");
    const second = await freeSlot(p);
    await settle(p);
    sc = await scene(p);
    check("desktop: Shuffle position moves to another free branch", second !== first && second % 100 !== 0, `${first} -> ${second}`);
    check("desktop: preview and camera follow the shuffle", sc.preview?.slot === second && sc.focused === second && sc.preview.kind === 3, JSON.stringify(sc));
    check("desktop: wish kept across shuffle", (await p.inputValue("textarea")) === "Warm socks for everyone");
    if (shots) await p.screenshot({ path: `${shots}/placement-1440.png` });

    // Choose manually: markers on, then pick a free slot on the tree with a real click
    await p.click("[data-testid=choose-manually]");
    await p.waitForSelector("[data-testid=pick-bar]");
    check("desktop: Choose manually shows gold markers and the pick bar", (await scene(p)).pickEmpty === true);
    const target = await p.evaluate((avoid) => {
      const t = window.__tree, sold = new Set(t.soldSlots), panel = document.querySelector(".panel:not([hidden])")?.getBoundingClientRect();
      const bar = document.querySelector("[data-testid=pick-bar]").getBoundingClientRect();
      for (let s = 1; s < 10000; s += 7) {
        if (sold.has(s) || s === avoid) continue;
        const r = t.slots.slots[s], pt = t.project(r[3], r[4], r[5]);
        if (pt.x < 40 || pt.y < bar.bottom + 40 || pt.y > innerHeight - 120 || (panel && pt.x > panel.left - 40)) continue;
        if (t.pickScreenAt(pt.x, pt.y, false).slot === s) return { s, x: pt.x, y: pt.y };
      }
      return null;
    }, second);
    if (target) {
      await p.mouse.click(target.x, target.y);
      const picked = await freeSlot(p);
      check("desktop: a click on a gold marker chooses that branch", picked === target.s, `clicked ${target.s}, draft ${picked}`);
      check("desktop: pick bar closes after choosing", !(await p.locator("[data-testid=pick-bar]").isVisible()));
    } else check("desktop: a click on a gold marker chooses that branch", false, "no clickable free marker found");

    // Advanced slot input stays; an occupied slot gets a suggestion that needs confirmation
    await p.click("summary:has-text('Advanced')");
    await p.fill("[data-testid=slot-input]", "200");
    await p.waitForSelector("[data-testid=suggestion]");
    const st = await status(p);
    const sugg = Number(/slot (\d+)/i.exec(await p.locator("[data-testid=accept-suggestion]").innerText())[1]);
    await settle(p);
    sc = await scene(p);
    check("desktop: occupied slot 200 is reported taken", /Slot 200 is taken/.test(st), st);
    check("desktop: a free branch is suggested and previewed", sugg % 100 !== 0 && sc.preview?.slot === sugg, `suggested ${sugg}, preview ${sc.preview?.slot}`);
    const reason = await p.locator("#buy-note").innerText();
    check("desktop: Buy stays disabled until the suggestion is confirmed", await p.locator("[data-testid=buy]").isDisabled(), reason);
    await p.click("[data-testid=accept-suggestion]");
    const accepted = await freeSlot(p);
    check("desktop: Use slot N makes the suggestion the draft", accepted === sugg, `${accepted}`);
    check("desktop: wish, kind and colour kept after the suggestion", (await p.inputValue("textarea")) === "Warm socks for everyone"
      && (await p.locator("[data-testid=kind-3] input").isChecked()) && (await p.locator('input[name=color][value="#e9b949"]').isChecked()));
    await p.reload({ waitUntil: "domcontentloaded" });
    const restored = await freeSlot(p);
    check("desktop: reload keeps the drafted branch instead of re-randomising", restored === accepted, `${restored}`);
    check("desktop: no horizontal overflow at 1440", await noOverflow(p));
    check("desktop: no page errors or failed local files", errors.length === 0, errors.join("; ").slice(0, 300));
    await ctx.close();
  }

  // ---------- phones, fixture ----------
  for (const [w, h] of fixtures ? [[390, 844], [320, 640]] : []) {
    const { p, ctx, errors } = await open(w, h);
    await p.waitForSelector("[data-testid=open-panel]");
    check(`${w}: sheet collapsed on load, main action visible`, (await p.locator("[data-testid=panel]").isHidden()) && ((await p.locator("[data-testid=open-panel]").boundingBox())?.y ?? h) < h);
    await p.click("[data-testid=open-panel]");
    const slot = await freeSlot(p);
    await settle(p);
    const sc = await scene(p);
    check(`${w}: opening Hang chooses a branch and previews it`, sc.preview?.slot === slot && sc.focused === slot, JSON.stringify(sc));
    const pos = await onScreen(p, slot);
    check(`${w}: framed branch visible above the sheet`, pos.inside, JSON.stringify(pos));
    check(`${w}: sheet leaves at least 35% of the screen to the tree`, pos.sheetTop != null && pos.sheetTop >= h * 0.35, `sheet top ${pos.sheetTop} of ${h}`);
    const ctas = await p.locator("[data-testid=shuffle], [data-testid=choose-manually]").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { y: Math.round(r.top), h: Math.round(r.height), bottom: Math.round(r.bottom) }; }));
    check(`${w}: Shuffle and Choose manually visible in the sheet without scrolling`, ctas.every((c) => c.h >= 44 && c.bottom <= h), JSON.stringify(ctas));
    if (shots) await p.screenshot({ path: `${shots}/placement-${w}.png` });
    await p.click("[data-testid=shuffle]");
    const next = await freeSlot(p);
    await settle(p);
    const pos2 = await onScreen(p, next);
    check(`${w}: shuffle re-frames the new branch above the sheet`, next !== slot && pos2.inside, JSON.stringify(pos2));
    await p.click("[data-testid=choose-manually]");
    check(`${w}: Choose manually lowers the sheet so the whole tree is free to tap`, (await p.locator("[data-testid=panel]").isHidden()) && (await p.locator("[data-testid=pick-bar]").isVisible()));
    await p.click("[data-testid=pick-bar] >> text=Cancel");
    check(`${w}: Cancel returns to the sheet with the branch kept`, (await p.locator("[data-testid=panel]").isVisible()) && (await freeSlot(p)) === next);
    check(`${w}: no horizontal overflow`, await noOverflow(p));
    check(`${w}: no page errors`, errors.length === 0, errors.join("; ").slice(0, 300));
    await ctx.close();
  }

  // ---------- mainnet: recheck before purchase ----------
  if (mainnet) {
    const abi = JSON.parse(await readFile(join(root, "abi/ImdChristmasTreeV4.json"), "utf8"));
    const ornAbi = (abi.abi ?? abi).filter((x) => x.name === "ornaments");
    const sel = toFunctionSelector(ornAbi[0]);
    let forced = null, intercepted = 0;
    const seen = [];
    const occupiedReply = (slot) => encodeFunctionResult({ abi: ornAbi, functionName: "ornaments", result: ["0x2222222222222222222222222222222222222222", 1, 0xc8102e, slot, "taken in test", 1n] });
    const wallet = `(() => { const provider = { request: async ({ method }) => {
        if (method === "eth_requestAccounts" || method === "eth_accounts") return ["0x1111111111111111111111111111111111111111"];
        if (method === "eth_chainId") return "0x1"; if (method === "net_version") return "1";
        if (method === "wallet_getPermissions" || method === "wallet_requestPermissions") return [{ parentCapability: "eth_accounts" }];
        throw Object.assign(new Error("test wallet cannot " + method), { code: 4200 }); }, on() {}, removeListener() {} };
      const info = { uuid: "4f0c3c4e-0000-4000-8000-000000000002", name: "Test Wallet", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28'/>", rdns: "dev.test.wallet" };
      const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
      window.addEventListener("eip6963:requestProvider", announce); announce(); })()`;
    const { p, ctx, errors } = await open(1440, 900, { url: base, init: async (pg) => {
      await pg.addInitScript(wallet);
      await pg.route((u) => !u.href.startsWith(base), async (route) => {
        const req = route.request();
        if (req.method() !== "POST" || forced == null) return route.continue();
        let body; try { body = JSON.parse(req.postData() ?? ""); } catch { return route.continue(); }
        const list = Array.isArray(body) ? body : [body];
        const input = (m) => m?.params?.[0]?.data ?? m?.params?.[0]?.input;
        for (const m of list) if (m?.method === "eth_call") seen.push(String(input(m)).slice(0, 10));
        const hit = list.filter((m) => m?.method === "eth_call" && typeof input(m) === "string" && input(m).startsWith(sel)
          && Number(decodeFunctionData({ abi: ornAbi, data: input(m) }).args[0]) === forced);
        if (!hit.length) return route.continue();
        const res = await route.fetch(); const json = await res.json();
        const out = (Array.isArray(json) ? json : [json]).map((r) => hit.some((m) => m.id === r.id) ? { ...r, result: occupiedReply(forced), error: undefined } : r);
        intercepted++;
        return route.fulfill({ response: res, json: Array.isArray(json) ? out : out[0] });
      });
    } });
    const slot = await freeSlot(p);
    check("mainnet: branch chosen from the live contract's occupancy", /at block \d+/.test(await status(p)), await status(p));
    const header = () => p.locator(".top").innerText();
    if (!/Disconnect/.test(await header())) {
      await p.locator(".top button", { hasText: /^Connect$/ }).first().click();
      await p.locator("dialog[open] button", { hasText: "Test Wallet" }).first().click();
    }
    await p.waitForFunction(() => /Disconnect/.test(document.querySelector(".top")?.textContent ?? ""), null, { timeout: 30000 }).catch(() => {});
    check("mainnet: injected test wallet connected", /Disconnect/.test(await header()), (await header()).replace(/\s+/g, " "));
    await p.fill("textarea", "Recheck test wish");
    await p.waitForTimeout(4000);
    const buy = p.locator("[data-testid=buy]");
    if (await buy.isDisabled()) {
      check("mainnet: recheck before purchase (Buy enabled)", true, `not exercised: Buy is disabled here (${(await p.locator("#buy-note").innerText()).slice(0, 160)})`);
    } else {
      forced = slot;
      await buy.click();
      await p.waitForSelector("[data-testid=suggestion]", { timeout: 120000 }).catch(async (e) => {
        console.log("debug: eth_call selectors after Buy", [...new Set(seen)].join(","), "ornaments", sel);
        console.log("debug: buy-note", await p.locator("#buy-note").innerText(), "| panel", (await p.locator(".panel").innerText()).slice(0, 400).replace(/\s+/g, " "));
        throw e;
      });
      const note = await p.locator("#buy-note").innerText();
      check("mainnet: purchase stopped when the recheck finds the branch taken", intercepted > 0 && /was just taken/.test(note), note);
      check("mainnet: Buy disabled until the suggested branch is confirmed", await buy.isDisabled());
      check("mainnet: wish kept", (await p.inputValue("textarea")) === "Recheck test wish");
      const sugg = Number(/slot (\d+)/i.exec(await p.locator("[data-testid=accept-suggestion]").innerText())[1]);
      forced = null;
      await p.click("[data-testid=accept-suggestion]");
      const now = await freeSlot(p);
      await p.waitForFunction(() => !document.querySelector("[data-testid=buy]")?.disabled, null, { timeout: 30000 }).catch(() => {});
      check("mainnet: confirming the suggestion moves the draft and re-enables Buy (not pressed)", now === sugg && !(await buy.isDisabled()), `slot ${now}, Buy ${await buy.isDisabled() ? "disabled" : "enabled"}`);
    }
    check("mainnet: no page errors", errors.length === 0, errors.join("; ").slice(0, 300));
    await ctx.close();
  }
} catch (e) { check("placement run", false, String(e).slice(0, 400)); }
await browser.close();
server.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
