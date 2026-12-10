// Browser interaction checks against the built export served by `vite preview`.
// Usage: node tests/e2e/site.mjs http://127.0.0.1:4173/ [screenshot-dir]
// Covers: first screen at 390 and 1440, collapsible phone panel, tabs, Guide route, wrong-network
// handling with an injected EIP-6963 test wallet on Sepolia, and every RPC failing -> "unavailable".
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://127.0.0.1:4173/";
const shots = process.argv[3];
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`); };
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });

/** A minimal EIP-1193 wallet announced by EIP-6963, on the given chain; records the methods it receives. */
const wallet = (chainHex) => `(() => {
  const calls = []; window.__walletCalls = calls; let chainId = "${chainHex}";
  const listeners = {};
  const provider = { isTest: true, request: async ({ method, params }) => {
    calls.push(method);
    if (method === "eth_requestAccounts" || method === "eth_accounts") return ["0x1111111111111111111111111111111111111111"];
    if (method === "eth_chainId") return chainId;
    if (method === "wallet_switchEthereumChain") { chainId = params[0].chainId; (listeners.chainChanged || []).forEach((f) => f(chainId)); return null; }
    if (method === "net_version") return String(parseInt(chainId, 16));
    if (method === "wallet_getPermissions" || method === "wallet_requestPermissions") return [{ parentCapability: "eth_accounts" }];
    throw Object.assign(new Error("unsupported " + method), { code: 4200 });
  }, on: (e, f) => { (listeners[e] ||= []).push(f); }, removeListener: () => {} };
  const info = { uuid: "4f0c3c4e-0000-4000-8000-000000000001", name: "Test Wallet", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28'/>", rdns: "dev.test.wallet" };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce); announce();
})()`;

async function page(width, height, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: width < 600 });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  if (opts.wallet) await p.addInitScript(wallet(opts.wallet));
  if (opts.failRpc) await p.route(/publicnode|1rpc|mevblocker|drpc/, (r) => r.fulfill({ status: 503, body: "unavailable" }));
  await p.goto(base, { waitUntil: "domcontentloaded" });
  return { p, ctx, errors };
}

try {
  // phone first screen
  {
    const { p, ctx, errors } = await page(390, 844);
    await p.waitForSelector("[data-testid=open-panel]", { timeout: 20000 });
    const cta = await p.locator("[data-testid=open-panel]").boundingBox();
    check("390: main action on first screen", !!cta && cta.y + cta.height <= 844, cta ? `Hang button at y=${Math.round(cta.y)}` : "missing");
    check("390: panel collapsed so the tree is visible", await p.locator("[data-testid=panel]").isHidden());
    check("390: canvas fills the viewport", ((await p.locator("canvas.stage").boundingBox())?.height ?? 0) >= 800);
    await p.waitForSelector("[data-testid=strip-pool], .strip.err", { timeout: 30000 });
    const strip = await p.locator(".strip").innerText();
    check("390: gift strip shows mainnet pool or unavailable", /Gift pool|unavailable/i.test(strip), strip.replace(/\s+/g, " ").slice(0, 120));
    await p.click("[data-testid=open-panel]");
    check("390: panel opens as a sheet", await p.locator("[data-testid=panel]").isVisible());
    const buy = p.locator("[data-testid=buy]");
    check("390: Buy disabled while sales are closed", await buy.isDisabled(), await buy.innerText());
    const note = await p.locator("#buy-note").innerText();
    check("390: closed reason names pending judging", /Judging integration is pending|unavailable/i.test(note), note.slice(0, 120));
    for (const [tab, re] of [["Wishes", /paid wish/i], ["Account", /Connect a wallet/i]]) {
      await p.getByRole("button", { name: tab, exact: true }).click();
      check(`390: ${tab} tab`, re.test(await p.locator("[data-testid=panel]").innerText()));
    }
    await p.getByRole("button", { name: "Judging", exact: true }).click();
    await p.waitForSelector("[data-testid=judging-phase], [data-testid=unavailable]", { timeout: 30000 });
    const jp = await p.locator("[data-testid=panel]").innerText();
    check("390: Judging tab explains 50 agents and verification", /50 agents/.test(jp) && /Verdict verification/.test(jp));
    check("390: no Owner tab for a visitor", (await p.getByRole("button", { name: "Owner", exact: true }).count()) === 0);
    await p.click("[data-testid=close-panel]");
    check("390: panel collapses again", await p.locator("[data-testid=panel]").isHidden());
    if (shots) await p.screenshot({ path: `${shots}/e2e-390.png` });
    check("390: no page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
    await ctx.close();
  }
  // desktop + guide
  {
    const { p, ctx, errors } = await page(1440, 900);
    await p.waitForSelector("[data-testid=panel]", { state: "visible", timeout: 20000 });
    check("1440: side panel open by default", await p.locator("[data-testid=panel]").isVisible());
    await p.getByRole("button", { name: "Rules & data", exact: true }).click();
    await p.waitForSelector("[data-testid=sales-status], [data-testid=unavailable]", { timeout: 30000 });
    const rules = await p.locator("[data-testid=panel]").innerText();
    check("1440: Rules show 25/60/10/5 and 85%", /25% referrer, 60% gifts, 10% founder, 5% operations/.test(rules) && /85% gifts/.test(rules));
    await p.locator(".top a.guide-link").click();
    await p.waitForSelector(".guide h1");
    const g = await p.locator(".guide").innerText();
    check("Guide: no Sepolia or free-entry instructions", !/sepolia|enter a wish for free|test eth/i.test(g));
    check("Guide: explains min(10, N), equal shares, aggregated claims, no refunds", /min\(10, N\)/.test(g) && /equal shares/.test(g) && /single claim/.test(g) && /No refunds/i.test(g));
    check("1440: no page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
    if (shots) await p.screenshot({ path: `${shots}/e2e-guide-1440.png` });
    await ctx.close();
  }
  // wrong network
  {
    const { p, ctx } = await page(1440, 900, { wallet: "0xaa36a7" });
    const sw = p.getByRole("button", { name: /Switch to Ethereum/ });
    const connect = p.getByRole("button", { name: "Connect", exact: true });
    await Promise.race([sw.waitFor({ timeout: 20000 }), connect.waitFor({ timeout: 20000 })]).catch(() => {});
    console.log("  top bar:", (await p.locator(".top").innerText()).replace(/\s+/g, " "));
    if (await connect.isVisible()) { await connect.click(); await p.getByRole("button", { name: /Test Wallet/ }).click(); }
    await sw.waitFor({ timeout: 15000 });
    check("wrong network: control offers Switch to Ethereum", await sw.isVisible());
    const reason = await p.locator("#buy-note").innerText();
    check("wrong network: Buy stays disabled", await p.locator("[data-testid=buy]").isDisabled(), reason.slice(0, 100));
    await sw.click();
    await p.waitForFunction(() => window.__walletCalls.includes("wallet_switchEthereumChain"), null, { timeout: 10000 });
    check("wrong network: sends wallet_switchEthereumChain", true);
    await p.waitForSelector("text=Disconnect", { timeout: 15000 }).catch(() => {});
    check("wrong network: after switching shows the connected address", (await p.locator(".top").innerText()).includes("0x1111"));
    await ctx.close();
  }
  // every RPC failing
  {
    const { p, ctx } = await page(390, 844, { failRpc: true });
    await p.waitForSelector(".strip.err", { timeout: 60000 });
    const t = await p.locator(".strip").innerText();
    check("RPC failure: strip says unavailable, no zero", /unavailable/i.test(t) && !/\b0 ETH\b/.test(t), t.replace(/\s+/g, " "));
    await p.click("[data-testid=open-panel]");
    await p.getByRole("button", { name: "Wishes", exact: true }).click();
    check("RPC failure: Wishes panel shows unavailable", await p.locator("[data-testid=unavailable]").isVisible());
    await ctx.close();
  }
} catch (e) { check("e2e run", false, String(e).slice(0, 300)); }
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
