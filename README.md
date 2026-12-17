# IMD Christmas Tree

A shared 3D fir on Ethereum. Each ornament carries one paid wish, and up to ten judged wishes share the gift pool.

Site: <https://christmastree.imd.site/>. Contract: [`0xB17540eB2fB03Ef710107B5815162463Ff017C1f`](https://etherscan.io/address/0xB17540eB2fB03Ef710107B5815162463Ff017C1f) (ImdChristmasTreeV4, Ethereum mainnet, chain 1, deployed at block 26634923). The earlier V3 contract `0xfe324945bf6dd21f293cfadeabf2515a76874055` is no longer used by the site.

**Sales are closed until the owner signs two separate transactions, and the payout flow is not ready.** 3 of 11 readiness checks are verified for V4 (contract, Goal body, rehearsal Goal). The other 8 are checked live after the cutoff. Open items include distinct live judges, judge provenance, an authenticated void, a V4-bound Oracle panel, panel separation, signer continuity, service hosting and the owner's on-chain judging terms. See [docs/owner/OWNER.md](docs/owner/OWNER.md). Nothing in this repository opens sales: only the owner's own signed `openSales` does.

## This revision (2026-12-17): buy several ornaments at once

Hang now has a **One ornament / Several** switch. Single Buy, V4, sales gating, prices, referrals, claims and judging are unchanged.

- **Cart**: 1 to 100 ornaments, with presets 1/5/10/25/50/100 or a typed number. Each new item gets its own random free branch from confirmed onchain occupancy. It never reuses a taken branch, another cart item's branch or the single draft's branch. Per item you can set the type, colour and wish (1 to 280 UTF-8 bytes), Shuffle, Choose on tree, Preview (the 3D ornament on its branch, with the camera flown to it) or Remove. "Fill all items at once" sets the wish (and optionally the type and colour) on every item. The cart is kept in localStorage.
- **Checkout** (`web/src/cart/engine.ts`): direct `buy(slot, kind, color, wish, referrer)` calls to V4 from the connected buyer. Each call sends the exact price of its type and carries the referrer. There is no router, no helper contract and no account upgrade.
  1. The site asks `wallet_getCapabilities` for chain 1. Only `atomic.status == "supported"` uses EIP-5792 `wallet_sendCalls` with `atomicRequired: true`. `"ready"` (the wallet would upgrade the account first), `"unsupported"`, no answer or an error gives explicit single purchases, one wallet confirmation each.
  2. Every purchase is simulated with `eth_estimateGas` from the buyer with its exact ETH. A 25% margin is added, and purchases are packed into groups of at most 10 calls and 12,000,000 gas (under the 16,777,216 per-transaction cap). The page shows totals, gas, the fee cap, the groups and the partial completion risk.
  3. Before each group, the site checks again: same account and chain, sales still open for this release (`readTree` + `canDispatch`), every slot still free (a taken one gets a proposed free branch; one already yours is dropped), and the referrer's eligibility. Any change must be accepted, and then the group itself is confirmed. A final recheck runs right before the wallet prompt.
  4. Progress is saved before the wallet is asked, so a reload never sends a group twice. Sent groups are tracked with `wallet_getCallsStatus` (batches) or the receipt (single purchases). A group counts as confirmed only when every one of its slots has an `OrnamentBought` event from this buyer. A group lost mid-send is resolved from those events; it can be marked "not sent" only after the chain shows none of it. Rejections, reverts, partial results and missing events stop the run. Nothing is retried automatically; "Put unbought items back in the cart" starts again only from what was not bought.
- Sales are still closed onchain, so on the live site the cart can be built and previewed but "Plan purchase" reads "Sales closed".

## This revision (2026-12-17): V4 phased launch

The pinned patch `https://the-imd-daily.duckdns.org/tree-v4-launch/upgrade.patch` was applied to revision `4d2ee86d5ac004b2dd678562f78ece14dfd197f5`. Its SHA-256 was checked before `git apply --check` and `git apply`: `1164ea2175657ccee65caa56247e3f35da3ab0e5fec59ae6c36f71834e2fa782`, a match. Website only. The contract stays ImdChristmasTreeV4 `0xB17540eB2fB03Ef710107B5815162463Ff017C1f`. No agent signed, sent or opened anything.

