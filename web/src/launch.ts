import {encodeFunctionData,keccak256,slice,zeroAddress,zeroHash,type Abi} from "viem";
import type {TreeState} from "./chain";
import type {ReleaseRecord} from "./release";
import build from "./v4-build.json";
import receipt from "./operator/rehearsal-receipt.json";
import config from "./v4-terms.json";
import gates from "./required-gates.json";
import type {PanelCheck,Submission} from "./operator/reports";

export const RULES="0x13e5ec982f19f82cfd61a88e164d3e8a020058a9efa32f7c5bd08700426002b0";
export const SIGNER="0x5598aa9146215bc13eb26f2c692ad1461fd32982";
export const V4="0xb17540eb2fb03ef710107b5815162463ff017c1f";
export const mode="v4-phased-20261217";
export const staged=(r?:ReleaseRecord)=>r?.launchPolicy===mode;
export const before=["contract","goal-body","goal-admission"];
type State=Partial<TreeState> | null | undefined;
export function verifiedRecord(r?:ReleaseRecord){
  if(!r || !staged(r) || r.operatorMode!=="direct-imd" || r.serviceUrl!==null ||
     r.gates.length!==gates.length || !gates.every(id=>r.gates.filter(g=>g.id===id).length===1))return false;
  return r.gates.every(g=>before.includes(g.id) ? g.status==="verified" && !!g.evidence?.trim()
    : ["missing","unverified"].includes(g.status) && !!g.missing?.trim());
}
export function readyFor(r:ReleaseRecord|undefined,t:State,action:string){
  if(!verifiedRecord(r)||!t?.manual||t.owner!==build.owner||t.feeBeneficiary!==build.owner||
    t.deadline!==1798761600n || typeof t.blockTime!=="bigint"||t.blockTime>=t.deadline||t.settled!==false) return false;
  if(action==="setJudgingTerms")return t.salesOpened===false && t.salesOpen===false &&
    t.oracleSigner===zeroAddress && t.rulesHash===zeroHash;
  if(t.oracleSigner?.toLowerCase()!==SIGNER||t.rulesHash!==RULES||t.minPanelSize!==50||t.minQuorum!==50||t.minAgreed!==50)return false;
  if(action==="openSales")return t.salesOpened===false && t.salesOpen===false;
  return action==="buy" && t.salesOpened===true && t.salesOpen===true;
}
export function fixedArgs(abi:Abi){
  const c=config.terms;
  const args=[c.signer,c.panel,c.quorum,c.agreed,c.question,c.entries] as const;
  const data=encodeFunctionData({abi,functionName:"setJudgingTerms",args});
  if(keccak256(slice(data,4))!==RULES || config.rulesHash!==RULES || c.signer.toLowerCase()!==SIGNER ||
    config.owner!==build.owner||config.to.toLowerCase()!==V4)throw Error("V4 terms do not match the reviewed proposal.");
  return args;
}
export async function checkSources(){
  async function get(path:string){
    const res=await fetch("https://api.imd.fun/"+path,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(15000)});
    if(!res.ok) throw Error("IMD unavailable. Retry the check before signing.");
    return res.json();
  }
  const [a,j,s]=await Promise.all([get("oracle/requests"),get("jobs/"+receipt.goal),get("jobs/"+receipt.goal+"/submissions")]);
  if(a.attester?.toLowerCase()!==SIGNER) throw Error("IMD signer changed or unavailable. Stop and review.");
  if(j.state!=="completed" || j.id!==receipt.goal || s.jobId!==j.id || receipt.links.length!==50 ||
    new Set(receipt.links.map(l=>l.agent)).size!==50||new Set(receipt.links.map(l=>l.seat)).size!==50||
    !receipt.links.every(l=>s.submissions.some((v:Submission)=>v.accepted===true && v.hash===l.submission &&
    v.seat?.agentId===l.agent && v.seat?.tokenId===l.seat)))throw Error("Cannot verify all 50 rehearsal identities. Retry before signing.");
}
// Oracle panel seat IDs are public. Fail closed if identity evidence is incomplete.
export function separate(raw:unknown,p:PanelCheck|null){
  const a=raw as {members?:{tokenId?:string}[],panelSize?:number,attestation?:{agreed?:number}};
  const ids=a?.members?.map(m=>m.tokenId)??[];
  if(!p?.complete || p.distinctSeats!==50 || p.distinctAgents!==50 || p.rows.length!==50 ||
     !a?.attestation?.agreed || a.attestation.agreed<50 || ids.length<a.attestation.agreed || !a?.panelSize || ids.length>a.panelSize || ids.some(id=>!id||!/^[1-9][0-9]*$/.test(id)) ||
     new Set(ids).size!==ids.length || p.rows.some(r=>!r.tokenId||ids.includes(r.tokenId)))
    throw Error("Oracle seats overlap the jury or cannot be verified. No settlement from this panel.");
}
