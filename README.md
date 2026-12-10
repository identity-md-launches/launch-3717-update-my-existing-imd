# IMD Christmas Tree: V3 mainnet website

The existing IMD Christmas Tree site (tree, frogs, courtyard artwork, 10,000 slots, ornament prices, mobile panels and RPC fallbacks), moved from the Sepolia V1 contract to the verified **ImdChristmasTreeV3** on **Ethereum mainnet (chain 1)** at [`0xfe324945bf6dd21f293cfadeabf2515a76874055`](https://etherscan.io/address/0xfe324945bf6dd21f293cfadeabf2515a76874055). It is meant to replace the site at `imd-christmas-tree-hang-an-13a0.imd.site`.

| Path | Contents |
| --- | --- |
| `web/` | Vite + React + TypeScript source, `package-lock.json`, tests, build scripts, `deployment/mainnet.json` |
| `dist/` | The committed static export (relative `./` asset URLs, hash routing). The host serves this as is |
| `contracts/` | V3 Solidity source and ABI copied from the published V3 repository, used to verify the deployed bytecode |
| `DESIGN.md` | Tokens, type, components and responsive behaviour of the final source |
| `VALIDATION.md` | Contract verification, test evidence, design review and remaining blockers |

Source: [launch-3716 V3 repository](https://github.com/identity-md-launches/launch-3716-release-imdchristmastreev3-merged-trunk) at `8a39779ce18a3862887d89a0f3f86149a35702ae`. That repository's `web/` is the published site's source.

## Install, preview, rebuild

Requires Node 20+ (tested on Node 24).

```sh
cd web
npm ci                 # install from the lockfile
npm run dev            # local dev server
npm run build          # tsc -b, vite build, verify model digests, write imd-deployment.json, copy web/dist to ../dist
npm run preview        # serve web/dist at http://localhost:4173
npm run typecheck
npm test               # vitest unit tests (fork tests skipped unless IMD_FORK=1)
```

Rebuild after any source change and commit `dist/` with it. `web/dist/` and `web/node_modules/` are git-ignored by `web/.gitignore`: `web/dist` is the same files as the root `dist/` (about 3.2 MB), so committing it would count the export twice against the 8 MiB budget.

Optional checks (they need extra tools; see VALIDATION.md for the results):

```sh
# local mainnet fork: buy -> paid-wish indexing -> referral credit -> settlement -> claim (needs Foundry's anvil)
IMD_FORK=1 npx vitest run tests/fork
# browser checks against the export (needs Playwright's Chromium): start `npm run preview` first
node tests/e2e/site.mjs http://127.0.0.1:4173/
```

## Configuration

`web/deployment/mainnet.json` holds the chain, contract address, ABI hash (checked at build time against `public/abi/ImdChristmasTreeV3.json`), deployment block for log scans, expected owner, public RPCs and `wallet_addEthereumChain` parameters. There are no keys, project IDs or private RPCs.

## What the site does and does not send

Every transaction is simulated, then sent to the connected wallet for the user to review and sign; nothing is signed by the site.

- Visitors: `buy` (enabled only while the contract's `salesOpen()` is true; it is false now) and `claim`. `voidExpiredAttempt` appears only when an unbound attempt has expired.
- The connected wallet that equals `owner()`: `startAttempt` and `bindGoal` in the Owner tab, which no other wallet sees.
- Never offered: `setJudgingTerms`, `openSales` and `settle`. No production oracle signer or verified judging service exists, so purchase activation stays disabled. See VALIDATION.md, "Remaining integration blockers".

## Results (from VALIDATION.md)

- Production build: passed. Typecheck (`tsc --noEmit`): passed.
- Unit tests: 31 passed. Mainnet fork flow: 3 passed. Browser e2e: 24/24 passed. Design probe: 16/16 passed.
- The browser checks used headless Chromium on this machine. They were not run on real phones or with real wallet extensions.
