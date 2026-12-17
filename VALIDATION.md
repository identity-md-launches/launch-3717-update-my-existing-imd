# Validation, 17 December 2026 (this revision: buying several ornaments at once)

## Scope

This is a frontend-only change. It adds the mobile cart (1 to 100 ornaments) and its checkout engine. There were no contract changes and no chain actions. V4 (`0xB17540eB2fB03Ef710107B5815162463Ff017C1f`), sales gating (`canDispatch`/`readyFor`), prices, referrals, claims, judging and the single Buy flow are unchanged. Single Buy is the "One ornament" mode and still renders `HangPanel` as before (`[data-testid=buy]` present in the browser run).

New source: `web/src/cart/model.ts`, `web/src/cart/engine.ts`, `web/src/cart/CartPanel.tsx`, `web/src/swatches.ts`. Wiring is in `web/src/App.tsx` (mode switch, cart state, tree picking for a cart item, 3D preview) and new styles are in `web/src/styles.css` (the "cart" block at the end).

## Commands and results (Node 24.21.0, npm 11.19.0)

| Command (in `web/`) | Result |
| --- | --- |
| `npm ci` | passed, lockfile unchanged |
| `npx tsc -b` (typecheck, also the first step of `npm run build`) | passed, no errors |
| `npx vitest run` | 18 files passed, 3 skipped; 151 tests passed, 8 skipped (the skipped ones are the `IMD_FORK` suites, which need anvil and a mainnet fork; not run) |
| `npm run build` | passed; root `dist/` refreshed |

### What the new tests cover (`tests/cart.test.ts`, `tests/cart-ui.test.tsx`)

They run against a simulated V4 contract and wallet. The simulation enforces exact price, free slot and the 280-byte wish limit, credits a referrer only when it owns an ornament, keeps batches all-or-nothing, and implements `wallet_getCapabilities`, `wallet_sendCalls` and `wallet_getCallsStatus`.

- **100 items**: 100 distinct free branches avoiding occupied and reserved slots. 10 atomic groups of 10. All 100 bought, each call with the exact price of its kind and the referrer, colours encoded per item, progress persisted as confirmed. The UI test fills 100 rows from the preset.
- **Capability**: atomic only for `"supported"`; `"ready"`, `"unsupported"` and a throwing wallet all mean single purchases. A 5-item run in single mode sends 5 transactions and 0 batches.
- **Rejection**: a rejected group 2 stops the run with groups 1–3 as confirmed/rejected/ready. Nothing more is sent, and every recheck is blocked until the visitor explicitly reviews again; then the run completes with 30 distinct slots and no duplicates.
- **Races**: a slot taken between planning and sending gets a proposed free replacement that must be accepted, is re-simulated, and is bought on the new slot. A slot already holding the buyer's ornament is dropped, never bought twice. Account change, chain change and sales closing each block the group.
- **Referrals**: a referrer that becomes eligible between groups is reported as a change. Self-referral is never eligible.
- **Reload**: a reload mid-send (wallet never answered) restores "sending", refuses to send again, resolves to "unknown" from events, and blocks later groups. If events then show the purchases, the group becomes confirmed. "Mark as not sent" works only when the chain shows none of it. The UI test restores a persisted run showing Confirmed / Sent and "1 of 2", with no review or replan button while a group is in flight.
- **Failures**: a reverted batch (status 500) stops the run and puts all 15 items back. A wallet "confirmed" (200) with a missing purchase event stops the run as failed, with only the unbought slot returned.
- **Model**: presets, clamping, grow/shrink keeping items, nearly full tree, shuffle one or all, UTF-8 byte validation (140 × "é" = 280 bytes passes, 141 fails), bulk fill (all, or only empty wishes), totals, and persistence that drops corrupt entries.
- **Bug found and fixed by these tests**: a corrupt stored item with a duplicate id shadowed the valid one (`web/src/cart/model.ts:134`). Ids are now deduplicated only after validation.

### Browser interaction check (scratch Playwright, headless Chromium shell, export served from `dist/`)

The run used the site's own labelled fixture view (`?fixture=0`: no chain reads, no wallet, writes off). Chromium's missing system libraries were unpacked into a temp folder outside the repository.

- **390×844**: open the sheet, then "Several". Preset 25 gave 25 rows; preset 100 gave 100 rows with 100 distinct slots. Item 3 was set to Star with a new wish, and Preview put the star on its branch with the camera flown to it (screenshot). Bulk fill of the wish kept item 3 a Star (total 0.119 ETH = 99 × 0.001 + 0.020). "Plan purchase" read "Sales closed" and was disabled. There was no document horizontal scroll and 0 elements overflowed their box. After a reload the dock read "Continue: 100 ornaments" and the cart came back with 100 items in "Several" mode. "One ornament" still shows single Buy. 0 console errors, page errors or failed local requests.
- **1440×900**: the same steps through bulk fill, totals and the overflow check passed with the same results. Then the headless renderer crashed taking the screenshot (software WebGL at desktop size in this sandbox), so the 1440 cart screenshot, reload and console checks were not completed at 1440.
- **Not performed**: a real wallet (MetaMask, Coinbase Smart Wallet or Rabby) against mainnet. Sales are closed onchain, so `eth_estimateGas` for `buy` reverts with `NotOpen`, and no actual `wallet_sendCalls` or single purchase could run. The checkout paths are covered only by the simulated wallet and chain above. Text glyphs do not render in this sandbox's screenshots because no system fonts are installed (boxes and layout render). Wording was checked in the DOM, not visually.

### Design probe

`node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` (Playwright from `web/node_modules`) on the final export: **16/16 passed**: render, layout (no horizontal scroll at 320/390/1440), targets, contrast, casing, tracking, eyebrows, type-sizes (2 at 390), type-faces (1 family, 2 weights), glyphs, slogans, repetition, copy-budget (0 prose words on the first screen at 390), chrome, motion and share (title, favicon, description, og:title, og:image). The 390 screenshot shows the tree, Connect, the gift strip and the "Hang an ornament" main action on the first screen. The probe measures the closed first screen, not the open cart.

## Better Interface review of the cart (six domains)

Coverage: source review of everything new, plus the DOM and browser checks above at 390 and 1440. Contrast was not measured on the open cart; the probe measured only the first screen. The cart reuses the existing tokens (`--gold` on `#1a1203`, `--muted`, `--ok`, `--warn`, `--danger` on `--surface-2`), which earlier revisions checked.

- **Accessibility**
  - *Finding, fixed*: every invalid cart item was a `role="alert"`, so a 100-item preset with an empty wish would announce 100 alerts at once. Now each is a plain `.note.err` linked to its row with `aria-describedby` (`web/src/cart/CartPanel.tsx:230`, `web/src/cart/CartPanel.tsx:224`), and the count is summarised once in the `role=status` plan line (`web/src/cart/CartPanel.tsx:262`).
  - Rows are native buttons with `aria-expanded`/`aria-controls`. The mode switch and presets use `aria-pressed` (`web/src/App.tsx:567`). All controls are at least 44px, with checkbox rows 44px high (`web/src/styles.css:388`). Group status is given in words as well as colour (`web/src/cart/CartPanel.tsx:30`, `web/src/styles.css:393`).
- **Layout**
  - One column: count, bulk (collapsed), items, totals, then the action.
  - *Finding, fixed*: six presets at 320 are cramped, so they become 3 columns at 360px or narrower (`web/src/styles.css:401`).
  - Long wishes are ellipsised in rows (`web/src/styles.css:383`) and shown in full in the editor.
- **Writing**
  - Buttons start with a verb ("Plan purchase of N ornaments", "Accept changes", "Confirm in wallet", "Put unbought items back in the cart"). Errors say how to fix and sit next to the item.
  - The risk line says plainly what partial completion means (`web/src/cart/CartPanel.tsx:258`).
- **Typography**: no new sizes or weights (13/15 px, 400/600). Counts, ETH and gas use tabular numbers. Inputs stay at 16px.
- **Colours**: the existing palette only. Selected states use the established gold (`web/src/styles.css:367`).
- **UI**
  - *Finding, fixed*: bulk fill defaulted to overwriting type and colour, silently erasing per-item edits (seen in the browser run: the Star became a Bauble). It now defaults to the wish only (`web/src/cart/CartPanel.tsx:349`).
  - The capability decision is shown (`web/src/cart/engine.ts:78`), with one primary action at a time.