- **Two separate owner decisions.** In Operator, step 1 `setJudgingTerms` uses only the reviewed arguments in `web/src/v4-terms.json` (signer `0x5598aa9146215bc13eb26f2c692ad1461fd32982`, panel/quorum/agreed 50, rules hash `0x13e5ec98…02b0`). Step 2 `openSales` (irreversible) is offered only after a block 2 confirmations deep shows exactly those settings. Each step has its own simulation, tick box and wallet confirmation (`web/src/launch.ts`, `web/src/chain.ts`, `web/src/operator/OperatorPanel.tsx`).
- **Live checks before signing.** Before each review and again before sending, the site checks that IMD's current Oracle signer (`api.imd.fun/oracle/requests`) is still `0x5598…2982`, and that all 50 rehearsal identities (submission hash, agent, seat) still match the public Goal `1c355ace…`. If either fails, it stops.
- **Purchases only on confirmed matching state.** Buy turns on only when a confirmed read shows `salesOpen` with the reviewed signer, rules and 50/50/50 thresholds, the pinned owner and fee beneficiary, and a time before the 2027-01-01 cutoff.
- **Kept:** the 50-report gate, the Oracle seat check (jury and Oracle seats must be disjoint, and settlement verification needs the public Oracle request ID), the owner fallback review, risk notices, claims, the 3D scene, prices and referrals. All 11 readiness records keep their status: 3 verified, 8 open. The `onchain-terms` record now describes the phased order instead of "only after all other checks".
- **Review fixes:** cost cap and gas rows no longer print "ETH ETH", and gas prices show in gwei. The review shows the checksummed address. The confirmation uses the 44px `.check` row with a hint. The launch steps are an ordered list. The Owner tab has one primary button. A status line stays mounted for announcements.
- Results: `npm test` 112 passed / 8 skipped, `tsc -b` clean, build passed, design probe 16/16, browser owner flow at 390 and 1440 passed (nothing sent). Details and limitations are in [VALIDATION.md](VALIDATION.md).

## Review fixes (2026-12-16, second round)

Seven reopened findings were reproduced in a browser or in code, then fixed. Website only: no chain action.

- On phones up to 480px with a wallet connected, the header uses two rows. The title and Guide sit on the first, and the wallet button (address and Disconnect, or Switch to Ethereum) sits on the second, right-aligned.
- While sales are closed, Hang shows the closed reason and "View judging status" above the form.
- Judging shows "Live results" before the 50/50 rehearsal.
- The gift-pool error wraps inside its strip.
- Find shows no count without a tree read.
- Wishes says "owner-confirmed winner" after a manual settlement.
- Focused controls and Guide anchors stay clear of the sticky headers.

Results (`npm test` 108 passed / 8 skipped, `tsc -b` clean, build passed, design probe 16/16, e2e 40/41 with one stale assertion from the V4 patch) and before/after measurements are in [VALIDATION.md](VALIDATION.md).

## This revision (2026-12-16): V4 release

The tested frontend patch `https://the-imd-daily.duckdns.org/tree-v4-release/upgrade.patch` was applied to revision `bf59d7cec95b9912603f20fceb9426277d866dd6`. Its SHA-256 was checked before `git apply --check` and `git apply`: `3ef734062ce226a201a3ff5636adbde63619821a5887fdb425e6b4c9fafb0fe9`, a match. Website only: no chain action was taken.

- **V4 pinned.** `web/deployment/mainnet.json` and `web/src/v4-build.json` pin ImdChristmasTreeV4 at `0xB17540eB2fB03Ef710107B5815162463Ff017C1f`, deploy block 26634923, ABI hash `b67b90e4…9678` and runtime hash `0x926c3fa0…f5e1`. At load the site rejects any other contract name, address, ABI or launch ID, and every read checks the runtime code hash, owner and fee beneficiary (`0x48E4E74fE1d0c14404cEB57B9fec5b21329C6ec9`).
- **Owner fallback disclosed.** V4 lets the owner publish up to 10 wish IDs seven days after binding a Goal and confirm them after 48 hours of public review. The disclosure sits above Buy, in Judging and in the Guide. The owner review card in Judging lets anyone re-check all 50 reports against the published list.
- **Still closed.** 11 readiness checks, `ready: false`, `salesAuthorized: false`. The 50/50 rehearsal stays a separate receipt with "No gifts were awarded"; live winners read "None yet".
- **Small fixes from the design review**: Rules now shows the full checksummed contract address, the Guide shows it checksummed too, and the owner review card got the error style, an on-scale `code` size and a 44px checkbox row. See [VALIDATION.md](VALIDATION.md).

## Revision of 2026-12-14

The tested upgrade patch `https://the-imd-daily.duckdns.org/tree-v3/upgrade.patch` was applied to revision `cd37e421c8bd88bd2a695118061b4a19e19ed409`. Before `git apply --check` and `git apply`, its SHA-256 was checked: `36f0fa30c213714cb4bee823b51e12234f3b878e4f0947af12bcdb9e1528ceba`, a match.

