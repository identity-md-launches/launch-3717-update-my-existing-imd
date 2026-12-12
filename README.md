# IMD Christmas Tree

A shared 3D fir on Ethereum. Each ornament carries one paid wish, and up to ten judged wishes share the gift pool.

Site: <https://christmastree.imd.site/>. Contract: [`0xfe324945bf6dd21f293cfadeabf2515a76874055`](https://etherscan.io/address/0xfe324945bf6dd21f293cfadeabf2515a76874055) (ImdChristmasTreeV3, chain 1).

**Sales are closed, and the payout flow is not ready.** Open blockers: the oracle signer is not committed, there is no signed terminal failure, and real judges have not yet produced JSON reports. See [docs/owner/OWNER.md](docs/owner/OWNER.md). Nothing in this repository opens sales.

## This revision (2026-12-12)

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
| `contracts/` | V3 source and ABI, used to check the deployed bytecode |
| `docs/ACCEPTANCE.md` | Each requirement: run, simulated, or not run |
| `docs/service/` | [HTTP interface](docs/service/API.md) and [operations](docs/service/OPERATIONS.md) |
| `docs/owner/setup-proposals.json` | Unsigned owner transactions, for review only |
| `dist/release-inventory.json` | Tested source tree (git tree ID of `web/`), and path, size and SHA-256 of every exported file. Embedded in the same-name `job.continue` request |
| `VALIDATION.md`, `DESIGN.md` | Test evidence and the design system |

## Install, preview, rebuild

Node 24.

```sh
cd web
npm ci
npm run dev        # local development
npm run build      # typecheck, build, write imd-deployment.json and release-inventory.json, copy to ../dist
npm run preview    # serve the build at http://localhost:4173
npm test
```

Commit `dist/` with every source change.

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