## Limitations

- The wallet limits are conservative constants (10 calls, 12M gas, 25% margin). Wallets do not report these through `wallet_getCapabilities`, so a wallet with a lower limit would reject the batch. That counts as an error: the run stops and nothing is retried.
- The tree previews one cart item at a time (the one being edited or previewed), not all 100 at once.
- Resolving a lost group scans `OrnamentBought` logs from the block saved at sending. A public RPC that limits `eth_getLogs` ranges could make that scan fail after a very long absence. The group then stays "unknown", and "Check again" can be pressed later.
- No live wallet test was possible while sales are closed (see above).

# Validation, 17 December 2026 (this revision: V4 phased launch)

Run on the build machine with Node 24.24.0 (official linux-x64 tarball, SHASUMS256 checked, kept outside the repository) and npm 11.21.3. The verifier checks paths and bytes only. These results carry no independent authority.

## Scope: the pinned patch

- Base `4d2ee86d5ac004b2dd678562f78ece14dfd197f5` (HEAD). Patch `https://the-imd-daily.duckdns.org/tree-v4-launch/upgrade.patch` was downloaded into scratch space: 41,976 bytes, `sha256sum` `1164ea2175657ccee65caa56247e3f35da3ab0e5fec59ae6c36f71834e2fa782`, equal to the pinned value. `git apply --check` passed, then `git apply`. 10 files, all under `web/` (7 modified, 3 added: `src/launch.ts`, `src/v4-terms.json`, `tests/v4-launch.test.ts`). No build configuration, manifest, lockfile, `.github/` or `.git/` path is touched.
- Read before applying: it adds `launchPolicy: "v4-phased-20261217"` to the readiness record and gates `setJudgingTerms`, `openSales` and `buy` on confirmed contract state (`readyFor`). It fixes the `setJudgingTerms` arguments to the reviewed proposal, rechecks the live IMD signer and the 50 rehearsal identities before owner actions (`checkSources`), and requires disjoint jury and Oracle seats (`separate`). Each of the two owner steps gets a confirmation box.
- No chain action, IMD fee, Goal or Oracle request was made. Network use was limited to read-only calls: public RPC reads, the public IMD records the site itself reads, npm and nodejs.org downloads, and Ubuntu archive packages for Chromium's missing shared libraries (extracted into a temp folder).

## Live read-only checks

| Check | Result |
| --- | --- |
| V4 at block 26648505 (head − 2, `ethereum-rpc.publicnode.com`) | owner and feeBeneficiary `0x48E4E74fE1d0c14404cEB57B9fec5b21329C6ec9`. salesOpen/salesOpened/settled false. oracleSigner zero, rulesHash zero, thresholds 0/0/0, wishCount 0, giftPool 0, deadline 1798761600. So step 1 is ready for the owner and step 2 is blocked |
| `GET api.imd.fun/oracle/requests` | `attester` = `0x5598aa9146215bc13eb26f2c692ad1461fd32982` (matches `SIGNER`), CORS `*` |
| `GET api.imd.fun/jobs/1c355ace…` and `/submissions` | state `completed`. 60 submissions, and all 50 receipt links matched on hash, accepted, agentId and seat tokenId |
| `fixedArgs` | keccak of the encoded `setJudgingTerms` arguments equals `0x13e5ec98…02b0` (unit test) |

## The 11 readiness records

The statuses are unchanged: 3 verified (contract, goal-body, goal-admission) and 8 open. One text was no longer true and was corrected (`web/deployment/readiness.json`). The `onchain-terms.missing` field said "set V4 terms only after all other checks are complete", which contradicts the reviewed phased order. It now says the owner sets the reviewed signer and rules in one transaction, opens sales in a second, and that the live jury and Oracle checks still come after the cutoff. Its evidence ("signer and rules hash are unset") matches the live read above. `docs/owner/OWNER.md` rows 1 and 2 and its status line were updated to the phased flow too.

## Commands and results

| Command | Result |
| --- | --- |
| `npm ci` (web) | Installed from the lockfile |
| `npm test` (`vitest run`) | **15 files passed, 3 skipped (opt-in fork suites). 112 passed, 8 skipped.** New from the patch: `tests/v4-launch.test.ts` (4 tests: two separate owner decisions, fail-closed record/terms/deadline, Oracle seat overlap, signer/rehearsal change) |
| `tsc -b` | Clean |
| `npm run build` | Passed. 8 immutable assets verified, `imd-deployment.json` 79 assets, `release-inventory.json` 80 files, copied to root `dist/`. `diff -r web/dist dist` was identical. `dist/index.html` uses only `./` asset URLs (the canonical link is the absolute hostname by design) |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | **16/16 passed** (render, layout, targets, contrast, casing, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion, share). The 390 screenshot shows the title, Guide, Connect, camera bar, the tree, the gift strip and "Hang an ornament" / Find on the first screen |
| Scratch owner flow (`test/scratch/owner-flow.mjs`, not delivered) at 390×844 and 1440×900: an EIP-6963 wallet as the owner address that **refuses every send/sign**, live mainnet reads | **24/26.** Passed at both widths: Hang shows "Sales closed. Waiting for the owner to set judging terms." and Buy is disabled. The Owner tab has one primary "Review launch in Operator". The launch card lists the two separate steps and risks. Step 1 "Ready to review", step 2 "Blocked". "Re-read, simulate and review" passed the live IMD checks and simulated `setJudgingTerms` at the head block. Send stays disabled until the box is ticked (row 46px high), then enables. The review is in the viewport. No horizontal overflow, and zero send/sign requests. The 2 failures are one per width: a `net::ERR_ABORTED` on the initial document request at `/`. The page then rendered and worked with no page errors. The cause was not investigated further |
| `node web/tests/e2e/operator.mjs` | 27/29 in the full run. The 2 failures were the settlement assertion at 320 and 390, which expected pre-patch wording and checked before the async message appeared. Fixed in `tests/e2e/operator.mjs` (accepts the phased refusals and waits). **Rerun after the final build: 29/29 passed** |
| `node web/tests/e2e/site.mjs` | **18/19.** Two assertions were updated for the patch: the Guide heading is now "V4 launch and judging", and the closed reason names the phased state. The remaining failure is a 1440 click that never completes ("performing click action" for 30s): software WebGL with full animation starves the main thread on this machine. The same 1440 interactions passed in the owner flow with `reducedMotion: "reduce"` and DOM-dispatched clicks. The later 1440, Guide, share-metadata and per-width wish checks of site.mjs did not run in this round |

## Better Interface review of the changed surfaces

Scope: the Operator launch card and transaction review, the Owner tab, the Hang closed reason, Readiness and the Guide notes. The guide's workflow section and the core principles of all six domains were read.

| # | Severity | Domain | Finding (before) | Fix | Recheck |
| --- | --- | --- | --- | --- | --- |
| 1 | High | Writing (truthfulness) | `web/deployment/readiness.json` `onchain-terms.missing` contradicted the phased launch | Rewritten, status unchanged | `verifiedRecord` test passes. Readiness renders "3 of 11" |
| 2 | Medium | Writing/UI | `web/src/operator/OperatorPanel.tsx:304-305` printed "0 ETH ETH per gas" and "0.00040568 ETH ETH". Sub-gwei fees rounded to 0 | gwei with 3 decimals, single unit. Same double unit fixed in `web/src/operator/actions.ts:105` | Seen in the 390 screenshot before. Rebuilt |
| 3 | Medium | Layout/Writing | Launch steps were one paragraph "1. … 2. …" | `<ol className="launch-steps">` | Owner flow, both widths |
| 4 | Medium | Accessibility | Confirmation checkbox was a bare label with no hit-area pattern and no explanation of the disabled Send | `.check` row (44px) and `#confirm-hint` via `aria-describedby` | Row measured 46px high at 390 and 1440 |
| 5 | Medium | Layout/UI | Owner tab had two primary buttons going to the same place ("Review launch…", "Review steps…") | Second is a secondary `.btn.wide` "Review judging steps in Operator" | Owner flow check |
| 6 | Low | Accessibility | "Checking records and simulating…" was a `role=status` mounted with its text, which may not be announced | Always-mounted `role=status` `.note` | Source |
| 7 | Low | Writing | Review showed the lowercase contract address | `getAddress` checksum | Source |
| 8 | Low | Robustness | `separate()` threw a TypeError on a null Oracle record | Optional chaining. It still fails closed | Unit tests |
| 9 | Low | UI | Inline `style={{scrollMarginTop:"160px"}}` | `.review-anchor` in `styles.css` | Review scrolled into view at both widths |

