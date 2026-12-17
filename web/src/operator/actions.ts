// The owner's remaining actions, in order, with ABI signatures, decoded arguments and preconditions read
// from chain state. Eligibility is derived by simulating from the caller with the verified ABI: a call the
// deployed code refuses with Unauthorized is shown as owner-only, never promised as permissionless.
import { type Abi, type AbiFunction, type AbiParameter, type Address, type PublicClient } from "viem";
import {staged, readyFor, fixedArgs} from "../launch";
import type { Runtime } from "../config";
import type { TreeState } from "../chain";
import { formatEth, ZERO, ZERO32 } from "../lib";
import { openGates, purchasesAllowed, termsProblems, type ReleaseRecord } from "../release";

const fmtType = (p: AbiParameter): string => (p.type.startsWith("tuple") ? `(${((p as { components?: AbiParameter[] }).components ?? []).map(fmtType).join(",")})${p.type.slice(5)}` : p.type);
export function signatureOf(abi: Abi, name: string): string {
  const f = abi.find((x) => x.type === "function" && x.name === name) as AbiFunction | undefined;
  return f ? `${name}(${f.inputs.map(fmtType).join(",")})` : `${name}: not in the verified ABI`;
}
export function argNames(abi: Abi, name: string): AbiParameter[] {
  return ((abi.find((x) => x.type === "function" && x.name === name) as AbiFunction | undefined)?.inputs ?? []) as AbiParameter[];
}
const show = (v: unknown): string => typeof v === "bigint" ? v.toString() : Array.isArray(v) ? `[${v.map(show).join(", ")}]` : v && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${k}: ${show(x)}`).join(", ")}}` : String(v);

export interface Pre { ok: boolean; text: string }
export interface Step {
  n: number; key: string; title: string; kind: "contract" | "offchain"; functionName?: string; signature: string | null;
  args: { name: string; type: string; value: string }[]; argValues?: readonly unknown[]; pre: Pre[]; state: "done" | "ready" | "blocked"; note: string;
}
export interface StepContext {
  release?: ReleaseRecord; caller?: Address; now: bigint; bindWindow: bigint;
  termsArgs?: readonly unknown[] | null;
  /** The reviewed fixed Goal body and the service's admitted record for that exact request and attempt. */
  goal?: { reviewed: boolean; reviewErrors: string[]; jobId: string | null; bytes16: `0x${string}` | null; admitted: boolean; admissionErrors: string[] } | null; feeApproved?: boolean;
  /** A post-cutoff snapshot verified against the finalized chain (export, or import that passed verifySnapshotFile). */
  cutoffSnapshot?: { ok: boolean; text: string } | null;
  settlementSupported?: boolean; settlementArgs?: readonly unknown[] | null; claimable?: bigint | null;
  /**
   * Validate-before-bind: the 50-report check of the launched Goal, run against the attempt the reports name
   * (the next attempt before startAttempt, the active one after). Only a complete 50-of-50 panel from 50 distinct
   * IMD agents for this exact Goal ID lets the owner start and bind.
   */
  panel?: { complete: boolean; goalId: string | null; text: string } | null;
}

