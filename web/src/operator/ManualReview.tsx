import { useState } from "react";
import { keccak256, toBytes, type PublicClient } from "viem";
import type { TreeState, TxRequest } from "../chain";
import type { Runtime } from "../config";
import { formatUtc, formatEth, ZERO32 } from "../lib";
import { attemptContext, reviewPublicGoal, type AttemptContext } from "./goal";
import { canonicalJson } from "./validate";
import { buildSnapshot, recheckCutoff } from "./snapshot";
import { download, fetchGoalEvidence } from "./adapter";
import { loadEvidence } from "./loadEvidence";
import type { Submission, ResultFile, PanelCheck } from "./reports";

export function ManualNotice() {
  return <p className="note warn">V4 fallback: 7 days after a judging Goal is bound, the owner alone can publish up to 10 paid wish IDs and confirm after 48 hours of public review. Changes restart the clock. There is no public veto. The site checks 50 reports, but the contract cannot verify their contents or an Oracle outage. The owner could directly choose any eligible wishes, including their own. Funds can still remain locked. No refunds.</p>;
}

export function receipt(panel: PanelCheck, context: AttemptContext, goal: string, count: number) {
  const ids = panel.winners;
  if (!panel.complete || panel.valid !== 50 || panel.distinctAgents !== 50 || panel.distinctSeats !== 50 ||
      panel.rows.length !== 50 || panel.rows.some(r => !r.fileHash || !r.submissionHash || !r.agentId || !r.tokenId) ||
      !panel.ranking || panel.ranking.length !== count || !ids || !ids.length || ids.length !== Math.min(count, 10) ||
      new Set(ids).size !== ids.length || ids.some((id,i)=>!Number.isInteger(id) || id<1 || id>count || panel.ranking?.[i].id!==id))
    throw Error("Need 50 complete, distinct, traceable reports and a reproducible ranking.");
  const reports = [...panel.rows].sort((a,b)=>a.item-b.item).map(r=>[r.taskKey,r.agentId,r.tokenId,r.submissionHash,r.fileHash]);
  const doc = canonicalJson({schema:"imd-manual-v4",context,goal,reports,ranking:panel.ranking,winners:ids});
  return { ids, doc, report: keccak256(toBytes(doc)) };
}

async function verify(client: PublicClient, rt: Runtime, tree: TreeState, attempt: number, goal: string) {
  const result = await buildSnapshot(client,rt);
  if (!result.ok) throw Error(result.message);
  const snap = result.snapshot;
  if (snap.onchain.rulesHash.toLowerCase() !== tree.rulesHash.toLowerCase() || snap.entries.length !== Number(tree.wishCount))
    throw Error("The confirmed tree and the cutoff snapshot differ. Refresh.");
  const context = attemptContext(rt.chain.id,rt.address,attempt,snap.onchain.snapshotHash,tree.rulesHash);
  const ev = await fetchGoalEvidence(goal);
  if ("error" in ev) throw Error(ev.error);
  if (![ev.goal,ev.job,ev.result,ev.submissions].every(x=>x.ok) ||
      !reviewPublicGoal(goal,ev.goal.value,ev.job.value,tree.owner).ok || (ev.job.value as {state:string}).state!=="completed")
    throw Error("Cannot verify a completed, owner-funded judging Goal and its public records.");
  const files=ev.result.value as {jobId:string;files:ResultFile[]};
  const subs=ev.submissions.value as {jobId:string;submissions:Submission[]};
  if(files?.jobId!==goal || subs?.jobId!==goal) throw Error("The evidence belongs to another Goal.");
  const panel = await loadEvidence(null,files,subs,snap.entries.map(e=>e.id),context);
  const err = await recheckCutoff(client,snap);
  if (err) throw Error(err);
  return receipt(panel,context,goal,snap.entries.length);
}

export function shares(ids: number[], pool: bigint) {
  const n = BigInt(ids.length);
  return ids.map(id=>({id, wei:pool/n+(BigInt(ids.filter(i=>i<id).length)<pool%n?1n:0n)}));
}