Coverage: Accessibility checked (names, the checkbox row, live region, keyboard reach of the main action via operator e2e; no screen reader used). Layout checked (320/390/1440 overflow and first screen). Writing checked (labels, errors, consistent "Set judging terms" / "Open sales" terms). Typography checked by the probe (no new sizes; `.launch-steps` and `.hint` reuse existing sizes). Colors: no new colors, and the probe measured contrast of solid-background text; text over the WebGL canvas was not measured. UI checked (one primary per panel, disabled states explained).

Not performed: VoiceOver/TalkBack, physical devices, native 200% zoom, a real wallet signature, and the full site.mjs run at 1440 (see above).

Completion: complete for the stated scope, with the limitations above. The site rebuilt after the last source change.

# Revision, 16 December 2026 (second round): reviewer findings

Seven findings were reopened. Each one was first reproduced against the accepted export, using a scratch Playwright script (`test/scratch/repro.mjs`, not delivered). The setup: headless Chromium 1248 with SwiftShader WebGL, the root `dist/` served by `vite preview --outDir ../dist`, and live V4 reads from the public RPCs through this machine's proxy. Wallet states used an injected EIP-6963 fixture (account `0x1111…1111`, chain 1 or 8453). RPC failure was simulated by answering 503 to the manifest's RPC hosts. Then the cause was fixed, the site rebuilt, and the same script run again. Nothing was signed or sent. Answers to each finding are in `.imd-responses.json`.

| Finding | Before (accepted export) | Fix | After (rebuilt export) |
| --- | --- | --- | --- |
| Header overlap with a wallet (high) | 390, chain 1: title x 12–108, Guide from x=73 (overlap). 320, chain 1: Guide from x=20, wallet button ends x=325 (past 320). 320, chain 8453: Guide from x=35 over the title | `web/src/App.tsx:415` adds `has-wallet` to the header while connected. In `web/src/styles.css` (the `max-width: 480px` block), a two-row grid: title and Guide in row 1, the wallet button across both columns, right-aligned, in row 2 | 390/320/480 for chain 1 and 8453: no overlap, the wallet button ends at x=378/308/468. The title is on one line (x 12–199). `--top-h` = 114px and the camera bar starts at y=118, under the header. 481px keeps the one-row header |
| Hang hides the closed status (medium) | 390: closed reason at y=1241, Buy at y=1518 (sheet ends at 844). 1440: reason at y=1091 (panel ends at 884) | `web/src/App.tsx:619`: when sales are closed, `#buy-note` (`role=status`) and "View judging status" render first, above Ornament. Buy keeps `aria-describedby="buy-note"`. `ManualNotice` still sits right above Buy | 390: reason at y=371, button at y=418, Ornament at y=470 (8px gaps, `.closed-status`). 1440: reason at y=221, button at y=268 |
| Rehearsal leads live results (medium) | 390: rehearsal at y=714, "None yet" at y=1131. Headings: Request judging, Verified winners, … | `web/src/App.tsx` `JudgingPanel`: the winner heading and list move right after the phase, facts, attempts and void button, before `JuryRehearsal`. The heading reads "Live results" while unsettled, "Verified winners" after a signed settlement and "Owner-confirmed winners" after a manual one | 390: "None yet" at y=759, rehearsal at y=799. 1440: 611 and 650. Headings: Live results, Request judging, Readiness before sales, How judging works |
| Gift-pool error overflows at 320 (medium) | Reproduced on the same code path. `.strip-item { white-space: nowrap }` applies to the alert span (reviewer: alert x 23–323 in a strip of x 12–308) | `web/src/styles.css:131`: `.strip.err [role="alert"] { min-width: 0; white-space: normal; }` | 320 with 503s: strip x 12–308, alert x 23–297 on two lines, Retry below it (x 23–58). Restoring the RPCs and pressing Refresh returned "Gift pool 0 ETH, 0/10,000 ornaments, 0 paid wishes" |
| Find reports zero during a failed read (medium) | The code (`{q && … {results.length} found}`) prints "0 found" whenever there is no tree | `web/src/App.tsx` `FindPanel` now receives the public read error. With no snapshot: "Reading ornaments from Ethereum." while loading, or "Search unavailable. Refresh the mainnet data to try again." after a failure. With a snapshot: "N found at block B.", or "…in the snapshot from block B, before the failed read." | 320 with 503s, query 1234: "Search unavailable. Refresh the mainnet data to try again." After recovery: "0 found at block 26641573." Unit tests: `web/tests/review-fixes.test.tsx` |
| Wishes says "verified" for owner-confirmed winners (medium) | Code: the label was hard-coded "verified winner" | `web/src/App.tsx` `WishesPanel`: "owner-confirmed winner" when `tree.manual?.finalized`, otherwise "verified winner" | Unit tests with a manual-settlement tree and a signed one (`web/tests/review-fixes.test.tsx`). The rendered check needs a settled V4 fixture, which this machine does not have, so it was not done in a browser |
| Sticky headers cover focus and anchors (medium) | 320: "Choose a branch on the tree" focused at y=196–240 behind the head (y 196–259). Guide: "How winners are chosen" at y=72 under an 80px bar | `web/src/styles.css`: `.panel { scroll-padding-block-start: 72px }`. `.guide-body h2 { scroll-margin-block-start: calc(88px + env(safe-area-inset-top)) }` | 320: Shift+Tab back to "Choose a branch" from a scrolled panel placed it at y=462, below the head (ends at 259). Guide anchor heading at y=88, below the bar (ends at 80) |

### Commands and results (this round, Node 24.22.1)

| Command | Result |
| --- | --- |
| `npm ci` (web) | Installed from the lockfile |
| `npm test` (`vitest run`, web) | **14 files passed, 3 skipped (opt-in fork suites). 108 passed, 8 skipped.** New: `tests/review-fixes.test.tsx` (6 tests) |
| `tsc -b` (typecheck) | Clean |
| `npm run build` (web) | Passed. 8 immutable assets verified. `imd-deployment.json` lists 79 assets (3,664,578 bytes). `release-inventory.json`: 80 files, source tree `730d65ae0961bd7c352a82ae0fad48245475e036` (git tree of `web/`), inventory `f17478780d040218cf31de6d27a697fc2206f9effc4cfe47df9d71d7ce289c3a`. Copied to the root `dist/`, and `diff -r web/dist dist` is clean |
| Export integrity (scratch) | 80/80 inventory files and 79/79 manifest assets match SHA-256. `index.html` uses only `./` asset URLs |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` (rerun after the last CSS change) | **16/16 passed** (render, layout, targets, contrast, casing, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion, share), WebGL on. The 390 screenshot shows the title, Guide, Connect, camera bar, tree, gift strip and "Hang an ornament" / Find |
| `node web/tests/e2e/site.mjs http://127.0.0.1:4173/` (Chromium 1248 via `IMD_CHROMIUM`) | **40/41 passed.** The one failure, "Guide: release notes are labelled static", comes from the earlier V4 patch, not this round. That patch replaced the Guide sentence "Static text for this release, not live status." with the heading "V4 release · 15 December 2026", and the e2e regex still looks for the old sentence. Guide.tsx is unchanged in this round. The closed-reason, View judging, wrong-network (Switch to Ethereum, then the address after switching) and RPC-failure checks all passed with the new layout |

### Better Interface review of the changed parts

- **Accessibility**: the closed status stays one `role=status` element. Buy still names it with `aria-describedby`. Focus scrolling clears the sticky panel heading, and anchor targets clear the Guide bar. The wallet control keeps its accessible name and its 44px height.
- **Layout**: the connected header no longer depends on the title shrinking, and two rows replace the overlap. The error strip wraps inside its box. Nothing overflows horizontally at 320.
- **Writing**: Find never claims absence from an unread list. Winner labels name their route (signed or owner-confirmed). "Live results" names what the visitor came to Judging for.
- **Typography, colors**: no new sizes or colours. Existing `.note`, `.note.err` and `.hint` styles are reused.
- **UI**: the order now matches the task (status before the form, and the outcome before the history). No new components.
- **Limitations**: the owner-confirmed label was checked by component tests only, not in a browser with settled data. VoiceOver/TalkBack were not used. The focus check used Chromium's own focus scrolling.