export function ownerSteps(rt: Runtime, t: TreeState, c: StepContext): Step[] {
  const isOwner = !!c.caller && c.caller.toLowerCase() === t.owner.toLowerCase();
  const owner: Pre = { ok: isOwner, text: c.caller ? (isOwner ? "Connected wallet is the owner" : `Owner-only: connected ${c.caller} is not ${t.owner}`) : `Owner-only: connect ${t.owner}` };
  // setJudgingTerms stores the signer and panel numbers; rulesHash is fixed later, by openSales.
  const phased=staged(c.release);
  const termsSet = phased ? readyFor(c.release,t,"openSales") || t.salesOpened : t.oracleSigner !== ZERO && t.rulesHash !== ZERO32;
  const afterCutoff = t.blockTime >= t.deadline;
  const active = t.attempts.find((a) => a.id === Number(t.activeAttempt));
  const bound = !!active && !/^0x0+$/.test(active.goalId);
  const gates = openGates(c.release).length;
  const mk = (n: number, key: string, title: string, functionName: string | undefined, argValues: readonly unknown[] | undefined, pre: Pre[], done: boolean, note: string, kind: Step["kind"] = "contract"): Step => ({
    n, key, title, kind, functionName, signature: functionName ? signatureOf(rt.abi, functionName) : null,
    args: functionName && argValues ? argNames(rt.abi, functionName).map((p, i) => ({ name: p.name ?? `arg${i}`, type: fmtType(p), value: show(argValues[i]) })) : [],
    argValues, pre, state: done ? "done" : pre.every((p) => p.ok) ? "ready" : "blocked", note,
  });
  return [
    mk(1, "freeze", phased?"Set judging terms":"Freeze judging terms", "setJudgingTerms", phased?fixedArgs(rt.abi):c.termsArgs ?? undefined, phased ? [
      owner, {ok:readyFor(c.release,t,"setJudgingTerms"), text:termsSet?"Reviewed V4 configuration set":"Requires verified V4, empty terms and time before cutoff."}
    ] : [
      owner, { ok: !t.salesOpened, text: t.salesOpened ? "Sales already opened: terms are frozen" : "Sales not opened yet" },
      { ok: !!c.termsArgs, text: c.termsArgs ? "Validated owner proposal imported (owner.mjs setupProposals)" : "Import the operator's unsigned setJudgingTerms proposal" },
      // Its own postcondition (gate onchain-terms: the rulesHash this call writes) cannot be a precondition.
      (() => { const n = termsProblems(c.release).length; return { ok: n === 0, text: n ? `${n} release preconditions open besides onchain-terms (including signer, panel and public access checks)` : gates ? "Every release gate except onchain-terms, which this call sets, is verified" : "All release gates verified" }; })(),
    ], phased?termsSet:t.salesOpened, "Review the signer and rules. They become permanent when sales open."),
    mk(2, "open", "Open sales after acceptance", "openSales", [], [
      owner, { ok: termsSet, text: termsSet ? `Terms set (signer ${t.oracleSigner})` : "Terms not set: no oracle signer" },
      { ok: !t.salesOpened, text: t.salesOpened ? "Already open" : "Not yet opened" },
      { ok: !afterCutoff, text: afterCutoff ? "Cutoff passed" : "Before the 2027-01-01 00:00 UTC cutoff" },
      { ok: phased?readyFor(c.release,t,"openSales"):purchasesAllowed(c.release), text: phased?"Requires exact on-chain V4 rules, signer and thresholds. Only your signed transaction opens sales.": purchasesAllowed(c.release) ? "Release accepted and owner authorised sales" : "Release gates open or owner has not authorised sales" },
    ], t.salesOpened, "IRREVERSIBLE: opens real-ETH sales and freezes the terms."),
    mk(3, "goal", "Launch the 50-item judging Goal", undefined, undefined, [
      { ok: afterCutoff, text: afterCutoff ? "Cutoff passed" : "Waiting for 2027-01-01 00:00 UTC" },
      { ok: t.salesOpened, text: t.salesOpened ? "Terms frozen by openSales" : "Sales were never opened: there is nothing to judge" },
      { ok: !!c.cutoffSnapshot?.ok, text: c.cutoffSnapshot ? (c.cutoffSnapshot.ok ? c.cutoffSnapshot.text : "Verified snapshot has no paid wishes: N = 0, stop here") : afterCutoff ? "Export or import a verified finalized post-cutoff snapshot" : "Finalized cutoff snapshot unavailable before the cutoff" },
      { ok: !!c.goal?.reviewed, text: c.goal?.reviewed ? "Goal body equals the fixed 50-item template with this snapshot's projection hash" : `Build or import the Goal body${c.goal?.reviewErrors[0] ? `: ${c.goal.reviewErrors[0]}` : ""}` },
      { ok: !!c.goal?.admitted, text: c.goal?.admitted ? `Goal ${c.goal.jobId} found in IMD's public records` : `Launch it with IMD goal.start from the owner wallet, then enter the Goal ID${c.goal?.admissionErrors[0] ? `: ${c.goal.admissionErrors[0]}` : ""}` },
    ], bound || t.settled || !!c.panel?.complete, "Paid to IMD (0.5 IMD quoted) by the owner's wallet. Nothing on-chain changes, so a bad Goal costs only its fee.", "offchain"),
    mk(4, "validate", "Validate 50 of 50 reports before binding", undefined, undefined, [
      { ok: !!c.goal?.admitted, text: c.goal?.admitted ? `Goal ${c.goal.jobId}` : "No launched Goal yet" },
      { ok: !!c.panel?.complete && (!c.goal?.jobId || c.panel.goalId === c.goal.jobId), text: c.panel ? c.panel.text : "Fetch the Goal's reports from IMD and check them" },
    ], bound || t.settled, "Malformed or missing reports block here. Recovery: launch a new Goal with a new requestKey. Never bind a Goal that failed this check.", "offchain"),
    mk(5, "start", "Start the judging attempt", "startAttempt", [], [
      owner, { ok: afterCutoff, text: afterCutoff ? "Cutoff passed at a confirmed block" : "Waiting for 2027-01-01 00:00 UTC" },
      { ok: !!c.cutoffSnapshot?.ok, text: c.cutoffSnapshot ? (c.cutoffSnapshot.ok ? c.cutoffSnapshot.text : "Verified snapshot has no paid wishes: N = 0, stop here") : afterCutoff ? "Waiting for a finalized cutoff: export or import a verified post-cutoff snapshot" : "Finalized cutoff snapshot unavailable before 2027-01-01 00:00 UTC" },
      { ok: t.wishCount > 0n, text: t.wishCount > 0n ? `N = ${t.wishCount} paid wishes` : "N = 0: nothing to judge; stop here" },
      { ok: t.activeAttempt === 0n && !t.settled, text: t.settled ? "Already settled" : t.activeAttempt ? `Attempt #${t.activeAttempt} already active` : "No active attempt" },
      { ok: termsSet, text: termsSet ? "Terms frozen" : "Terms not set" },
      { ok: !!c.panel?.complete, text: c.panel?.complete ? "50 of 50 valid reports for the Goal you will bind" : "Validate the Goal's 50 reports first (step 4): starting opens a one-hour bind window" },
    ], !!active || t.settled, "Opens a 3,600 s window to bind the already validated Goal."),
    mk(6, "bind", "Bind the validated Goal", "bindGoal", c.goal?.admitted && c.goal.bytes16 ? [c.goal.bytes16] : undefined, [
      owner, { ok: !!active && !bound, text: active ? (bound ? "Already bound" : `Attempt #${active.id} awaiting a Goal`) : "No active attempt" },
      { ok: !!active && t.blockTime < active.startedAt + c.bindWindow, text: active ? `Bind window ends ${new Date(Number(active.startedAt + c.bindWindow) * 1000).toISOString()}` : "Window opens at startAttempt" },
      { ok: !!c.goal?.reviewed, text: c.goal?.reviewed ? "Goal body reviewed" : "Goal body not reviewed" },
      { ok: !!c.goal?.admitted, text: c.goal?.admitted ? `Goal ID ${c.goal.jobId}` : `No launched Goal${c.goal?.admissionErrors[0] ? `: ${c.goal.admissionErrors[0]}` : ""}` },
      { ok: !!c.panel?.complete && c.panel.goalId === c.goal?.jobId, text: c.panel?.complete ? (c.panel.goalId === c.goal?.jobId ? "Its 50 reports are valid for this attempt" : `Validated Goal ${c.panel.goalId} is not ${c.goal?.jobId}`) : "Reports not validated: binding an unusable Goal would hold the gifts" },
    ], bound || t.settled, "Irreversible: a bound attempt has no time expiry."),
    mk(7, "settle", "Settle with the verified signed result", "settle", c.settlementArgs ?? undefined, [
      { ok: bound, text: bound ? "Goal bound" : "No bound Goal" },
      { ok: t.oracleSigner !== ZERO, text: t.oracleSigner !== ZERO ? `Signer ${t.oracleSigner}` : "No oracle signer frozen" },
      { ok: !!c.settlementSupported, text: c.settlementSupported ? "Signed result verified against the deployed verifier and simulated" : "No supported, verified signed result" },
    ], t.settled, "Anyone may deliver a verified result; the contract checks it again."),
    mk(8, "claim", "Claim for eligible wallets", "claim", [], [
      { ok: t.settled, text: t.settled ? "Settled" : "Not settled" },
      { ok: (c.claimable ?? 0n) > 0n, text: c.claimable == null ? "Connect a wallet to read its claimable balance" : c.claimable > 0n ? `Connected wallet can claim ${formatEth(c.claimable, 18)} (all its wins together)` : "Connected wallet has nothing to claim" },
    ], false, "One claim pays every win and referral credit of the wallet."),
  ];
}

