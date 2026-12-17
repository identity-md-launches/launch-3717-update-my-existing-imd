import {readFileSync} from "node:fs";
import {expect, it, vi} from "vitest";
import {zeroAddress,zeroHash} from "viem";
import {fixedArgs, RULES, SIGNER, checkSources, separate, verifiedRecord} from "../src/launch";
import {canDispatch, purchasesAllowed, type ReleaseRecord} from "../src/release";
import {ownerSteps} from "../src/operator/actions";
import type {PanelCheck} from "../src/operator/reports";
import type {Runtime} from "../src/config";
import type {TreeState} from "../src/chain";
import receipt from "../src/operator/rehearsal-receipt.json";
const read=(path:string)=>JSON.parse(readFileSync(path,"utf8"));
const abi=read("public/abi/ImdChristmasTreeV4.json"),rt={abi} as Runtime;
const r:ReleaseRecord=read("deployment/readiness.json"), owner=read("deployment/mainnet.json").expectedOwner;
const first={manual:{},owner,feeBeneficiary:owner,deadline:1798761600n,blockTime:1797500000n,settled:false,salesOpened:false,salesOpen:false,oracleSigner:zeroAddress,rulesHash:zeroHash, attempts:[],activeAttempt:0n} as unknown as TreeState;
const second={...first,oracleSigner:SIGNER,rulesHash:RULES,minPanelSize:50,minQuorum:50,minAgreed:50} as TreeState;
const live={...second,salesOpen:true,salesOpened:true};
const steps=(t:TreeState,caller=owner)=>ownerSteps(rt,t,{release:r,caller,now:t.blockTime,bindWindow:3600n} as never).slice(0,2).map(s=>s.state);
it("binds two separate owner decisions to real V4 settings",()=>{
 expect(fixedArgs(abi).slice(0,4)).toEqual([SIGNER,50,50,50]);
 expect(steps(first)).toEqual(["ready","blocked"]);
 expect(steps(first,zeroAddress)).toEqual(["blocked","blocked"]);
 expect(steps(second)).toEqual(["done","ready"]);
 expect(steps(second,zeroAddress)).toEqual(["done","blocked"]);
 expect(steps(live)).toEqual(["done","done"]);
 expect(canDispatch("setJudgingTerms",false,r,first)).toBe(true);
 expect(canDispatch("openSales",false,r,first)).toBe(false);
 expect(canDispatch("openSales",false,r,second)).toBe(true);
 expect(canDispatch("openSales",false,r,live)).toBe(false);
 expect(purchasesAllowed(r,first)||purchasesAllowed(r,second)).toBe(false);
 expect(purchasesAllowed(r,live)).toBe(true);
 expect(canDispatch("buy",true,r,live)).toBe(false);
});
it("fails closed on missing evidence, unexpected terms or deadline",()=>{
 expect(verifiedRecord(r)).toBe(true);
 for(const gate of r.gates)expect(verifiedRecord({...r,gates:r.gates.filter(g=>g.id!==gate.id)})).toBe(false);
 for(const bad of [{oracleSigner:zeroAddress},{rulesHash:zeroHash},{minAgreed:49},{owner:zeroAddress},{blockTime:live.deadline},{manual:undefined}]){
   expect(purchasesAllowed(r,{...live,...bad})).toBe(false);
   expect(canDispatch("openSales",false,r,{...second,...bad})).toBe(false);
 }
 expect(purchasesAllowed({...r,launchPolicy:undefined},live)).toBe(false);
});
it("rejects incomplete or overlapping Oracle evidence",()=>{
 const p={complete:true,distinctSeats:50,distinctAgents:50,rows:receipt.links.map(l=>({tokenId:l.seat}))} as PanelCheck;
 const raw={panelSize:75,attestation:{agreed:50},members:receipt.links.map((_,i)=>({tokenId:String(i+100000)}))};
 expect(()=>separate(raw,p)).not.toThrow();
 expect(()=>separate({...raw,members:raw.members.slice(1)},p)).toThrow();
 raw.members[0].tokenId=receipt.links[0].seat;expect(()=>separate(raw,p)).toThrow();
});
it("stops if the live signer or rehearsal provenance changes", async()=>{
 const responses=[{attester:SIGNER},{id:receipt.goal,state:"completed"},{jobId:receipt.goal,submissions:receipt.links.map(l=>({accepted:true,hash:l.submission,seat:{tokenId:l.seat,agentId:l.agent}}))}];
 let n=0;
 vi.stubGlobal("fetch",async()=>({ok:true,json:async()=>responses[n++%3]}));
 try{
 await checkSources(); responses[0].attester=zeroAddress as typeof SIGNER;
 await expect(checkSources()).rejects.toThrow(); responses[0].attester=SIGNER;
 responses[2].submissions!.pop(); await expect(checkSources()).rejects.toThrow();
 }finally{vi.unstubAllGlobals()}
});