# Validation, 16 December 2026 (this revision: V4 release)

Run on the build machine with Node 24.22.1 and npm 11.19.1. The verifier checks paths and bytes only. These results carry no independent authority.

## Scope: the pinned V4 patch

- Base: project revision `bf59d7cec95b9912603f20fceb9426277d866dd6` (HEAD before this change).
- Patch: `https://the-imd-daily.duckdns.org/tree-v4-release/upgrade.patch`, downloaded to an empty folder outside the repository. 92,285 bytes. `sha256sum` gave `3ef734062ce226a201a3ff5636adbde63619821a5887fdb425e6b4c9fafb0fe9`, equal to the pinned value. Then `git apply --check` (passed) and `git apply` (applied). 19 files: 14 modified, 5 added, all under `web/`. No build configuration, `package.json`, lockfile, `.github/` or `.git/` path is touched.
- Read before applying. The patch pins ImdChristmasTreeV4 (`web/deployment/mainnet.json`, `web/src/v4-build.json`, `web/public/abi/ImdChristmasTreeV4.json`), adds the runtime/owner/fee-beneficiary check on every read (`web/src/chain.ts`) and the manifest/ABI pin at load (`web/src/config.ts`), adds the V4 owner review card and its disclosure (`web/src/operator/ManualReview.tsx`), moves `loadEvidence` into its own module, updates the Guide and the 11 readiness checks (3 verified), and adds tests. `ready: false`, `salesAuthorized: false`, `serviceUrl: null` stay as they were. The 3D scene, prices, slots, referrals and claim flow are untouched.
- No chain action, IMD fee, Goal or oracle request was made by this job.

## On-chain check of the pinned values (read only)

Read through this machine's mainnet RPC (public equivalent: `https://ethereum-rpc.publicnode.com`) at finalized block 26641182:

| Value | Read | Pinned |
| --- | --- | --- |
| `keccak256(code)` at `0xB17540eB2fB03Ef710107B5815162463Ff017C1f` | `0x926c3fa09c0d2a4b7452af1da92eb3943c53e3ff13ad304d504f8466892ef5e1`, 21,978 bytes | same (`v4-build.json`) |
| Deploy tx `0x3ae64dae…f3ba` | success, block 26634923, created this address | block 26634923 |
| `owner()`, `feeBeneficiary()` | `0x48E4E74fE1d0c14404cEB57B9fec5b21329C6ec9` both | same |
| `salesOpen()`, `salesOpened()`, `settled()` | false, false, false | sales closed |
| `oracleSigner()`, `rulesHash()` | zero, zero | "onchain-terms: missing" |
| `wishCount()`, `giftPool()` | 0, 0 | |

## Commands and results

| Command | Result |
| --- | --- |
| `cd web && npm ci` | 122 packages from the lockfile, 0 vulnerabilities |
| `npm test` (`vitest run`, in `web/`) | **13 files passed, 3 fork files skipped. 102 passed, 8 skipped.** New: `manual-v4.test.tsx` (receipt order and binding, blocks 49/50 and wrong rankings, wei conservation, visitors cannot cancel, release gates block the manual actions and sales); `manifest.test.ts` now rejects the V3 name, the V3 address and a swapped ABI; `tree-signature.test.ts` rejects the V3 signature for the V4 consumer |
| `tsc -b` (typecheck, first step of `npm run build`) | Clean |
| `npm run build` (in `web/`) | Passed. 8 immutable model assets verified. `imd-deployment.json` lists 79 assets (3,662,904 bytes, plus the V4 ABI). `release-inventory.json`: 80 files, source tree `3c2a96ab787204e2eb9cb6bca6bcb0609052f33e` (git tree of `web/`; equals `git rev-parse <commit>:web`), inventory `5941fb1703801735de8c14c742099af0e4c4af62dbba0db26c0e1b81bed0d24b`. Copied to the root `dist/` (identical to `web/dist`, `diff -r` clean) |
| `node --test judging/aggregate/aggregate.test.mjs judging/protocol/protocol.test.mjs operator/check-goal.test.mjs` | 34 passed |
| Export integrity (scratch script) | All 80 inventory files and 79 manifest assets match their SHA-256 and size; no unlisted file. `index.html` uses only `./` asset URLs |
| `service/` tests | Not rerun: the service is unchanged by this patch |

### Browser interaction check (scratch Playwright, headless Chromium with SwiftShader WebGL)

The root `dist/` was served by a local static server. Requests to the four public RPC hosts in the manifest were answered by this machine's mainnet RPC, so the page read the real V4 contract. All other external requests were blocked (none were made). **41/41 passed:**

- 390×844 and 1440×900: gift strip reads the V4 pool (0 ETH, 0/10,000, "Sales closed: judging pending"); at 390 "Hang an ornament" is on the first screen; **Buy is disabled and reads "Sales closed"**; the V4 fallback disclosure sits above Buy.
- **Rules** at both widths: "ImdChristmasTreeV4 on Ethereum at block …", the full address `0xB17540eB2fB03Ef710107B5815162463Ff017C1f`, the deployment link "V4 deployment · block 26634923", Sales "Not opened", owner "(expected owner)", the 25/60/10/5 split, no horizontal overflow.
- **Judging** at both widths: the pending phase, the V4 disclosure ("no public veto"), the 50/50 rehearsal receipt ("No gifts were awarded") kept separate from the live list ("None yet"), all 11 readiness checks listed, no horizontal overflow.
- **Guide** (`#guide`, 390): status shows the checksummed V4 address and "Sales Closed", the "V4 only · owner fallback" section is present, no overflow.
- No page errors, console errors or failed local files at any width.

The first run found the address shown in lowercase (the manifest stores it lowercase) and only in shortened form under Rules. Both were fixed (see findings) and the check was rerun.

### Design probe

`node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste --offline` on the final export (Playwright 1.65.2 from `web/node_modules`, its headless shell installed in a temp folder outside the repository): **16/16 passed** (render, layout, targets, contrast, casing, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion, share). Type sizes: 390 used 2 sizes in repeated use (13px, 15px, 17px once); 1440 used 3. The 390 screenshot shows the title, Guide, Connect, the camera bar, the tree, the gift strip and "Hang an ornament" / "Find" on the first screen. In offline mode the RPCs are blocked, so the strip read "Reading the gift pool from Ethereum…" in that shot.

## Better Interface review (six domains) of the changed surfaces

Read: the guide's contents, the `better-interface` workflow, and the core principles of accessibility, layout, writing, typography, colors and UI. Reviewed: the V4 disclosure (`ManualNotice`), the owner review card (`ManualReview`), the Rules lead and terms, the Guide's V4 section and status. Browser checks ran as described above; the owner review card itself only renders once a V4 Goal is bound, which has not happened, so it was reviewed from source and through `manual-v4.test.tsx`'s rendered markup, not on screen.

| Domain | Finding | Fix |
| --- | --- | --- |
| Accessibility | `web/src/operator/ManualReview.tsx:102`: the error line had `role="alert"` but no class, so it rendered in body colour, not the danger colour used everywhere else | Now `className="note err"` |
| Accessibility / UI | `web/src/operator/ManualReview.tsx:110`: the confirmation checkbox inherited the global `label` rule (column layout, 600 weight), putting the box above a bold sentence with a small hit area | `.manual .check` (`web/src/styles.css:336-337`): a row, 400 weight, 20px box, 44px minimum row height |
| Layout | `web/src/operator/ManualReview.tsx:91`: wrapping was an inline `style`, and the card's children used browser default margins | `.manual` class (`web/src/styles.css:333-335`): grid with 8px gaps, margins reset, hashes wrap anywhere |
| Typography | `web/src/styles.css:294`: `code` was `0.92em` (13.8px in 15px body), a size outside the 13/15/17/20/28 scale | `font-size: var(--fs-s)` and `overflow-wrap: anywhere` |
| Writing / UI | `web/src/App.tsx:990` (Rules) showed no contract address, only a shortened one in the footer; the task asks to check the V4 address | Added a "Contract" row with the full address linked to Etherscan |
| Writing | `web/src/ui/Guide.tsx:40` and the Rules row showed the address in lowercase | Both now use `getAddress` (EIP-55 checksum), matching the address as published |
| Colors | The disclosure uses `.note.warn` (`--warn #ffd28a` on the dark panel), the same token as other pending states; the probe found all measured text at 4.5:1 or better | None needed |

