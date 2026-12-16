# Owner runbook: terms to claims

> **16 Dec 2026: the site now uses ImdChristmasTreeV4 at `0xB17540eB2fB03Ef710107B5815162463Ff017C1f` (Ethereum mainnet, deployed at block 26634923).** The steps below were written for V3 and apply to V4 with the same function names, plus V4's owner fallback (`proposeManual`, `cancelManual`, `finalizeManual`), which the site offers in Judging only after a bound Goal has waited 7 days and its 50 reports have been re-checked. Every V3 signature, including the earlier 52-vote Oracle test, cannot settle V4. Sales stay closed.

Contract (historical, V3) `0xfe324945bf6dd21f293cfadeabf2515a76874055` on Ethereum mainnet (chain 1). Owner, founder and operations: `0x48E4E74fE1d0c14404cEB57B9fec5b21329C6ec9`. All contract calls below go to the contract with value 0 and are signed in the owner's own wallet. The site simulates each one first ("Re-read, simulate and review") and never signs. Open the site, connect the owner wallet, then open the **Owner** tab. It lists these steps in order and shows each one's preconditions as read from the chain.

**Status on 2026-12-12: no step is ready. Sales are closed and must stay closed** until the release checks in `web/deployment/readiness.json` are verified (see "Open blockers"). The payout flow is **not ready**.

| # | Step | Who | When | Command or control |
|---|---|---|---|---|
| 1 | `setJudgingTerms(address,uint16,uint16,uint16,string,(string,string)[])` | Owner | Before `openSales`. You can repeat it until then | `npm --prefix service ci && npm --prefix service run proposals -- proposals.json` builds the unsigned call and simulates it. Import `proposals.json` in Owner → "Import operator files", review it, then send it |
| 2 | `openSales()`: **irreversible**, freezes the signer and terms | Owner | Before 2027-01-01 00:00 UTC, and only after every readiness check passes and you have authorised sales | Owner tab, step 2. The site keeps Buy off until `readiness.json` has `ready: true` and `salesAuthorized: true` |
| 3 | Export the finalized snapshot | Anyone | After the first block at or after the cutoff is finalized (about 15 min) | Owner → "Finalized paid-wish snapshot" → Export. N = 0 stops here: `startAttempt` reverts and nothing can settle |
| 4 | Launch the 50-item judging Goal | Owner pays IMD | After step 3, before step 6 | Owner → "Judging Goal". (a) **Download projection**, then host it at any public HTTPS URL. Judges check its keccak256, so the host does not need to be trusted. (b) Enter the URL and click **Build Goal body**, then **Download Goal body** (`goal-start-request.json`). (c) `node operator/goal-start.mjs quote goal-start-request.json` (free: validates the request and saves a priced order, quoted at 0.5 IMD). (d) Pay that order from the owner wallet through IMD's paid-request flow (`POST /requests/{id}/submit`, x402 plus an EIP-712 QuoteApproval). The returned `jobId` is the Goal ID |
| 5 | **Validate 50 of 50 reports before binding** | Anyone | When the Goal shows 50 accepted items | In the site, enter the Goal ID, click **Fetch IMD records**, then **Check 50 reports**. From a shell: `node operator/check-goal.mjs goal <goal-id> --snapshot imd-tree-snapshot-<block>.json --attempt <attemptCount+1> --out reports-check.json`. Exit 0 means 50 valid reports from 50 distinct agents. Exit 2 means the gate is closed |
| 5r | Recovery when step 5 fails | Owner | Before step 6 | Do **not** start or bind. Keep the raw files. Build a new Goal body (new `requestKey`) for the **same** attempt number and launch a new Goal (step 4). Nothing has happened on-chain, so this costs only the new Goal fee. The judge count is never reduced and reports are never repaired |
| 6 | `startAttempt()` | Owner | After step 5 passes | Owner tab, step 5. Opens a 3,600 s window |
| 7 | `bindGoal(bytes16)`: **irreversible** | Owner (the starter) | Within 3,600 s of step 6 | Owner tab, step 6. It is offered only when the validated Goal ID equals the launched Goal ID |
| 8 | Oracle request | Owner pays IMD | After step 7 | `oracle.request` for `questionDocument(deployBlock, lastBlockBeforeCutoff)`, panel within the frozen floors (0.5 IMD quoted) |
| 9 | Verify the signed result | Anyone | When the attestation exists | Owner → "Signed result and settlement" → import the settlement file and click **Verify signed result**. It checks the EIP-712 signer, the question hash and every binding, compares the winners with the ranking from step 5, and simulates `settle` |
| 10 | `settle(attestation, signature)` | Anyone | After step 9 passes | Owner tab, step 7 |
| 11 | `claim()` | Each credited wallet | After settlement. Referral and fee credit can be claimed earlier | Account tab → Claim. One claim pays every win and credit of that wallet. A second claim reverts with "nothing to claim" |

If an attempt is started but nothing is bound, anyone may call `voidExpiredAttempt()` once 3,600 s have passed. The owner can then repeat step 6, but the attempt number goes up. Reports name the attempt, so the Goal from step 4 no longer matches and a new Goal is needed.

Ranking: each report gives every wish sincerity 0–40, originality 0–30 and impact 0–30. A wish's total is the sum of all three scores across all 50 reports. Totals are ranked descending, ties go to the lower wish ID, and the top min(10, N) wishes win. The gift pool is split equally between winners under the contract's own rounding.

## Open blockers (as of 2026-12-12)

1. **No production oracle signer has been committed.** `openSales` freezes the signer, and the contract has no way to rotate it. IMD has not stated that attester `0x5598…2982` and the `IdentityMD Oracle` v2 domain will last until settlement.
2. **No signed terminal failure.** IMD does not sign the all-`ff` answer, so a bound attempt with a failed panel cannot be released. Validate-before-bind (step 5) reduces this risk but does not remove it.
3. **JSON enforcement of judge output is unproven.** No real agent has yet produced `imd-tree-report-v1` under `output.format: "json"`. Rehearsal 5754615d is still at 49 of 50 because judge-28 returned fenced JSON. Step 5 refuses such a Goal before binding.
4. **Judges and oracle panel might overlap.** No public seat list proves they are disjoint.
5. **Publication.** The site at christmastree.imd.site served the 2026-12-10 build when this was written (see VALIDATION.md). After IMD publishes this commit's `dist/`, compare the served `imd-deployment.json` SHA-256 with `dist/imd-deployment.json`.
