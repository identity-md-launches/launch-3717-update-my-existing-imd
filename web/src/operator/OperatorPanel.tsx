import {staged, checkSources, separate, RULES, SIGNER} from "../launch";
import { JuryRehearsal } from "../ui/JuryRehearsal";
// Operator and owner review: ordered owner actions, the finalized snapshot export, judging evidence
// (bundled rehearsal or imported files), signed-result verification, the operator service and the
// same-name publication request. Everything renders wish and report text as plain text.
import { useEffect, useMemo, useState, useRef } from "react";
import { decodeFunctionData, formatGwei, getAddress, type Address, type Hex, type PublicClient } from "viem";
import type { Runtime } from "../config";
import type { TreeState, TxRequest } from "../chain";
import { formatEth, short, uuidToBytes16 } from "../lib";
import { closedReason } from "../release";
import { ownerSteps, prepareReview, type Review, type Step } from "./actions";
import {
  continuationRequest, download, fetchGoalEvidence, reviewQuote, fetchService, loadInventory, loadServiceUrl, readProjectHead, REHEARSAL_DIR, REHEARSAL_JOB, runFreeCheck,
  saveServiceUrl, validateServiceUrl, type Fetched, type Inventory,
} from "./adapter";
import { attemptContext, buildGoal, projectionUrlOk, reviewAdmission, reviewGoalBody, reviewPublicGoal, TASK_KEYS, TEMPLATE_HASH, uuidWord, type AttemptContext } from "./goal";
import { loadEvidence } from "./loadEvidence";
import { type PanelCheck, type ResultFile, type Submission } from "./reports";
import { buildOracle, loadOracle, readOracle } from "./oracle";
import { verifySettlement, type OracleBinding, type SettlementReview } from "./settlement";
import { buildSnapshot, MAX_SNAPSHOT_FILE_BYTES, projectionHash, recheckCutoff, type SnapshotExport } from "./snapshot";
import { classifyImport } from "./imports";
import { canonicalJson, KINDS, sha256Text } from "./validate";

interface Imported { name: string; kind: string | null; value: unknown; raw: string; errors: string[]; sha256: string }
export interface OperatorProps {
  rt: Runtime; client: PublicClient; tree: TreeState | null; error: string | null; address?: Address; scope: string; claimable: bigint | null;
  ready: boolean; busy: boolean; run: (r: TxRequest) => Promise<void>;
}
const REHEARSAL_IDS = Array.from({ length: 12 }, (_, i) => i + 1);

const bytesToUuid = (h: string) => { const r = h.slice(2).toLowerCase(); return /^[0-9a-f]{32}$/.test(r) && /[1-9a-f]/.test(r) ? `${r.slice(0, 8)}-${r.slice(8, 12)}-${r.slice(12, 16)}-${r.slice(16, 20)}-${r.slice(20)}` : null; };