Remaining limitations:
- The V4 disclosure paragraph (`web/src/operator/ManualReview.tsx:13-15`) is about 75 words. It is a required disclosure from the patch and is kept word for word; it pushes Buy lower inside the phone sheet, which scrolls.
- The owner review card with a published proposal, and the owner-only buttons, were not seen on screen (no Goal is bound on V4).
- Wallet connection and transactions were not exercised: sales are closed and no chain action is allowed.

## Live site and publication

Publishing is done by the IMD plane after this job: it pins the committed `dist/` to IPFS under `christmastree.identitymd.eth` (https://christmastree.imd.site/). This job ran no publish command, so it has no new CID. Before publication, the live `https://christmastree.imd.site/release-inventory.json` still carried the previous release (inventory `8cef2c47…4fc5`, source tree `9d3da9d0…0587`, 79 files). Compared with this export, 74 files are identical and 6 change: `abi/ImdChristmasTreeV4.json` (new), `assets/index-BG-nAF_R.css`, `assets/index-thTAu6yk.js`, `assets/vendor-J2pV5OGG.js`, `imd-deployment.json`, `index.html`. After publication, check each path in `dist/release-inventory.json` with `curl -s https://christmastree.imd.site/<path> | sha256sum`; the live `release-inventory.json` must have inventory `5941fb1703801735de8c14c742099af0e4c4af62dbba0db26c0e1b81bed0d24b`.

# Validation, 14 December 2026

Run on the build machine with Node 24.21.0 and npm 11.19.0. The verifier checks paths and bytes only. These results carry no independent authority.

## Scope: the pinned upgrade patch

- Base: project revision `cd37e421c8bd88bd2a695118061b4a19e19ed409` (HEAD before this change).
- Patch: `https://the-imd-daily.duckdns.org/tree-v3/upgrade.patch`, downloaded to an empty folder outside the repository. 137,935 bytes. `sha256sum` gave `36f0fa30c213714cb4bee823b51e12234f3b878e4f0947af12bcdb9e1528ceba`, which equals the pinned value. Checked again right before `git apply --check` (passed), then `git apply` (applied). 28 files: 19 modified, 9 added. No build configuration, `package.json`, lockfile, `.github/` or `.git/` path is touched.
- Read before applying. Everything stays closed: `ready: false`, `salesAuthorized: false`, `serviceUrl: null`. Contract `0xfe324945bf6dd21f293cfadeabf2515a76874055` and owner `0x48E4E74fE1d0c14404cEB57B9fec5b21329C6ec9` are unchanged. Prices, payout rules, the 3D scene, slots, frogs and the wallet connector are untouched. The patch:
  - adds the 14 Dec jury rehearsal receipt (`web/src/ui/JuryRehearsal.tsx`, Goal `1c355ace-f742-4377-9377-09eb85d58b8a`, 50/50 reports, 50 agents, 50 seats, 12 sample wishes, `testOnly: true`) to **Judging** and **Operator › Judging evidence**;
  - moves the earlier 49/50 rehearsal (5754615d, judge-28 malformed) into its own collapsed disclosure, "Earlier test · 49/50 · Archive", which loads only when opened;
  - rejects reused or missing seat token IDs (`duplicate-seat`), requires 50 distinct seats, and reads `result.json` as well as `result.md`;
  - adds reading of IMD oracle responses (`web/src/operator/oracle.ts`), with tests against a public historical response and the Tree's own signed format test;
  - updates readiness to 4 of 11 checks verified (was 2), with `onchain-terms`, `terminal-failure`, `signer-continuity` and others still open;
  - replaces the Owner tab's direct `startAttempt` button with a checklist that links to Operator, where the ordered owner steps (validate before bind) stay as they were.
- No chain action, IMD fee, Goal or oracle request was made by this job.

## Commands and results

| Command | Result |
| --- | --- |
| `cd web && npm ci` | Installed 122 packages from the lockfile |
| `npm test` (`vitest run`, in `web/`) | **12 files passed, 3 fork files skipped. 93 passed, 8 skipped.** New: `jury-rehearsal.test.tsx` (receipt equals the published proof, 50 distinct tasks/agents/seats/hashes/submissions, no buttons/forms), `oracle.test.ts`, `tree-signature.test.ts`, duplicate-seat and JSON report tests |
| `npx tsc -b` (typecheck, also the first step of `npm run build`) | Clean, exit 0 |
| `npm run build` (in `web/`) | Passed. 8 immutable model assets verified. `imd-deployment.json` lists 78 assets (3,622,041 bytes). `release-inventory.json` has 79 files, source tree `9d3da9d0988f3de6ab5e5a93fc3c5644342a0587` (git tree of `web/`), and the copy goes to `dist/` |
| `node --test judging/aggregate/aggregate.test.mjs judging/protocol/protocol.test.mjs operator/check-goal.test.mjs` | **34 passed** (new: duplicate seat with a different agent, missing artifact link) |
| `node operator/check-goal.mjs rehearsal` | Exit 2, as intended. The archived 5754615d stays at 49 of 50, judge-28 malformed |
| `cd service && npm ci && npm test` | **20 passed** (`node_modules` removed afterwards) |
| Scratch browser check (`test/scratch/check.mjs`, Playwright Chromium headless shell 1255 with SwiftShader WebGL, export served from `dist/` by a loopback static server) | **36/36 passed** at 390×844, 1440×900 and 320×640: the main action on the first screen; no horizontal overflow; the Judging tab shows "Jury rehearsal · 14 Dec 2026, 50/50 valid reports … 12 sample wishes"; pending readiness ("4 of 11 checks verified"); "Download proof" resolves to `./evidence/rehearsal-1c355ace.json` with `valid: 50, fixtures: 12`; jury links ≥ 44 px; Operator says "Sales are closed: 7 of 11 judging readiness checks are still open"; Operator › Judging evidence shows the receipt with no live panel check; the archive opens **by keyboard** (focus + Enter) and shows "49 of 50 valid reports. Blocked · judge-28"; no script errors; no failed local files. Live mainnet reads: gift pool 0 ETH, 0/10,000 ornaments, 0 paid wishes, "Sales closed: judging pending" |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | **16/16 passed** (render, layout at 320/390/1440, targets, contrast, casing, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion, share). Type sizes: 13/15/17 px at 390 and 13/15/20 px at 1440. **Limitation:** with WebGL on, SwiftShader on this machine was too slow for the probe's 30 s screenshot and 3-minute caps (two runs failed `render` on those timeouts). The passing run loaded Playwright through a scratch wrapper that raised the timeouts and started Chromium with `--disable-webgl`. That run measured every DOM control and text of the page, plus the patch's new no-WebGL message, but not the 3D canvas. The 3D first screen was captured separately by the scratch check (`first-390.png`: title, Guide, Connect, camera bar, lit tree, gift strip, "Hang an ornament", Find) |

Not completed in this run:

- `web/tests/e2e/site.mjs` and `web/tests/e2e/operator.mjs` ran, but both failed at their first fixed 20 s / 30 s wait for the panel while software WebGL rendered. That is a timeout on this machine, not an assertion failure. `check.mjs` covers the same Judging/Operator paths with longer waits.
- Fork suites (`IMD_FORK=1`, need anvil and a mainnet RPC).
- Real phones, real wallet extensions, screen readers, native 200% zoom, RTL.

## Better Interface review (six domains) of the changed surfaces

Scope: the jury rehearsal receipt (Judging, Operator), the 49/50 archive disclosure, the oracle request controls, the Owner checklist and the WebGL fallback message. The rest of the site is unchanged since the 12 December review below.

| Domain | Coverage | Evidence |
| --- | --- | --- |
| Accessibility | Checked | Receipt is a labelled `<section aria-label="Jury rehearsal">`. The archive is a native `<details>`/`<summary>`, opened by keyboard in the browser check. The loading line is now `role="status"`. The oracle ID input is wrapped in its `<label>`. Links measured ≥ 44 px. **Not verified:** screen reader, forced colours |
| Layout | Checked | No overflow at 320/390/1440 with Operator open. The receipt sits between the facts list and "Request judging" in reading order. Flex-wrap links. **Not verified:** 200% zoom, RTL |
| Writing | Checked | Plain statements: "No gifts were awarded.", "Previous test 5754615d used a different format.", "Sales are closed: 7 of 11 … still open." Terms (reports, seats, agents) match the rest of Operator |
| Typography | Checked | Sizes now come only from the existing scale. Probe: ≤ 3 sizes in repeated use per width. Tabular figures on 50/50. `text-wrap: pretty` on the receipt line |
| Colors | Checked | Contrast computed from the declared tokens on `--surface-2 #0c2218`: `--text` 14.86:1, `--ok` 11.24:1, `--gold` 9.95:1, `--muted` 8.35:1, `--warn` 11.80:1. The probe's rendered contrast check passed on the entry page (64 boxes over the canvas not measured by the probe) |
| UI | Checked | One surface (`--surface-2` with a 1px `--line` ring, no border as well), 12 px radius like the strip and tiles. No new motion |

### Findings and fixes

| Sev. | Location | Finding | Fix | Recheck |
| --- | --- | --- | --- | --- |
| MEDIUM | `web/src/styles.css:324-330` (patch's `.jury-*`) | The receipt used raw hex colours (`#347654`, `#113c2b`, `#0b241a`, `#b6e4c4`) outside the token system, and a gradient background whose contrast cannot be measured | Uses `--surface-2`, a `--line` ring and the new `--ok` token | Rendered in the 390/1440 screenshots; contrast computed above |
| MEDIUM | `web/src/styles.css:325,327,330` | Font sizes 13 px, 32 px and 14 px were off the scale (13/15/17/20/28; 32 and 14 would be a 7th and 8th size) | `--fs-s` and `--fs-xxl` | Probe type-sizes passed |
| LOW | `web/src/styles.css:325` | `letter-spacing: .03em` on the date label. DESIGN.md says no letter-spacing | Removed | Probe tracking passed |
| MEDIUM | `web/src/styles.css:330` | Receipt links had `min-height: 42px`, below the 44 px used for every other control | 44 px | Measured ≥ 44 px at all widths |
| LOW | `web/src/styles.css:14-15,104-105,132` | `.note.ok`, `.warn` and `.stale-note` repeated raw `#9be3bf`/`#ffd28a` | Named role tokens `--ok` and `--warn`, used in all of them | Same rendered colours |
| LOW | `web/src/operator/OperatorPanel.tsx:344` | Archive "Loading…" line was not announced | `role="status"` | Source |
| LOW | `web/src/operator/OperatorPanel.tsx:386` | Oracle request ID input let mobile keyboards autocorrect a UUID, unlike the Goal ID input | `spellCheck={false} autoCapitalize="off" autoComplete="off"` | Source |

Remaining, not changed (pre-existing, outside this patch's surfaces): hover/pressed states and the fixture pill still use raw hex values (`styles.css` `.btn:hover`, `.kind.on`, `.fixture`). They are documented in DESIGN.md.

## Live site and publication

This job did not publish. Under this assignment's rules, the IMD plane pins the committed `dist/` to IPFS and names it `christmastree.identitymd.eth` (https://christmastree.imd.site/) after the job completes. No publish command was run here, so this job has no new CID to report. The previous version is `ipfs://bafybeienicanezrmniazsw5f34znkmuejtb45rg3mr7mo2ukzecvfmkgiu`. To check the live files after publication, compare each path's SHA-256 with `dist/release-inventory.json` (inventory SHA-256 `8cef2c4717b4817be4331e5a81425aef57a411c3b87e72918c09fd4889b94fc5`, source tree `9d3da9d0988f3de6ab5e5a93fc3c5644342a0587`). For example: `curl -s https://christmastree.imd.site/<path> | sha256sum`.

**Completion:** complete for the stated scope, except that the repository's own e2e scripts and the WebGL-on probe could not finish on this machine's software GL. That limitation is disclosed above.

# Validation, 12 December 2026

Run on the build machine with Node 24.21, Foundry 1.9.0 (anvil) and Playwright headless Chromium (build 1248). The verifier checks paths and bytes only, and these results carry no independent authority.

## What changed and why

The source is launch-3725 at `a7a9af52113f269ebe0ca4d024f423c9a6bc867a`, copied in whole. Goal 39e39bbe left these findings open (its write-up, sections 6, 7 and 9). Each is addressed in source:

| Finding (Goal 39e39bbe) | Fix |
| --- | --- |
| Judge-28-style malformed reports could only be found **after** `bindGoal`, and a bound attempt cannot be released without a signed terminal failure | Validate before bind. `web/src/operator/actions.ts` (`ownerSteps`): the steps are now launch Goal → validate 50/50 → `startAttempt` → `bindGoal`. `startAttempt` needs a complete panel, and `bindGoal` needs the validated Goal ID to equal the launched Goal ID. Before start, the reports name the next attempt (`attemptCount + 1`); `snapshotHash` is fixed at the cutoff (`web/src/operator/OperatorPanel.tsx`, `target`). Recovery is a new Goal with nothing changed on-chain, and the UI says so (`[data-testid=recovery]`). |
| Operator flow depended on an unhosted service (`service-hosting` gate) | The browser reads IMD's public, CORS-open records itself (`fetchGoalEvidence` in `web/src/operator/adapter.ts`). It accepts a Goal only when it is fixed, unorchestrated, has 50 items, uses the template objective and was paid by the owner (`reviewPublicGoal` in `web/src/operator/goal.ts`). It builds the projection file and the `goal.start` body. The service remains optional. |
| No runnable operator workflow in the repository | `operator/check-goal.mjs` (`goal` and `rehearsal` modes), `operator/goal-start.mjs` (free quote) and `docs/owner/OWNER.md` (exact steps and commands) |
| Ranking must sum, ties by ascending ID | Already summed in `checkPanel` (web) and `evaluateGoal` (judging). Re-tested with a deliberate tie (wishes 7 and 11) in `operator/check-goal.test.mjs` |

Not fixed, because they are external (see `docs/owner/OWNER.md`, "Open blockers"): signer continuity, the signed terminal failure, JSON enforcement of real judge output, and judge/panel disjointness. **The payout flow is not ready, and sales stay closed.**

## Commands and results

| Command | Result |
| --- | --- |
| `cd web && npm ci` | Installed from the lockfile |
| `npx tsc -b` (typecheck, in `web/`) | Clean. I removed an unused variable in `tests/fork/browser.fork.test.ts` that made the inherited tree fail `tsc -b` |
| `npm run build` (in `web/`) | Passed. 8 model digests verified; `imd-deployment.json` lists 77 assets; release inventory has 78 files; copied to `dist/` |
| `npx vitest run` (in `web/`) | 9 files passed, 3 fork files skipped. **84 passed**, 8 skipped. New tests: validate-before-bind start gating, and bind needing the same Goal ID (`tests/revision.test.ts`) |
| `IMD_FORK=1 IMD_MAINNET_RPC=<mainnet RPC> npx vitest run tests/fork/fork.test.ts tests/fork/operator.fork.test.ts --testTimeout=400000` | **7 passed**. Covers: reading the deployed closed contract; purchases with exact 25/60/10/5 and 85% splits; repeat buyers; settlement with a signed verdict and aggregated claims; the N = 0 revert; snapshot export, start and bind (now with the panel gate); signed-result verification refusing a wrong signature and a wrong binding; settlement exactly once; a second claim refused; RPC failure shown as unavailable, never zero. **SIMULATED:** anvil fork of mainnet, impersonated owner, public anvil key as oracle signer, synthetic Goal ID and an assumed-complete panel |
| `npm --prefix service test` | 20 passed |
| `node --test judging/aggregate/aggregate.test.mjs judging/protocol/protocol.test.mjs operator/check-goal.test.mjs` | **33 passed**, including the new gate tests: 50 valid reports rank by summed score with a tie broken by the lower ID; judge-28 fenced JSON gives 49/50, gate closed; a wrong attempt binding gives 0 valid; a duplicate agent and a tampered or missing file are refused. FIXTURE scores and agent IDs |
| `node operator/check-goal.mjs rehearsal` | Exit 2. 49 of 50 valid, 50 distinct agents, judge-28 (agent 51080) `malformed`: fenced JSON inside prose. All 50 artifact SHA-256 values match the committed raw reports. No rehearsal was bought |
| `node web/tests/e2e/operator.mjs http://127.0.0.1:4173/` on `vite preview` | **27/27 passed** at 320 and 390 px: eight ordered owner actions, all blocked on today's closed contract; rehearsal blocked on judge-28; snapshot refused before the cutoff; malformed import refused; no overflow; no page errors; RPC failure shown as unavailable |
| `node web/tests/e2e/site.mjs http://127.0.0.1:4173/` | **36 of 37 checks passed** before my 300 s cap killed the run during the last check (Playwright "Target page … closed", exit 124). That check was not observed. The 390 px gift strip read live mainnet values: "Gift pool 0 ETH, 0/10,000 ornaments, 0 paid wishes, Sales closed: judging pending" |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | **16/16 passed** (render, layout at 320/390/1440, targets, contrast, casing, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion, share). On the 390 px screenshot the first screen shows the title, Guide, Connect, the camera bar, the tree, the gift strip and "Hang an ornament" |

Not run in this revision: `tests/fork/browser.fork.test.ts`, which drives the Owner tab through a fork; the service fork suite; real phones; real wallet extensions; screen readers; 200% zoom; RTL. No IMD fee, Goal, oracle request or mainnet transaction was made.

## Better Interface review (six domains) for the new controls

| Domain | Finding | Fix or status |
| --- | --- | --- |
| Accessibility | New inputs needed visible labels | "Projection URL" and "Launched Goal ID" are wrapped in `<label>` (`web/src/operator/OperatorPanel.tsx`, Judging Goal section). The recovery message uses `role=alert`, and Goal results use `role=status` |
| Layout | Two `https://` placeholders made the service field ambiguous to tests and to users | The service field keeps its own label. The e2e test uses the label (`web/tests/e2e/operator.mjs:100`). No overflow at 320 or 390 |
| Writing | Step titles stated the old order | Titles now read "Launch the 50-item judging Goal", "Validate 50 of 50 reports before binding" and "Bind the validated Goal", and each step's note says what is irreversible |
| Typography | No new sizes or faces | Probe: type-sizes and type-faces pass |
| Colors | Status shown by colour | Each precondition has ✓/✗ plus text, and the gate result states the counts |
| UI | Bind offered without validated reports | Blocked unless the panel is complete for the same Goal ID |

## Live site and publication

At 2026-12-12T07:36Z, `https://christmastree.imd.site/` served the **previous** build: CID `bafybeifnpj2ly4guzcwxg5jfla6csk3hjw2v6er3jcf7wx6e6qwxzl4eby`, `index.html` SHA-256 `0636c04dcdf0e147d6e237a1546785bb45c03c85842fce30ac46f3dd901725be`, script `assets/index-BXyv-p0s.js` (`e5266809…0d19`). This commit's export has `dist/index.html` `7ac7e1af8926d92e0d19f38b9c127707fc290869d98f8c39e943be8ba917efc9`, script `assets/index-M7iItjWK.js` (`c17515582d3217534f634fca0c2c897e633b108d610c87a49fe0e4b6fdbf36c4`), `dist/imd-deployment.json` `d1a174a7a88b866e1b572887e34878241965b78020cb38b242cf4b514849c432` and `dist/release-inventory.json` `12f14befe5397f666584c9a9d072e5c9d46340bedcd1d375d03429c95fb8d4a5`. IMD publishes the committed `dist/` after this job, so I could not verify the new build at the hostname. After publication, check that `https://christmastree.imd.site/imd-deployment.json` hashes to the value above.

---

# Earlier validation (launch-3725), 10 December 2026

Node 24, Foundry 1.9.0, headless Chromium from Playwright 1.65.2 with software WebGL. Requirement by requirement results are in [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md).

## Contract

| Check | Result |
| --- | --- |
| Code at `0xfe324945bf6dd21f293cfadeabf2515a76874055`, chain 1 | 19,486 bytes, keccak256 `0xca2246b2ae1aadab03e2e90a4011d54cafa0d1c41648cfe2bf8a42cbfdd2b6f5` |
| Built from `contracts/` (solc 0.8.30+commit.73712a01, optimizer 200, Cancun, no metadata) | Byte-equal after filling 7 immutable words, all `0x48e4e74fe1d0c14404ceb57b9fec5b21329c6ec9` |
| ABI hash | `b44fae9f3cff8d58c1ebacb4416c7a2661344fc622b5ae1480e2ad7f81a140cd`, re-checked by every site build |
| Deployment | Transaction `0x49659dddcc5fa211709eff0b17d120d7038d3b5e54984e0d4c834bd95674fe4c`, block 26599026 |
| State at finalized block 26599561 (`0xdd313a8740b06270cf9ff8f381efc0ce083672ad7f9fc272786b7bcd0248d477`) | Owner and fee beneficiary as expected. Sales never opened, not settled, signer and rules hash zero. No wishes, attempts, gifts or balance. Deadline 1798761600. |

`npm --prefix service run readiness` repeats the code, owner and state checks through two agreeing public RPCs. The result is stored in `web/deployment/readiness.json`.

## Commands and results

| Command | Result |
| --- | --- |
| `npm --prefix web run build` | Passed, including typecheck and 8 model digests |
| `IMD_FORK=1 npm --prefix web test` | 41 passed. 3 of them run on a local mainnet fork. |
| `npm --prefix service test` | 20 passed (rerun after the finality-quorum fix below) |
| `npm --prefix service run test:fork` | 9 passed (one flow in 8 steps) on a local mainnet fork, before the finality-quorum fix. Rerun after it: see below. |
| `node --test judging/aggregate/aggregate.test.mjs judging/protocol/protocol.test.mjs` | 29 passed |
| `node web/tests/e2e/site.mjs …` on the built site | 39 of 39 passed, [log](docs/evidence/browser-checks.txt) |
| Design probe, `taste.mjs` | 16 of 16 passed |

What the required cases covered:

| Case | Where | Result |
| --- | --- | --- |
| Purchase on a fork | Both fork suites | Exact splits. Wrong price, empty wish, taken slot and late purchase refused. |
| Repeat buyer, several wins, one claim | Both fork suites | Claims equal the wins plus referral credit. The contract ends at 0 wei. |
| Zero entries | Service fork suite | `no_entries`, and `startAttempt` reverts |
| Reorg, RPC failure | Service fork suite | Old snapshot refused. One dead provider is tolerated. Disagreement or total outage stops the service. |
| Tampering, replay | Both service suites | 12 altered attestations refused. An altered signature, a second settlement and a replayed failure revert on the deployed contract. |
| Size limits | Service tests, IMD free check | 16,384 bytes accepted, 16,385 refused, with one-, two- and four-byte characters |
| Recovery | Service tests | One charge after a lost answer plus a restart. Identical bytes resent when the payment never arrived. |

The fork suites impersonate the owner and use a public anvil key as oracle signer, on the fork only. The 50 judges, their reports and the panel are synthetic.

### Revision: finality and canonical hashes from one quorum

An independent review reported that `finalized()` in `service/src/chain.mjs` kept only the providers' finalized *heights*, then fetched the block at that height, and every cutoff header, from a fresh quorum of all providers. With four providers, A and B finalizing branch a at 105 but failing numbered reads, and C and D finalizing only 102 on branch b, the old code accepted branch b's blocks 103 and 104 as the finalized cutoff. That reproduced exactly with the previous `chain.mjs`: `ACCEPTED 105 0xbbbb…0069 103 104`.

The fix, in `service/src/chain.mjs` (`finality()`) and `service/src/rpc.mjs` (`subset()`):

- Each provider's own finalized block is kept, with that provider.
- Two providers that finalized the same height with different hashes stop the service with `rpc_disagreement`.
- The height used is the highest one that `agreement` providers call finalized. The quorum is the providers finalized at or above it. Each member's block at that height comes from its own finalized answer, or from that same provider by number. Every member that answers must give the same hash, and at least `agreement` must answer. Otherwise the service stops with `rpc_disagreement` or `rpc_unavailable`.
- A lagging provider's finalized block is checked against the quorum's block at that height. A block off the quorum's chain is `rpc_disagreement`.
- `getCode`, the cutoff binary search and both cutoff headers are read only from that quorum, and only at or below its finalized height. `assertCanonical` works out finality again and re-reads both headers from the new quorum. If finality has fallen back below a header, that is a `reorg`.

Results:

- The reviewer's scenario now fails closed with `rpc_unavailable`.
- The new test *Finality and canonical hashes come from one quorum* checks:
  - the reviewer's case, which is refused, and C/D are never asked for blocks above 102;
  - the same case on one branch, which is still refused;
  - conflicting finality at the same height;
  - a lagging provider finalized off the quorum's chain;
  - a provider that contradicts its own finalized block;
  - a healthy four-provider quorum, where the cutoff blocks come only from the finalizing providers;
  - re-verification after a hash change or a fall back in finality.
- `npm --prefix service test`: 20 of 20 passed.

The service fork suite was rerun three times after the fix. It did not complete on this machine. On the default `ethereum-rpc.publicnode.com` upstream, step 1 passed: the adapter's finalized deployment and status check ran on anvil through the new quorum code. A plain owner transaction then never confirmed (180 s viem receipt timeout), and `anvil_mine` timed out. On `eth.drpc.org`, anvil did not start within the 90 s setup limit. On `rpc.flashbots.net`, the upstream refused the fork's historical `eth_call`, and `anvil_mine` timed out again. Each later step then failed because a timed-out warp left the fork past the cutoff. These are upstream and fork-node timeouts, before or outside the changed code. The fork result for this revision is **not established**. Rerun it with `IMD_FORK=1 IMD_MAINNET_RPC=<reliable archive RPC> npm --prefix service run test:fork`.

### Corrections made along the way

- IMD's live schema refused the inherited Goal template because of an uppercase placeholder name. It now passes the free check.
- A site fork check read the claim balance at a block number cached by viem, and so failed on some runs. The test now asks for a fresh one. The site already did.
- The all-RPCs-failing browser check needs up to 80 seconds here, because software WebGL slows the page. The wait is now longer.

## IMD evidence

- 9,140 public attestations listed. All name signer `0x5598aa9146215bc13eb26f2c692ad1461fd32982`.
- 35 of them answer with a list of 32-byte values, the type this contract needs. All 35 were read. The largest panel had 70 seats with quorum 49.
- Public Goal `f0dc4094-b777-4a62-b803-ad13a67e1523` had 50 accepted items from 50 different agents. Its onchain receipt was still queued five days later.

## Design review

All six domains of the pinned Better Interface guide were reviewed on the built site. The core principles were applied; the long appendices were consulted only where relevant.

| Domain | Finding | Fix |
| --- | --- | --- |
| Accessibility | Medium: readiness status must not rely on colour | Each row says Verified, Not verified or Missing (`web/src/App.tsx`, `Readiness`) |
| Layout | High: allocation labels clipped, and the 5% share had none | Bar without text, plus a full legend (`web/src/ui/Guide.tsx`, `.split-key` in `web/src/styles.css`) |
| Layout | High: the wish was cut to two lines before purchase | Whole wish shown (`.wish-full` in `web/src/styles.css`) |
| Layout | Medium: changing tab kept the old scroll position, landing mid-panel | Panel returns to its top (`web/src/App.tsx`) |
| Writing | High: static text presented as current status | Guide status reads the contract, and release notes are dated |
| Writing | Medium: "credited refunds" contradicted the no-refunds rule | Removed |
| Typography | None open: 1 family, 3 weights, 5 sizes | |
| Colors | Medium: text showed through the sticky headings | Opaque heading backgrounds (`--surface-solid`) |
| UI | High: Buy depended on the contract alone | Also needs every check verified and the owner's authorisation (`web/src/release.ts`) |

Screenshots at 320, 390 and 1440 px are in [docs/evidence/screenshots](docs/evidence/screenshots): first screen, full wish, and allocation labels. The Judging tab is shown at 390 px.

Not checked: screen readers, native 200% zoom, right-to-left text, real phones, real wallet extensions, WebKit, and text contrast over the 3D scene.

## Live site

Fetched at 13:11 UTC: HTTP 200, with the previous build (`index-BXyv-p0s.js`) and the old hostname in its share data. IMD publishes this repository's `dist/` after the job, so the new build could not be checked at the hostname.

Build identity of this release: script `index-UvDPkGPu.js`, `dist/imd-deployment.json` SHA-256 `c460c8a4afb9b94191f0f6e051727bb3cd5c4b967519acfd6a69e5e614a86518`. That file lists the SHA-256 of all other exported files.

## Limits

- No paid IMD call was made, so quoting, payment, judging and signing are unproven against the real service.
- The service has no host. Its browser panel was tested with canned answers, not in a deployed setup.
- The site shows order status and fees but not the settlement transaction. That comes from `GET /v1/settlement`, to be sent from a wallet.
- The judging terms differ from the earlier published draft (lowercase placeholder, shorter Goal body). Nothing had been set onchain.

## Revision, 11 December 2026: reviewer findings

All eleven reopened findings reproduced in code. Each is fixed; `.imd-responses.json` has the details. Nothing was sent to mainnet, and no IMD order, fee or rehearsal was bought.

**Release inventory.** `web/scripts/release-inventory.mjs` runs in `npm run build`. It fails the build if any manifest asset or any of the 50 rehearsal reports is missing or changed. It then writes `dist/release-inventory.json` with the path, size and SHA-256 of 78 exported files. `sourceRevision` is the git tree ID of `web/` (`769566df7252e9ed363a88f7d0efaa7c5c22b2bf`), computed the way git computes tree IDs: the algorithm reproduced `git rev-parse HEAD:contracts` and `HEAD:judging` exactly. After commit, `git rev-parse <commit>:web` must equal it. The inventory digest is `3e37ba3f61dad64c901aaba60880647a8b04a713671451ea514c7f43c067b7be`. The site accepts the inventory only if that digest recomputes over the file list.

**Rehearsal reports.** The 50 raw `result.md` files of job 5754615d were fetched from `https://api.imd.fun/artifacts/<hash>`, each SHA-256 checked (50/50), and stored unchanged in `web/public/evidence/rehearsal-5754615d/reports/`. They were previously under `artifacts/`, which `.git/info/exclude` ignores, so they were never committed. judge-28 (`fbe8372d…`) is the fenced-JSON file, and it shows as malformed.

### Commands and results (this revision)

| Command (from `web/`) | Result |
| --- | --- |
| `npm ci` | 122 packages |
| `npx tsc -b` | clean |
| `npx vitest run` | 9 files passed, 2 fork files skipped; 75 passed, 7 skipped. New: `tests/revision.test.ts` (13 tests) and an account-switch test in `tests/service.test.tsx` |
| `IMD_FORK=1 IMD_MAINNET_RPC=<mainnet RPC> npx vitest run tests/fork --testTimeout=400000` | 6 passed, 1 timed out (an `anvil_mine` of 80 blocks hit viem's 10 s default). After raising the test client timeout, the N=0 test was re-run alone with `-t "N=0"`: passed. All 7 fork tests have passed. |
| `npm run build` | built; 77 manifest assets; release inventory 78 files; copied to `../dist` |

Fork evidence (SIMULATED, local anvil fork of mainnet at block 26607113, chain 1, contract 0xfe32…4055): 5 purchases; gift pool 0.02135 ETH; total claimable 0.00965 ETH; balance 0.031 ETH = pool + claimable. The snapshot found the cutoff pair 26607129 → 26607130. The browser's recomputed `wishesHash` `0xdcbf7bc1…` and `snapshotHash` `0x28d91083…` (which includes totalGiftContributed) equal the deployed contract's values, and the imported file re-verified against the fork. Settlement was refused for a wrong signature, a wrong question binding, wrong winners and another oracle request ID. The correctly bound simulated result settled once, and claims paid. The signer is a public anvil test key, and the oracle request, Goal admission and fee record are simulated.

### Browser checks: not run in this revision

Playwright's Chromium could not start on this machine (`libnspr4.so: cannot open shared object file`), and system libraries cannot be installed here. Neither the design probe (`taste.mjs`) nor the scripted 320/390/1440 checks ran. So these were not observed in a browser this round: the operator sheet's width at 320px after the `.pre li` wrap fix, the refused-file rows after a malformed import, the stale notice in the mobile sheet, and the continuation export. They are covered by unit and component tests and by the source change. Each still needs a rendered check.