export interface Review {
  scope: string; step: number; functionName: string; args: readonly unknown[]; block: bigint; gas: bigint;
  maxFeePerGas: bigint; maxPriorityFeePerGas: bigint; costCap: bigint; simulated: true;
}

/** Re-read and simulate from the caller at the current block, then price it. Throws with the decoded revert. */
export async function prepareReview(client: PublicClient, rt: Runtime, caller: Address, scope: string, step: Step): Promise<Review> {
  if (!step.functionName || !step.argValues) throw new Error("Nothing to send for this step.");
  const block = await client.getBlockNumber({ cacheTime: 0 });
  const params = { address: rt.address, abi: rt.abi, functionName: step.functionName, args: step.argValues, account: caller } as never;
  try { await client.simulateContract({ ...(params as object), blockNumber: block } as never); } catch (e) {
    const msg = ((e as { shortMessage?: string }).shortMessage ?? (e as Error).message).split("\n")[0];
    throw new Error(/Unauthorized/.test(msg) ? `The deployed contract refuses this call from ${caller} (Unauthorized): owner-only.` : `Simulation reverted at block ${block}: ${msg}`);
  }
  const [gas, fees] = await Promise.all([client.estimateContractGas(params), client.estimateFeesPerGas()]);
  return { scope, step: step.n, functionName: step.functionName, args: step.argValues, block, gas, maxFeePerGas: fees.maxFeePerGas!, maxPriorityFeePerGas: fees.maxPriorityFeePerGas!, costCap: gas * fees.maxFeePerGas!, simulated: true };
}