interface Props {
  client: PublicClient; rt: Runtime; tree: TreeState; owner: boolean; disabled: boolean;
  run: (req: TxRequest) => Promise<void>;
}
export function ManualReview({client,rt,tree,owner,disabled,run}: Props) {
  const [proof,setProof]=useState<ReturnType<typeof receipt>>();
  const [working,setWorking]=useState(false);
  const [error,setError]=useState("");
  const [checked,setChecked]=useState(false);
  const m=tree.manual;
  if (!m || (tree.settled && !m.finalized)) return null;
  const a=m.finalized ? tree.attempts.at(-1) : tree.attempts.find(a=>a.id===Number(tree.activeAttempt));
  if (!a || /^0x0+$/.test(a.goalId)) return <ManualNotice/>;
  const goal=a.goalId.slice(2).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,"$1-$2-$3-$4-$5");
  const published=m.hash!==ZERO32;
  const match=proof && m.report===proof.report && m.ids.join(",")===proof.ids.join(",");
  const canEdit=owner && !tree.settled && m.opens>0n && tree.blockTime>=m.opens;
  const pending=disabled || working;
  const list=(ids:number[]) => <ol>{shares(ids,m.finalized?tree.totalGiftContributed:tree.giftPool).map(({id,wei})=>
    <li key={id}>Wish #{id} · {formatEth(wei,18)}<br/><code>{tree.wishes.find(w=>w.id===id)?.author ?? "Wallet unavailable"}</code></li>)}</ol>;
  async function check(submit=false) {
    setWorking(true); setError(""); setChecked(false);
    try {
      const current=await verify(client,rt,tree,a!.id,goal);
      setProof(current);
      if(!submit) return;
      if(!canEdit || !checked || pending || !proof || current.report!==proof.report) throw Error("Review the latest report before signing.");
      if(match) {
        if(tree.blockTime<m!.until) throw Error("Review is still open.");
        await run({functionName:"finalizeManual",args:[m!.hash],label:"Confirm published wish IDs"});
      } else {
        await run({functionName:"proposeManual",args:[tree.activeAttempt,a!.goalId,current.report,current.ids.map(BigInt)],label:"Publish IDs for 48-hour review"});
      }
    } catch(e) {setProof(undefined); setError(e instanceof Error?e.message:"Cannot verify this Goal.");}
    finally {setWorking(false);}
  }
  return <section className="card manual" aria-label="Manual settlement" data-testid="manual-review">
    <h3>{m.finalized?"Confirmed by owner":published?"Public review":"Oracle fallback"}</h3>
    <ManualNotice/>
    <a target="_blank" rel="noreferrer" href={"https://explorer.imd.fun/jobs/"+goal}>Swarm Goal {goal}</a>
    {!tree.settled && <p>Earliest proposal {formatUtc(m.opens)}</p>}
    {published && <>
      <p>Review ends {formatUtc(m.until)}</p>
      <p>Proposal <code>{m.hash}</code><br/>Receipt <code>{m.report}</code></p>
      {list(m.ids)}
    </>}
    <button className="btn wide" disabled={working} onClick={()=>void check()}>{working?"Checking…":"Check all 50 reports"}</button>
    {error && <p className="note err" role="alert">{error}</p>}
    {proof && <>
      <p role="status">{!published?"Computed ranking":match?"Published list and receipt match":"Warning! Published list or receipt differs from the reports."}</p>
      {!match && list(proof.ids)}
      <p>Computed receipt <code>{proof.report}</code></p>
      <button className="btn" onClick={()=>download(goal+"-receipt.json",proof.doc)}>Save ranking and report hashes</button>
    </>}
    {canEdit && proof && <>
      <label className="check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> I reviewed the ranking and retried the Oracle without a valid result.</label>
      <button className="btn wide" disabled={!checked || pending || (!!match && tree.blockTime<m.until)} onClick={()=>void check(true)}>
        {match?"Confirm irrevocable credits":published?"Replace list and restart 48h":"Publish for 48h review"}
      </button>
    </>}
    {canEdit && published && <button className="btn wide" disabled={pending} onClick={()=>void run({functionName:"cancelManual",args:[m.hash],label:"Cancel proposal"})}>Cancel proposal</button>}
  </section>;
}
