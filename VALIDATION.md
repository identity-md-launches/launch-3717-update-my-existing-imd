# Validation, 14 December 2026 (this revision)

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
