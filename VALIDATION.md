# VALIDATION

Run on 2026-12-10 on the build machine (Linux, Node 24.21, Foundry 1.x, headless Chromium from Playwright 1.65). Results below are as observed. The verifier for this task checks paths and bytes only.

## 1. Mainnet contract verification (before wiring transactions)

| Check | Result |
| --- | --- |
| Code at `0xfe324945bf6dd21f293cfadeabf2515a76874055` on chain 1 | 19,486-byte runtime; created in tx `0x49659dddcc5fa211709eff0b17d120d7038d3b5e54984e0d4c834bd95674fe4c`, block 26599026 |
| Bytecode vs V3 source (`contracts/`, solc 0.8.30+commit.73712a01, optimizer 200, Cancun, no metadata) | **Match** byte for byte with the 7 immutable words masked; every immutable word is `0x48e4e74fe1d0c14404ceb57b9fec5b21329c6ec9` |
| Runtime keccak256 | `0xca2246b2ae1aadab03e2e90a4011d54cafa0d1c41648cfe2bf8a42cbfdd2b6f5`, equal to the recipient-bound hash in the V3 release manifest |
| ABI | Compiler ABI equals `docs/abi/ImdChristmasTreeV3.json` (82 entries); canonical hash `b44fae9f…140cd` is checked again on every build by `web/scripts/deployment.mjs` |
| `owner()` / `feeBeneficiary()` | `0x48E4E74fE1d0c14404cEB57B9fec5b21329C6ec9`, both as expected |
| State at block 26599179 | `salesOpened=false`, `salesOpen=false`, `oracleSigner=0x0`, `rulesHash=0x0`, panel minimums 0, `wishCount=0`, `ornamentCount=0`, `giftPool=0`, `totalClaimable=0`, `attemptCount=0`, balance 0, `deadline=1798761600` |

Nothing was deployed and no Sepolia balance was migrated.

## 2. Build and typecheck

- `npm run build` (in `web/`): passed. `tsc -b`, vite 8 build, 8 pinned model digests verified, `imd-deployment.json` written (24 assets, 3,250,590 bytes), copied to `dist/`.
- `npx tsc -p tsconfig.json --noEmit`: passed with no errors (it includes the tests).
- `dist/index.html` uses relative `./assets/…` URLs and has a title, favicon, description, og:title and og:image.

## 3. Automated tests

| Suite | Command | Result |
| --- | --- | --- |
| Unit (`tests/v3.test.ts`, slots, picking, frogs) | `npx vitest run` | **31 passed**, 3 skipped (the fork suite) |
| Local mainnet fork (`tests/fork/fork.test.ts`) | `IMD_FORK=1 npx vitest run tests/fork` | **3 passed** in 18 s |
| Browser e2e (`tests/e2e/site.mjs`) against `vite preview` | `node tests/e2e/site.mjs http://127.0.0.1:4173/` | **24/24 passed** |