export function OperatorPanel(p: OperatorProps) {
  const { rt, client, tree, address, scope } = p;
  const [imports, setImports] = useState<Imported[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const phased=staged(rt.manifest.release);
  const reviewRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{ if(review)reviewRef.current?.scrollIntoView?.({block:"start"}); },[review]);
  const [accepted,setAccepted]=useState(false);
  const [preparing,setPreparing]=useState(false);
  useEffect(()=>setAccepted(false),[scope,review]);
  const [reviewNote, setReviewNote] = useState("");
  const [snap, setSnap] = useState<{ text: string; tone: string; file?: SnapshotExport }>({ text: "", tone: "" });
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [panel, setPanel] = useState<{ label: string; check: PanelCheck | null; error: string | null; goalId?: string; context?: string }>({ label: "", check: null, error: null });
  const [oracleId, setOracleId] = useState("");
  const [oracleNote, setOracleNote] = useState("");
  const [checking, setChecking] = useState(false);
  const [settle, setSettle] = useState<SettlementReview | null>(null);
  const [svcInput, setSvcInput] = useState(loadServiceUrl() ?? "");
  const [svc, setSvc] = useState<string | null>(loadServiceUrl());
  const [svcErr, setSvcErr] = useState("");
  const [svcData, setSvcData] = useState<Record<string, Fetched>>({});
  const [inv, setInv] = useState<Inventory | null | undefined>(undefined);
  const [head, setHead] = useState<{ head: string | null; error: string | null } | null>(null);
  const [check, setCheck] = useState<Fetched | null>(null);
  const [ctx, setCtx] = useState<{ ctx: AttemptContext | null; error: string | null }>({ ctx: null, error: null });
  const [goalIdInput, setGoalIdInput] = useState("");
  const [publicGoal, setPublicGoal] = useState<{ id: string; goal: unknown; job: unknown; errors: string[] } | null>(null);
  const [projUrl, setProjUrl] = useState("");
  const [built, setBuilt] = useState<{ body: unknown; text: string } | null>(null);

  // Any network or account change discards a prepared review: it must be re-read and simulated again.
  useEffect(() => { if (review && review.scope !== scope) { setReview(null); setReviewNote("Network or account changed. The prepared transaction was discarded; review it again."); } }, [scope, review]);
  useEffect(() => { void loadInventory().then(setInv); }, []);
  // The frozen attempt context every report and projection must name, read at the same confirmed block.
  const active = tree?.activeAttempt ?? 0n;
  // Validate-before-bind: before startAttempt the reports name the next attempt (attemptCount + 1). snapshotHash
  // is fixed once the cutoff passes, so the context is the same one startAttempt will commit to.
  const target = active !== 0n ? active : tree && tree.blockTime >= tree.deadline && tree.salesOpened && !tree.settled ? tree.attemptCount + 1n : 0n;
  useEffect(() => {
    if (!tree || target === 0n) { setCtx({ ctx: null, error: tree ? "No attempt to judge before the cutoff." : null }); return; }
    let live = true;
    (client.readContract({ address: rt.address, abi: rt.abi, functionName: "snapshotHash", args: [], blockNumber: tree.blockNumber } as never) as Promise<Hex>)
      .then((snapshot) => { if (live) setCtx({ ctx: attemptContext(rt.chain.id, rt.address, target, snapshot, tree.rulesHash), error: null }); })
      .catch((e) => { if (live) setCtx({ ctx: null, error: `Attempt context unavailable: ${(e as Error).message.split("\n")[0]}` }); });
    return () => { live = false; };
  }, [client, rt, target, tree?.blockNumber]); // eslint-disable-line react-hooks/exhaustive-deps
  const [archive, setArchive] = useState<{ check: PanelCheck | null; error: string | null } | null>(null);

  async function showRehearsal() {
    setArchive({ check: null, error: null });
    try {
      const [result, subs] = await Promise.all([fetch(`${REHEARSAL_DIR}/result.json`).then((r) => r.json()), fetch(`${REHEARSAL_DIR}/submissions.json`).then((r) => r.json())]);
      setArchive({ check: await loadEvidence(REHEARSAL_DIR, result, subs, REHEARSAL_IDS, null), error: null });
    } catch (e) { setArchive({ check: null, error: `Bundled rehearsal evidence unavailable: ${(e as Error).message}` }); }
  }

  const byKind = (k: string) => imports.filter((i) => i.kind === k && !i.errors.length).map((i) => i.value).at(-1) as Record<string, unknown> | undefined;
  const lastRecord = (step: string) => imports.filter((i) => i.kind === "service-judging-request" && !i.errors.length && (i.value as { step?: string }).step === step).map((i) => i.value).at(-1);
  const termsArgs = useMemo(() => {
    try {
      const v = byKind("owner-setup-proposals") as { transactions?: { functionName: string; data: Hex; to: string }[] } | undefined;
      const single = byKind("owner-proposal") as { functionName: string; data: Hex; to: string } | undefined;
      const t = v?.transactions?.find((x) => x.functionName === "setJudgingTerms") ?? (single?.functionName === "setJudgingTerms" ? single : undefined);
      if (!t || typeof t.to !== "string" || typeof t.data !== "string" || t.to.toLowerCase() !== rt.address.toLowerCase()) return null;
      const d = decodeFunctionData({ abi: rt.abi, data: t.data });
      return d.functionName === "setJudgingTerms" ? d.args ?? null : null;
    } catch { return null; }
  }, [imports]); // eslint-disable-line react-hooks/exhaustive-deps
  // A snapshot counts only when verified against the chain (own export, or an import that passed verifySnapshotFile).
  const snapFile = (imports.filter((i) => i.kind === "snapshot-export" && !i.errors.length).map((i) => i.value).at(-1) as SnapshotExport | undefined) ?? snap.file;
  const snapMatches = !!snapFile && !!ctx.ctx && snapFile.onchain.snapshotHash.toLowerCase() === ctx.ctx.snapshot;
  const expectedProjection = snapMatches ? projectionHash(snapFile!, ctx.ctx!) : null;
  const goalBodyRaw = built?.body ?? imports.filter((i) => i.kind === "goal-body").map((i) => i.value).at(-1);
  const goalReview = goalBodyRaw === undefined ? null : reviewGoalBody(goalBodyRaw, expectedProjection);
  const serviceAdmission = reviewAdmission(lastRecord("goal") ?? null, goalReview, target, { address: rt.address, abi: rt.abi, chainId: rt.chain.id });
  const pubAdmission = publicGoal && tree ? reviewPublicGoal(publicGoal.id, publicGoal.goal, publicGoal.job, tree.owner) : null;
  const admission = pubAdmission?.ok || !lastRecord("goal") ? (pubAdmission ?? { ...serviceAdmission, errors: ["Enter the launched Goal ID and fetch its IMD records."] }) : serviceAdmission;
  const goal = goalReview || lastRecord("goal") || publicGoal ? {
    reviewed: !!goalReview?.ok, reviewErrors: goalReview?.errors ?? ["No Goal body built or imported."], jobId: admission.jobId,
    bytes16: admission.ok && admission.jobId ? uuidToBytes16(admission.jobId) : null, admitted: admission.ok, admissionErrors: admission.errors,
  } : null;

  const currentAttempt = tree?.attempts.find(a => a.id === Number(active));
  const boundId = currentAttempt ? bytesToUuid(currentAttempt.goalId) : null;
  const contextKey = ctx.ctx && ctx.ctx.attempt === String(target) && snapMatches ? canonicalJson(ctx.ctx) : "";
  const matches = !!contextKey && panel.context === contextKey && !!panel.check?.complete && !!panel.goalId;
  const expectedWinners = matches && boundId === panel.goalId ? panel.check!.winners : null;
  const fresh = !!expectedWinners && settle?.supported && settle.attestation && tree && tree.blockTime <= settle.attestation.expiresAt;
  useEffect(() => { setSettle(null); setReview(null); setOracleNote(""); }, [scope, boundId, contextKey, panel, imports, oracleId, svcData, publicGoal]);
  const cutoffSnapshot = snapFile ? { ok: snapFile.entries.length > 0, text: `Verified finalized snapshot: ${snapFile.entries.length} paid wishes at block ${snapFile.cutoffBlocks.lastBefore.number}, finalized through ${snapFile.finalized.number} (rechecked when you review)` } : null;
  const steps = tree ? ownerSteps(rt, tree, {
    cutoffSnapshot,
    release: rt.manifest.release, caller: address, now: tree.blockTime, bindWindow: 3600n, termsArgs, goal, feeApproved: admission.ok && admission.feeApproved,
    panel: panel.goalId ? { complete: matches && admission.ok && goalReview?.ok === true && admission.jobId === panel.goalId, goalId: panel.goalId, text: panel.check ? `${panel.check.valid} of 50 valid reports, ${panel.check.distinctAgents} distinct agents${panel.check.complete ? "" : `: ${panel.check.blocking[0]?.taskKey} ${panel.check.blocking[0]?.status}`}` : panel.error ?? "Not checked" } : null,
    settlementSupported: !!fresh, settlementArgs: fresh && settle?.attestation ? [settle.attestation, settle.signature] : null, claimable: p.claimable,
  }) : [];

  async function onFiles(list: FileList | null) {
    if (!list) return;
    const out: Imported[] = [];
    // Every file is untrusted: any failure is listed as refused and never reaches the review or the tree.
    for (const f of Array.from(list).slice(0, 20)) {
      let raw = "";
      try {
        raw = f.size > MAX_SNAPSHOT_FILE_BYTES ? "" : await f.text();
        const d = await classifyImport(raw, f.size, { client, rt });
        out.push({ name: f.name, kind: d.kind, value: d.value, raw, errors: d.kind ? d.errors : d.errors.length ? d.errors : ["unrecognised file"], sha256: raw ? await sha256Text(raw) : "" });
      } catch (e) {
        out.push({ name: f.name, kind: null, value: null, raw, errors: [`refused: ${(e as Error).message.split("\n")[0]}`], sha256: raw ? await sha256Text(raw).catch(() => "") : "" });
      }
    }
    setImports((x) => [...x, ...out]);
  }

  async function verifyImportedPanel() {
    const result = byKind("imd-job-result") as { files: ResultFile[] } | undefined, subs = byKind("imd-job-submissions") as { submissions: Submission[] } | undefined;
    const s = snapFile;
    const err = (error: string) => setPanel({ label: "Imported Goal", check: null, error });
    if (!result || !subs) return err("Import the Goal's IMD result and submissions files first.");
    if (!s) return err("A finalized snapshot verified against the chain (exported or imported) is required: reports must cover every snapshot ID.");
    if (!ctx.ctx) return err(`The frozen attempt context is required to check reports: ${ctx.error ?? "unavailable"}`);
    if (!snapMatches) return err("The snapshot's snapshotHash is not the active attempt's.");
    const attempt = tree?.attempts.find((a) => a.id === Number(active));
    const bound = attempt ? bytesToUuid(attempt.goalId) : null;
    const want = bound ?? admission.jobId;
    if (!want) return err("Enter the launched Goal ID and fetch its IMD records first, so the reports can be matched to it.");
    const rj = String((result as { jobId?: unknown }).jobId), sj = String((subs as { jobId?: unknown }).jobId);
    if (rj !== want || sj !== want) return err(`Result job ${rj} and submissions job ${sj} must both be the Goal ${want}${bound ? " bound on-chain" : ""}.`);
    if (bound && admission.jobId && admission.jobId !== bound) return err(`The launched Goal ${admission.jobId} is not the bound Goal ${bound}.`);
    setPanel({ label: `Goal ${want}`, check: await loadEvidence(null, result, subs, s.entries.map((e) => e.id), ctx.ctx), error: null, context: contextKey, goalId: want });
  }

  async function fetchGoal() {
    const id = goalIdInput.trim().toLowerCase();
    const r = await fetchGoalEvidence(id);
    if ("error" in r) { setPublicGoal({ id, goal: null, job: null, errors: [r.error] }); return; }
    const errors = [r.goal, r.job, r.result, r.submissions].filter((f) => !f.ok).map((f) => `${f.url.replace(/^https:\/\/api\.imd\.fun/, "")}: ${f.errors[0]}`);
    setPublicGoal({ id, goal: r.goal.value, job: r.job.value, errors });
    // Keep the raw records as imports so the panel check and the owner can audit and download them.
    const add: Imported[] = [];
    for (const [name, f, kind] of [[`imd-${id}-result.json`, r.result, "imd-job-result"], [`imd-${id}-submissions.json`, r.submissions, "imd-job-submissions"]] as const)
      if (f.ok) add.push({ name, kind, value: f.value, raw: f.raw, errors: [], sha256: await sha256Text(f.raw) });
    setImports((x) => [...x, ...add]);
  }

  function buildBody() {
    if (!snapFile || !ctx.ctx || !expectedProjection) { setBuilt({ body: null, text: "Needs a verified finalized snapshot and the attempt context." }); return; }
    if (!projectionUrlOk(projUrl.trim())) { setBuilt({ body: null, text: "Enter the public HTTPS URL where you host the projection file." }); return; }
    const body = { requestKey: crypto.randomUUID(), action: "goal.start", input: buildGoal(projUrl.trim(), expectedProjection) };
    setBuilt({ body, text: JSON.stringify(body, null, 2) });
  }
  function downloadProjection() {
    if (!snapFile || !ctx.ctx) return;
    download(`imd-tree-projection-${expectedProjection?.slice(2, 14)}.json`, JSON.stringify({ schema: "imd-tree-projection-v1", ...ctx.ctx, wishes: snapFile.entries.map((e) => ({ id: e.id, text: e.text })) }));
  }

  async function doSnapshot() {
    setSnap({ text: "Reading the finalized block…", tone: "" }); setProgress(null);
    const r = await buildSnapshot(client, rt, (d, t) => setProgress([d, t]));
    if (!r.ok) { setSnap({ text: r.message, tone: r.stop === "pre-cutoff" || r.stop === "no-entries" ? "warn" : "err" }); return; }
    download(`imd-tree-snapshot-${r.snapshot.cutoffBlocks.lastBefore.number}.json`, r.bytes);
    setSnap({ text: `Exported ${r.snapshot.entries.length} paid wishes at the last pre-cutoff block ${r.snapshot.cutoffBlocks.lastBefore.number} (${r.snapshot.cutoffBlocks.lastBefore.hash}), finalized through ${r.snapshot.finalized.number}. Recomputed wishesHash and snapshotHash match the contract. Canonical digest ${r.snapshot.digest}.`, tone: "ok", file: r.snapshot });
  }

  async function getOracleResult(prepare = false) {
    setSettle(null); setReview(null); setChecking(true); setOracleNote("");
    try {
      if (tree?.settled) throw new Error("Settlement already confirmed. Winners can claim from Account.");
      if (!snapFile || !expectedWinners || !boundId) throw new Error("Wait for the confirmed block to show the bound Goal in step 6, then verify all 50 reports against the finalized snapshot.");
      const problem = await recheckCutoff(client, snapFile);
      if (problem) throw new Error(problem);
      if (prepare) {
        const body = await buildOracle(client, rt, snapFile, boundId);
        download("oracle-request.json", JSON.stringify(body, null, 2));
        setOracleNote("Request downloaded. Reuse this file for the same quote. No payment has been made.");
        return;
      }
      if (!oracleId.trim() && phased) throw Error("Enter the public Oracle request ID to check jury separation.");
      if (!oracleId.trim()) return await verifyImportedSettlement();
      const id = oracleId.trim().toLowerCase();
      const raw = await loadOracle(id);
      if(phased) separate(raw,panel.check);
      const { transaction, binding } = readOracle(raw, id, rt, { fromBlock: BigInt(rt.manifest.deployBlock),
        toBlock: BigInt(snapFile.cutoffBlocks.lastBefore.number), blockHash: snapFile.cutoffBlocks.lastBefore.hash });
      const result = await verifySettlement(client, rt, transaction, { binding, expectedWinners, caller: address, expectedGoal: uuidToBytes16(boundId)! });
      setSettle(result);
    } catch (e) { setOracleNote((e as Error).message); }
    finally { setChecking(false); }
  }

  async function verifyImportedSettlement() {
    const s = (byKind("service-settlement") as { transaction: { to: string; data: Hex } } | undefined) ?? (svcData.settlement?.ok ? svcData.settlement.value as { transaction: { to: string; data: Hex } } : undefined);
    if (!s) { setSettle({ checks: [{ id: "input", label: "A signed result is available", ok: false, detail: "Import the operator's /v1/settlement file or fetch it from the operator service." }], supported: false, attestation: null, signature: null, winners: [], block: null }); return; }
    const o = lastRecord("oracle") as { status?: string; oracleRequestId?: string | null; jobId?: string | null } | undefined;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const binding: OracleBinding | null = o?.status === "admitted" && o.oracleRequestId && uuid.test(o.oracleRequestId) && o.jobId && uuid.test(o.jobId) && snapFile && snapMatches
      ? { requestId: uuidWord(o.oracleRequestId), panelJobId: uuidWord(o.jobId), fromBlock: BigInt(rt.manifest.deployBlock), toBlock: BigInt(snapFile.cutoffBlocks.lastBefore.number), blockHash: snapFile.cutoffBlocks.lastBefore.hash }
      : null;
    const r = await verifySettlement(client, rt, s.transaction, { expectedWinners, binding, caller: address, expectedGoal: boundId ? uuidToBytes16(boundId)! : undefined });
    // The service's listed Rank records must name exactly the winners the signed calldata carries.
    const listed = (s as { winners?: { id: number }[] }).winners;
    if (Array.isArray(listed) && r.attestation) {
      const same = listed.length === r.winners.length && listed.every((w, i) => w.id === r.winners[i]);
      r.checks.push({ id: "listed-winners", label: "The service's listed winners match the signed calldata", ok: same, detail: `listed [${listed.map((w) => w.id).join(", ")}], signed [${r.winners.join(", ")}]` });
      if (!same) r.supported = false;
    }
    setSettle(r);
  }

  async function doReview(s: Step) {
    setReviewNote("");
    if (!address) { setReviewNote("Connect the wallet that will send this."); return; }
    if (s.key === "start" || s.key === "bind" || s.key === "settle") {
      // startAttempt consumes the bind window: recheck the cutoff pair against the current finalized view first.
      if (!snapFile) { setReview(null); setReviewNote("Waiting for a verified finalized post-cutoff snapshot."); return; }
      const problem = await recheckCutoff(client, snapFile);
      if (problem) { setReview(null); setReviewNote(problem); return; }
    }
    setReview(null);
    setPreparing(true);
    try {
      if(phased && s.n<=2) await checkSources();
      setReview(await prepareReview(client, rt, address, scope, s));
    } catch (e) { setReview(null); setReviewNote((e as Error).message); }
    finally { setPreparing(false); }
  }

  async function connectService() {
    const v = validateServiceUrl(svcInput);
    if (!v.ok) { setSvcErr(v.error); return; }
    setSvcErr(""); setSvc(v.url); saveServiceUrl(v.url);
    const entries = await Promise.all((["status", "results", "settlement"] as const).map(async (k) => [k, await fetchService(v.url, k)] as const));
    setSvcData(Object.fromEntries(entries));
  }

  const contRequest = useMemo(() => { try { return head?.head && inv ? continuationRequest(head.head, inv, rt.address) : null; } catch { return null; } }, [head, inv, rt.address]);
  const [contInputHash, setContInputHash] = useState<string | null>(null);
  useEffect(() => { setContInputHash(null); if (contRequest) void sha256Text(canonicalJson(contRequest.input)).then(setContInputHash); }, [contRequest]);
  const quote = reviewQuote(byKind("continuation-quote") ?? null, contInputHash, Math.floor(Date.now() / 1000));
  const c = panel.check;

  return (
    <section aria-labelledby="ops-h" className="ops">
      <h2 className="sr-only" id="ops-h">Operator review</h2>
      <p className="note warn" data-testid="ops-gates">{closedReason(tree, rt.manifest.release) ?? "Sales are open."} Nothing here sends without your wallet's signature.</p>

      {phased && tree && !tree.salesOpened && <section className="card">
        <h3>V4 launch · Ethereum mainnet</h3>
        <ol className="launch-steps">
          <li>Set the judging terms. Wait until the site reads them back from a confirmed block.</li>
          <li>Open sales in a separate transaction, with a separate wallet confirmation.</li>
        </ol>
        <p>No file import is required. Each action costs gas and sends 0 ETH. Before each review the site rechecks the live IMD signer and all 50 rehearsal identities.</p>
        <p>50 distinct judges after the cutoff. The Oracle request targets 75 seats with at least 50 matching votes. The signer may change or become unavailable. No signed failure is assured.</p>
        <p className="mono wrap">Signer {SIGNER}<br/>Rules {RULES}</p>
        <p className="note warn">Opening is irreversible. No refunds. The owner fallback requires a bound Goal, a 7-day wait and 48 hours of public review. The site still requires all 50 reports. If judging fails, ETH may stay locked forever.</p>
      </section>}
      <div ref={reviewRef} className="review-anchor">
        {review && steps.some(s => s.n === review.step && s.state === "ready") && <div className="card" role="region" aria-label="Transaction review" data-testid="tx-review">
          <h3>Review {review.functionName}</h3>
          {phased && review.step<=2 && <>
            <p className="mono wrap">Ethereum · {getAddress(rt.address)} · 0 ETH</p>
            <label className="check"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} aria-describedby="confirm-hint"/> {review.step===1 ? "I reviewed the exact V4 signer and rules. This only records the terms." : "I understand this opens real ETH sales permanently until cutoff and freezes the signer and rules. No refund. Gift ETH can be locked."}</label>
            <p className="hint" id="confirm-hint">{accepted ? "Your wallet asks for its own confirmation next." : "Send stays off until you tick the box."}</p>
          </>}
          <dl className="facts">
            <dt>Simulated at block</dt><dd className="num">{review.block.toString()}</dd>
            <dt>Gas estimate</dt><dd className="num">{review.gas.toString()}</dd>
            <dt>Max fee</dt><dd className="num">{gwei(review.maxFeePerGas)} gwei per gas (tip {gwei(review.maxPriorityFeePerGas)} gwei)</dd>
            <dt>Cost cap</dt><dd className="num">{formatEth(review.costCap, 8)}</dd>
          </dl>
          <div className="row-between">
            <button className="btn btn-primary" disabled={p.busy || preparing || review.scope!==scope || (phased && review.step<=2 && !accepted)} onClick={() => { const r = review; setReview(null); void p.run({ label: steps.find((s) => s.n === r.step)?.title ?? r.functionName, functionName: r.functionName, args: r.args }); }}>Send from my wallet</button>
            <button className="btn" onClick={() => setReview(null)}>Discard</button>
          </div>
        </div>}
      </div>
      <details className="advanced" open>
        <summary>Owner actions, in order</summary>
        {!tree ? <p className="note">Unavailable until the contract is read{p.error ? `: ${p.error}` : "."}</p> : <ol className="steps" data-testid="owner-steps">
          {steps.map((s) => <li key={s.key} className={`step ${s.state}`}>
            <p><strong>{s.n}. {s.title}</strong> <span className={s.state === "done" ? "ok" : s.state === "ready" ? "ok" : "warn"}>{s.state === "done" ? "Done" : s.state === "ready" ? "Ready to review" : "Blocked"}</span></p>
            {s.signature ? <p className="mono small">{s.signature}</p> : <p className="hint">Off-chain step through the operator adapter.</p>}
            {s.args.length > 0 && <details><summary>Review parameters</summary><ul className="hint">{s.args.map((a) => <li key={a.name}><span className="mono">{a.name}</span> ({a.type}): <span className="mono wrap">{a.value}</span></li>)}</ul></details>}
            <ul className="pre">{s.pre.map((x, i) => <li key={i} className={x.ok ? "ok" : "warn"}>{x.ok ? "✓" : "✗"} {x.text}</li>)}</ul>
            <p className="hint">{s.note}</p>
            {s.kind === "contract" && s.state !== "done" && <button className="btn wide" disabled={preparing || s.state !== "ready" || p.busy || !p.ready} onClick={() => void doReview(s)} data-testid={`review-${s.key}`}>Re-read, simulate and review</button>}
            {s.n<=2 && s.state==="ready" && phased && <p className="hint">After simulation, review the confirmation above the steps.</p>}
          </li>)}
        </ol>}
        <p className="note" role="status">{preparing ? "Checking IMD records and simulating…" : ""}</p>
        {reviewNote && <p className="note warn" role="status" data-testid="review-note">{reviewNote}</p>}
      </details>

      <details className="advanced">
        <summary>Finalized paid-wish snapshot</summary>
        <p>After the cutoff, exports every paid wish at a finalized block: chain, contract, block hash, cutoff, IDs, owners, text, keccak content hashes and a canonical SHA-256 digest. Fails closed on missing pages, a reorg or N = 0.</p>
        <button className="btn btn-primary wide" onClick={() => void doSnapshot()} data-testid="snapshot-export">Export finalized snapshot</button>
        {progress && <progress max={progress[1]} value={progress[0]} aria-label="Snapshot pages read" />}
        <p className={`note ${snap.tone}`} role="status" data-testid="snapshot-status">{snap.text}</p>
      </details>

      <details className="advanced">
        <summary>Judging Goal: launch and validate before binding</summary>
        <ol className="hint">
          <li>Download the projection (IDs and wish text only) and host it at any public HTTPS URL. Judges check its keccak256, so the host does not need to be trusted.</li>
          <li>Build the Goal body, then start it with IMD <span className="mono">goal.start</span> from the owner wallet (<span className="mono">node operator/goal-start.mjs</span> prints the exact request; see docs/owner/OWNER.md).</li>
          <li>Enter the returned Goal ID and fetch its records. Only 50 valid reports from 50 distinct agents unlock steps 5 and 6.</li>
        </ol>
        <p className="hint">Reports name attempt #{target ? target.toString() : "?"}. {ctx.error ?? ""}</p>
        <div className="row-between"><button className="btn" disabled={!expectedProjection} onClick={downloadProjection} data-testid="projection-download">Download projection</button></div>
        <label>Projection URL<input value={projUrl} onChange={(e) => setProjUrl(e.target.value)} placeholder="https://" spellCheck={false} autoCapitalize="off" /></label>
        <button className="btn wide" onClick={buildBody} data-testid="goal-build">Build Goal body</button>
        {built && (built.body ? <><pre className="code" data-testid="goal-body">{built.text}</pre><button className="btn" onClick={() => download("goal-start-request.json", built.text)}>Download Goal body</button></> : <p className="note warn" role="status">{built.text}</p>)}
        <label>Launched Goal ID<input value={goalIdInput} onChange={(e) => setGoalIdInput(e.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" spellCheck={false} autoCapitalize="off" data-testid="goal-id" /></label>
        <div className="row-between"><button className="btn" onClick={() => void fetchGoal()} data-testid="goal-fetch">Fetch IMD records</button><button className="btn btn-primary" onClick={() => void verifyImportedPanel()} data-testid="goal-check">Check 50 reports</button></div>
        {publicGoal && <p className={`note ${pubAdmission?.ok && !publicGoal.errors.length ? "ok" : "warn"}`} role="status" data-testid="goal-public">{pubAdmission?.ok ? `Goal ${publicGoal.id}: fixed 50-item judging Goal paid by the owner.` : `Not usable: ${pubAdmission?.errors[0] ?? "unavailable"}`}{publicGoal.errors.length ? ` Unavailable: ${publicGoal.errors[0]}` : ""}</p>}
        {panel.goalId && panel.check && !panel.check.complete && !boundId && <p className="note err" role="alert" data-testid="recovery">Do not start or bind this Goal. Recovery: keep the raw files, build a new Goal body (new requestKey) and launch a new Goal for the same attempt. Nothing on-chain has changed.</p>}
      </details>

      <details className="advanced">
        <summary>Judging evidence</summary>
        <JuryRehearsal />
        <details onToggle={e => { if (e.currentTarget.open && !archive) void showRehearsal(); }}>
          <summary>Earlier test · 49/50 · Archive</summary>
          <p>Previous test {REHEARSAL_JOB.slice(0,8)} used a different format.</p>
          {archive?.error ? <p className="note warn">{archive.error}</p> : archive?.check ?
            <div data-testid="archive-check">{archive.check.valid} of 50 valid reports.
              {archive.check.blocking.map(r => <p key={r.item}>Blocked · {r.taskKey} · {r.problem}</p>)}
            </div> : <p role="status">Loading archived reports…</p>}
        </details>
        <p className="hint">Agent IDs come from IMD submission records. A report counts only when the whole file is the report object with integer scores (sincerity 0–40, originality 0–30, impact 0–30) for every snapshot ID. Wins need 50 valid reports from 50 distinct agents.</p>
        <div className="row-between"><button className="btn" onClick={() => void verifyImportedPanel()}>Check imported Goal</button></div>
        {panel.error && <p className="note err" role="alert">{panel.error}</p>}
        {c && <div data-testid="panel-check">
          <p className={`note ${c.complete ? "ok" : "err"}`} role="status">{panel.label}: {c.valid} of 50 valid reports, {c.distinctAgents} distinct agents, {c.distinctSeats} distinct seats. {c.complete ? `Winners [${c.winners!.join(", ")}].` : `Blocked: ${c.blocking.length} items need a corrected, accepted resubmission.`}</p>
          <ul className="list blocking">{c.blocking.map((r) => <li key={r.item} data-testid="blocking-row"><strong>{r.taskKey}</strong> <span className="err">{r.status}</span>: {r.problem} <span className="hint">Retry status: {r.attempts}. Agent {r.agentId ?? "unknown"}.</span> {r.url && <a href={r.url} target="_blank" rel="noreferrer">raw file</a>}</li>)}</ul>
          <details><summary>All 50 seats</summary><ul className="list small">{c.rows.map((r) => <li key={r.item}>{r.taskKey}: agent {r.agentId ?? "none"}, seat {r.tokenId ?? "none"}, {r.status}{r.fileHash && <> · <a href={r.url ?? "#"} target="_blank" rel="noreferrer" className="mono">{r.fileHash.slice(0, 12)}</a></>}</li>)}</ul></details>
        </div>}
      </details>

      <details className="advanced">
        <summary>Import operator files</summary>
        <p className="hint">Accepted kinds, each validated against <a href="./schemas/operator-adapter-v1.json">operator-adapter-v1.json</a>: {Object.keys(KINDS).join(", ")}, snapshot export.</p>
        <label className="file">Choose JSON files<input type="file" accept="application/json,.json" multiple onChange={(e) => void onFiles(e.target.files)} data-testid="import-files" /></label>
        <ul className="list" data-testid="imports">{imports.map((i, n) => <li key={n}><strong>{i.name}</strong> {i.kind && !i.errors.length ? <span className="ok">{i.kind}</span> : <span className="err">refused</span>} <span className="mono small">sha256 {i.sha256.slice(0, 16)}</span>
          {i.errors.length > 0 && <ul className="hint">{i.errors.slice(0, 4).map((e) => <li key={e}>{e}</li>)}</ul>}
          <button className="link" onClick={() => download(i.name, i.raw)}>Keep raw copy</button></li>)}</ul>
        {goalReview && <div className="card" data-testid="goal-review" role="region" aria-label="Goal review">
          <h3>Goal body {goalReview.ok ? "reviewed" : "blocked"}</h3>
          {goalReview.ok ? <p className="note ok">Exactly the fixed template {TEMPLATE_HASH.slice(0, 18)}… with the verified snapshot's projection.</p>
            : <ul className="pre">{goalReview.errors.slice(0, 6).map((e) => <li key={e} className="warn">✗ {e}</li>)}</ul>}
          {goalReview.input && <dl className="facts">
            <dt>requestKey</dt><dd className="mono wrap">{goalReview.requestKey}</dd>
            <dt>Objective</dt><dd>{goalReview.input.objective}</dd>
            <dt>Tasks</dt><dd>{goalReview.input.items.length} items, {goalReview.input.items[0]?.key} … {goalReview.input.items.at(-1)?.key}{goalReview.input.items.every((x, i) => x.key === TASK_KEYS[i]) ? "" : " (not the fixed keys)"}</dd>
            <dt>Projection</dt><dd className="mono wrap">{goalReview.projectionUrl ?? "none"}</dd>
            <dt>Projection hash</dt><dd className="mono wrap">{goalReview.projectionHash ?? "none"}{expectedProjection ? "" : " (no verified snapshot to compare)"}</dd>
            <dt>Output</dt><dd>{goalReview.input.output.format}, up to {goalReview.input.output.maxBytes} bytes, {goalReview.input.workers} workers</dd>
            <dt>Attempt</dt><dd>{active ? `#${active}` : "none active"}</dd>
          </dl>}
          {goalReview.input && <details><summary>Frozen rubric (brief)</summary><p className="small wrap">{goalReview.input.brief}</p></details>}
          <p className={`note ${admission.ok ? "ok" : "warn"}`} data-testid="goal-admission">{admission.ok ? <>Returned Goal ID <span className="mono">{admission.jobId}</span> admitted for this request, fee paid by {admission.payer}.</> : `Not bindable: ${admission.errors[0]}`}</p>
        </div>}
      </details>

      <details className="advanced">
        <summary>Signed result and settlement</summary>
        <p className="hint">Settlement is offered only when every binding below passes against the deployed verifier. A mock signer or transport never clears this.</p>
        <button className="btn wide" disabled={checking || !expectedWinners} onClick={() => void getOracleResult(true)}>Download oracle request</button>
        <p className="hint">After IMD signs the result, enter its oracle request ID. Leave this empty only if you imported both operator files.</p>
        <label>Oracle request ID<input value={oracleId} disabled={checking} onChange={e => setOracleId(e.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" spellCheck={false} autoCapitalize="off" autoComplete="off" /></label>
        {oracleNote && <p className="note" role="status">{oracleNote}</p>}
        <button className="btn wide" disabled={checking} onClick={() => void getOracleResult()} data-testid="verify-settlement">Verify signed result</button>
        {settle && <ul className="pre" data-testid="settlement-checks">{settle.checks.map((x) => <li key={x.id} className={x.ok ? "ok" : "warn"}>{x.ok ? "✓" : "✗"} {x.label} <span className="hint mono wrap">{x.detail}</span></li>)}</ul>}
        {settle && <p className={`note ${settle.supported ? "ok" : "err"}`} role="status">{fresh ? "Verified. Review step 7 above." : "Settlement unavailable: blocking checks above."}</p>}
      </details>

      <details className="advanced">
        <summary>Operator service</summary>
        <label>Service URL, set by the operator<input value={svcInput} onChange={(e) => setSvcInput(e.target.value)} placeholder="https://" spellCheck={false} autoCapitalize="off" aria-invalid={!!svcErr} /></label>
        <div className="row-between"><button className="btn" onClick={() => void connectService()}>Read service</button>{svc && <button className="link" onClick={() => { setSvc(null); saveServiceUrl(null); setSvcData({}); }}>Forget</button>}</div>
        {svcErr && <p className="note err" role="alert">{svcErr}</p>}
        {!svc && <p className="hint">No service is set. Public evidence above does not need one.</p>}
        {Object.entries(svcData).map(([k, f]) => <p key={k} className={`note ${f.ok ? "ok" : "warn"}`}>{k}: {f.ok ? `valid at ${f.at}` : f.errors[0]}</p>)}
      </details>

      <details className="advanced">
        <summary>Same-name publication</summary>
        <p className="hint">Builds the original payer's job.continue request (skill build-website, ipfs true) with this release's tested revision and inventory. Publication stays pending until the site record serves these asset hashes.</p>
        {inv === null && <p className="note warn">This export has no release inventory, so the request cannot be built.</p>}
        {inv && <p className="note">Revision <span className="mono">{short(inv.sourceRevision)}</span>, {inv.files.length} files, inventory <span className="mono">{inv.inventorySha256.slice(0, 16)}</span>.</p>}
        <button className="btn" onClick={() => void readProjectHead().then(setHead)}>Read project.head</button>
        {head?.error && <p className="note err">project.head unavailable: {head.error}</p>}
        {contRequest && <>
          <pre className="code" data-testid="continuation">{JSON.stringify(contRequest, null, 2)}</pre>
          <div className="row-between"><button className="btn btn-primary" onClick={() => download("job-continue-request.json", JSON.stringify(contRequest, null, 2))}>Export request</button>
            <button className="btn" onClick={() => void runFreeCheck(contRequest).then(setCheck)}>Run IMD free check</button></div>
        </>}
        {check && <p className={`note ${check.ok && !(check.value as { blockers?: unknown[] })?.blockers?.length ? "ok" : "warn"}`} role="status">Free check: {check.ok ? `${(check.value as { blockers: unknown[] }).blockers.length} blockers` : check.errors[0]}. Import an operator-run check or quote if the browser is refused.</p>}
        {byKind("continuation-check") && <p className="note">Imported free check: {((byKind("continuation-check") as { blockers: unknown[] }).blockers).length} blockers.</p>}
        <div className="card" role="region" aria-label="Continuation fee review" data-testid="quote-review">
          <h3>Fee approval {quote.ok ? "ready for the original payer" : "blocked"}</h3>
          {quote.fee && <dl className="facts">
            <dt>Order</dt><dd className="mono wrap">{quote.fee.orderId}</dd>
            <dt>Amount</dt><dd className="num">{quote.fee.display}</dd>
            <dt>Network</dt><dd className="mono">{quote.fee.network}</dd>
            <dt>Token</dt><dd className="mono wrap">{quote.fee.asset}</dd>
            <dt>Recipient</dt><dd className="mono wrap">{quote.fee.payTo}</dd>
            <dt>Expires</dt><dd>{quote.fee.expiresIso}</dd>
            <dt>Quote hash</dt><dd className="mono wrap">{quote.fee.quoteHash}</dd>
          </dl>}
          {quote.ok ? <p className="note ok">Quote matches the exported request. Hand this quote and the exported request to the original payer: approval and payment happen only in their wallet. This site does not pay.</p>
            : <ul className="pre">{quote.errors.slice(0, 5).map((e) => <li key={e} className="warn">✗ {e}</li>)}</ul>}
        </div>
      </details>
    </section>
  );
}

/** Gas prices read in gwei; ETH at 9 decimals rounds sub-gwei fees to 0. */
function gwei(wei: bigint) { const [i, f = ""] = formatGwei(wei).split("."); const t = f.slice(0, 3).replace(/0+$/, ""); return t ? `${i}.${t}` : i; }