- **Jury rehearsal, 14 Dec 2026.** Judging and Operator › Judging evidence show a receipt: IMD Goal `1c355ace-f742-4377-9377-09eb85d58b8a`, 50/50 valid reports from 50 agents in 50 distinct seats, on 12 sample wishes. It is a test only and awarded no gifts. The proof file is `dist/evidence/rehearsal-1c355ace.json`.
- **The 49/50 test is archived separately.** Rehearsal 5754615d (judge-28 malformed) now sits in its own collapsed disclosure, "Earlier test · 49/50 · Archive", and loads only when opened.
- **Stricter report check.** Every report needs a distinct seat token ID as well as a distinct agent, and `result.json` files are read too.
- **Oracle results by request ID.** Operator can download an `oracle.request` body and read a signed IMD answer by its request ID. A signature is offered for settlement only after every on-chain binding check passes.
- **Still closed.** `ready: false` and `salesAuthorized: false`. Contract, owner, prices, payout rules and the 3D scene are unchanged, and pending checks show in Judging and Operator. No chain action was taken.
- Design fixes on the new receipt (tokens, type scale, 44 px links) are listed in [VALIDATION.md](VALIDATION.md).

## Revision of 2026-12-12

This revision integrates launch-3725 at `a7a9af52113f269ebe0ca4d024f423c9a6bc867a` (site, operator panel, `service/`, `judging/`, evidence) into this project, then fixes the open findings of Goal 39e39bbe:

- **Validate before bind.** The owner steps are now: terms, open sales, launch Goal, validate 50 of 50 reports, `startAttempt`, `bindGoal`, settle, claim. The site offers `startAttempt` and `bindGoal` only after the launched Goal's 50 reports pass, and binding requires that same Goal ID. If a report is malformed, as judge-28's was, the owner launches a new Goal before anything happens on-chain. That costs only the Goal fee and no gifts are locked.
- **No hosted service required.** The browser fetches the Goal's public IMD records (`/goals/:id`, `/jobs/:id`, `/jobs/:id/result`, `/jobs/:id/submissions`, `/artifacts/:hash`; all CORS-open). It builds the projection file and the `goal.start` body, and checks reports with the same rules as the shell scripts. The optional `service/` remains available but is not needed.
- **Operator scripts:** `operator/check-goal.mjs` (50-report gate, artifact hashes, distinct agents, summed ranking) and `operator/goal-start.mjs` (free IMD quote of the Goal body).
- Exact owner steps: [docs/owner/OWNER.md](docs/owner/OWNER.md). Test evidence: [VALIDATION.md](VALIDATION.md).
| Path | Contents |
| --- | --- |
| `web/` | Site source (Vite, React, TypeScript), lockfile and tests |
| `dist/` | The committed static export that gets published |
| `service/` | The judging service: snapshot, 50-judge Goal, payments, evidence, verdict checks |
| `judging/` | Judging protocol and aggregation, shared by the service and anyone checking results |
| `operator/` | Owner scripts: `check-goal.mjs` (validate 50 reports before binding; `rehearsal` mode re-checks 5754615d) and `goal-start.mjs` (free IMD quote) |
| `docs/owner/OWNER.md` | The owner runbook, in order, with commands and open blockers |
| `contracts/` | V3 source and ABI (historical). The V4 ABI is `web/public/abi/ImdChristmasTreeV4.json`; its pinned hashes are in `web/src/v4-build.json` |
| `docs/ACCEPTANCE.md` | Each requirement: run, simulated, or not run |
| `docs/service/` | [HTTP interface](docs/service/API.md) and [operations](docs/service/OPERATIONS.md) |
| `docs/owner/setup-proposals.json` | Unsigned owner transactions, for review only |
| `dist/release-inventory.json` | Tested source tree (git tree ID of `web/`), and path, size and SHA-256 of every exported file. Embedded in the same-name `job.continue` request |
| `VALIDATION.md`, `DESIGN.md` | Test evidence and the design system |

## Install, preview, rebuild

Node 24 (this revision: 24.24.0, npm 11.21.3).

```sh
cd web
npm ci
npm run dev        # local development
npm run build      # typecheck, build, write imd-deployment.json and release-inventory.json, copy to ../dist
npm run preview    # serve the build at http://localhost:4173
npm test
```

Commit `dist/` with every source change. `npm run build` runs `tsc -b` (the typecheck) first, so a type error fails the build.

To preview the committed export without Vite, serve the repository-root `dist/` from any static server, for example `python3 -m http.server 4190 --directory dist`. All asset URLs are relative (`base: "./"`), so it also works under a gateway subpath.

### Results of this revision (2026-12-17, cart; Node 24.21.0, npm 11.19.0)

- `cd web && npm ci`: installed from the committed lockfile (no dependency changes).
- `npm run typecheck` (`tsc -b`): passed, no errors.
- `npm test` (`vitest run`): 18 files passed, 3 skipped (the fork suites need a local mainnet fork); 151 tests passed, 8 skipped. The new suites are `tests/cart.test.ts` (25) and `tests/cart-ui.test.tsx` (5).
- `npm run build`: passed. Root `dist/` refreshed (`assets/index-*.js`, `assets/index-*.css`, `index.html`, `imd-deployment.json`, `release-inventory.json`).
- Design probe and browser checks: see VALIDATION.md (16/16 probe checks; cart interactions checked in headless Chromium at 390 and 1440).