What the fork suite covers (anvil forked from PublicNode mainnet, chain id 1, the site's own `readTree`/`readAccount`/`checkReferrer`/`sendTx`). Owner and oracle are stand-ins on the fork only: the owner is impersonated, and the oracle signer is anvil's public test key #3. Neither is used outside the fork.
1. Reads the deployed closed contract the way mainnet has it. A purchase fails in simulation, before any signature, with "Sales are not open…".
2. Sets test terms and opens sales on the fork. Then four purchases: alice, bob (referred by alice, who is eligible), carol (naming herself, so no referrer is credited) and alice again. Results: tx phases `simulating → signing → pending → done`; receipt summary "recorded as wish #1"; wishes indexed as IDs 1–4 with the right authors and slots, alice holding two separate entries; `ornaments[].wishId` 1–4; gift pool exactly 85%+60%+85%+85%; alice's referral credit 0.005 ETH (25% of 0.02); balance = giftPool + totalClaimable; `winnerCount` 4.
3. After the cutoff: a late buy is rejected; the phase goes awaiting-start → awaiting-bind → awaiting-verdict through `startAttempt` and `bindGoal`, sent with `sendTx`; an EIP-712 attestation signed by the fork test signer settles 4 = min(10,4) winners. Results: shares sum exactly to the pool; alice's single claimable equals her referral credit plus both winning shares; one `claim` pays it all and leaves 0; a second claim fails with "nothing to claim".

Unit coverage includes judging phases, equal shares with dust going to the lowest IDs, one wallet holding several wins, a failed read rejecting the whole refresh (no zeros), the strip's unavailable state, the referral split (85/60, none quoted while unverified), a referral RPC 429 giving `error` with no split quoted, provider log-range/pruned/rate classification, wrong network (switch, add-then-switch on 4902, rejected switch), Goal UUID→bytes16, and release gating (`openSales`, `setJudgingTerms`, `settle`, `submitWish` and `refund` are never dispatched).

The e2e covers, at 390×844: Hang on the first screen at y=790; the panel collapsed with the tree visible; the strip showing the **live mainnet** values "Gift pool 0 ETH, 0/10,000 ornaments, 0 paid wishes, Sales closed: judging pending"; the sheet opening and closing; Buy disabled with the judging-pending reason; Wishes, Account and Judging tabs (50 agents, verdict verification); no Owner tab for a visitor; no page errors. At 1440: side panel open; Rules show the 25/60/10/5 and 85% allocation; the Guide has no Sepolia or free-entry text and explains min(10, N), equal shares, a single aggregated claim and no refunds. Wrong network: an injected EIP-6963 test wallet on Sepolia gets "Switch to Ethereum", Buy stays disabled, `wallet_switchEthereumChain` is sent and the address is shown afterwards. RPC failure: with every RPC answering 503 the strip reads "Gift pool unavailable" and Wishes shows "Unavailable".

## 4. Design probe (`taste.mjs`, Playwright Chromium)

First run: 14/16. **eyebrows** failed because the pill-shaped "Guide" link sat less than 40px above the panel heading at 1440. **chrome** failed because the Hang summary was a card inside the panel. Fixes: panel top 68→84px (web/src/styles.css:51), and the summary flattened to a divider (web/src/styles.css:108). Re-run after rebuilding: **16/16 passed** (render, layout at 320/390/1440, targets, contrast, casing, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion, share). The 390 screenshot shows the tree, Connect, the camera bar, the live gift strip and "Hang an ornament" on the first screen. The probe did not measure 63 text boxes drawn over the WebGL canvas for contrast.

## 5. Better Interface review (pinned guide, six domains)

Applied while building and reviewed afterwards. The without-browser checks were done from source; the rendered checks come from the Playwright runs above.

| Domain | Coverage | Findings → fixes |
| --- | --- | --- |
| Accessibility | Names on all controls, labels bound to inputs, `:focus-visible` ring (web/src/styles.css:63), reduced-motion guard (web/src/styles.css:257), `role=alert`/`status` on read and tx states | The wish became mandatory in V3 but was not marked: added `aria-required` (web/src/App.tsx:650). The Goal input needed an invalid state: `aria-invalid` plus an alert line (web/src/App.tsx:1038). |
| Layout | Phone sheet / desktop panel / landscape panel kept; probe found no overflow at 320/390/1440 | Card inside card in the Hang summary (fixed, web/src/styles.css:108). |
| Writing | Free-wish and Sepolia copy removed; every disabled action states its reason beside the control | The closed-sales reason was generic, so it now names the pending judging integration or the cutoff (web/src/App.tsx:548); the wish label now says "required" (web/src/App.tsx:649); the Guide callout was rewritten (web/src/ui/Guide.tsx:23). |
| Typography | One family, 3 weights, 5-step scale, tabular figures | None open. |
| Colors | Existing tokens; probe contrast passed on measured text | Text over the canvas was not measured (limitation). |
| UI | States: loading, unavailable (web/src/App.tsx:891, web/src/ui/GiftStrip.tsx:45), disabled with reason, tx phases, empty lists | Failed reads now say "unavailable" and never 0. Owner controls are gated to `owner()` (web/src/App.tsx:387). |

Not verified: 200% zoom, RTL, screen-reader output, real devices, real wallet extensions, contrast over the 3D scene.

## 6. Hosted build identity

- Source commit: the commit that adds this file (see `git log`); source upstream `8a39779ce18a3862887d89a0f3f86149a35702ae`.
- Export: `dist/`, with `dist/imd-deployment.json` listing the SHA-256 of every exported file, `chainId: 1` and contract `0xfe324945bf6dd21f293cfadeabf2515a76874055`.
- Publication: this assignment delivers the committed `dist/`. The IMD plane pins it and names it at the requested hostname after the job; no publish command was run here. The site at the hostname was still serving the Sepolia V1 build (source `24fbec68…`) when this ran. I could not verify the new build at the hostname from this machine.

## 7. Remaining integration blockers

1. **No production oracle signer.** `oracleSigner` is the zero address and `rulesHash` is unset. The owner must call `setJudgingTerms` with an independently verified signer distinct from the owner before `openSales`. This site offers neither call.
2. **Judging service not verified.** Nothing here confirms Goal creation and payment, 50 distinct independent agent reports, verdict verification by the oracle panel, terminal-failure signing or signer continuity (see the V3 `docs/contracts/DESIGN.md`, "Remaining release work"). The site has no connection to a judging service and shows only what the contract records.
3. **Sales therefore stay closed.** Buy activates only if the contract's `salesOpen()` becomes true.
4. **Settlement delivery.** `settle` is not offered in the UI, because no verified verdict source exists. Anyone holding a valid signed attestation can call it directly.
5. **Owner dependency.** Only the owner can start and bind attempts. If the owner never starts one, the gift pool stays reserved.
6. **Public RPC limits.** Referral credit scans use `eth_getLogs` over public RPCs, with range halving and failover. A full failure shows "Unavailable", never a partial total.