### Results of this revision (2026-12-16, Node 24.22.1, npm 11.19.1)

| Command | Result |
| --- | --- |
| `npm ci` (web) | 122 packages from the lockfile, 0 vulnerabilities |
| `npm test` (web) | 13 files passed, 3 skipped (fork suites, opt-in). 102 passed, 8 skipped |
| `tsc -b` (web, first step of `npm run build`) | Clean |
| `npm run build` (web) | Passed: 80-file release inventory, copied to `dist/` |
| `node --test judging/… operator/check-goal.test.mjs` | 34 passed |
| On-chain read of V4 (read only, finalized block 26641182) | Runtime hash, owner, fee beneficiary and deploy tx match the pins; sales not opened |
| Scratch Playwright check on `dist/`, 390 and 1440, live V4 reads | 41/41 passed (address, closed sales, Rules, Judging, rehearsal kept separate, 11 checks, no overflow, no errors) |
| `taste.mjs` design probe | 16/16 passed |
| `dist/` against `release-inventory.json` and `imd-deployment.json` | 80/80 and 79/79 SHA-256 matches |

The service (`service/`) was not changed and its tests were not rerun this revision.

### Results of revision 2026-12-14 (Node 24.21.0)

| Command | Result |
| --- | --- |
| `npm ci` (web) | 122 packages from the lockfile |
| `npm test` (web) | 93 passed, 8 skipped (fork suites, opt-in) |
| `npx tsc -b` (web) | Clean |
| `npm run build` (web) | Passed: 79-file release inventory, copied to `dist/` |
| `node --test judging/… operator/check-goal.test.mjs` | 34 passed |
| `npm test` (service) | 20 passed |
| Scratch Playwright check, 390/1440/320 | 36/36 passed (receipt, archive by keyboard, closed sales, no overflow, no errors) |
| `taste.mjs` design probe | 16/16 passed, measured with WebGL off because software GL here was too slow (see VALIDATION.md) |

`web/tests/e2e/*.mjs` timed out on this machine's software WebGL before their first assertion. Details and limitations are in [VALIDATION.md](VALIDATION.md).

### Publishing and checking the live files

The IMD plane publishes the committed `dist/` to IPFS under `christmastree.identitymd.eth` (https://christmastree.imd.site/). To check the live files, fetch each path listed in `dist/release-inventory.json` and compare its SHA-256: `curl -s https://christmastree.imd.site/<path> | sha256sum`.

## Tests

```sh
npm --prefix web test                      # site
IMD_FORK=1 npm --prefix web test           # plus the site against a local mainnet fork (needs anvil)
node --test judging/aggregate/aggregate.test.mjs judging/protocol/protocol.test.mjs operator/check-goal.test.mjs   # from the repository root
node operator/check-goal.mjs rehearsal     # exits 2: rehearsal stays at 49/50 (judge-28 malformed)

cd service && npm ci
npm test                                   # payments, recovery, evidence, limits
npm run test:fork                          # the service against the real contract on a local fork (needs anvil)

node web/tests/e2e/site.mjs http://127.0.0.1:4173/ [screenshot-folder]   # needs Playwright's Chromium and a running preview
node web/tests/e2e/operator.mjs http://127.0.0.1:4173/                    # IMD_CHROMIUM=<chromium path> if the bundled build is missing
```

Every test key is a public anvil key. IMD's side is an in-memory stand-in in `service/test/fake-imd.mjs`. No test contacts IMD, pays a fee or sends a mainnet transaction.

## How purchases stay off

Buying needs all of these. The first three come from `web/deployment/readiness.json`, which is built into the site:

1. Every readiness check is verified.
2. `ready` is true. The build fails if this contradicts the checks.
3. `salesAuthorized` is true, set by hand after the owner authorises sales.
4. The contract's `salesOpen()` is true.

So the site would refuse a purchase even if the contract were opened today.

## Sources

Built from these repositories in `identity-md-launches`:

- `launch-3725-build-responsive-imd-christmas` at `a7a9af52113f269ebe0ca4d024f423c9a6bc867a`: site, operator panel, service, judging, evidence (this revision)
- `launch-3717-update-my-existing-imd` at `d6379501474557dcfa4efe5289f325132759aee4`: site
- `launch-3716-release-imdchristmastreev3-merged-trunk` at `8a39779ce18a3862887d89a0f3f86149a35702ae`: contract, judging protocol and aggregation
- `goal-3715-upgrade-imd-christmas-tree` at `832169693fcceab6e9babe193e85982157b4ec57`: reference only
