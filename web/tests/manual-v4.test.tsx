import { renderToStaticMarkup } from "react-dom/server";
import { expect,it,vi } from "vitest";
import { ManualReview, receipt, shares } from "../src/operator/ManualReview";
import type { PanelCheck } from "../src/operator/reports";
import { canDispatch } from "../src/release";
import type { TreeState } from "../src/chain";

const goal="12345678-9abc-4def-abcd-000000000001";
const ctx={chain:"1",contract:"example",round:"1",attempt:"1",snapshot:"s",rules:"r"};
const panel={
  rows:Array.from({length:50},(_,item)=>({item,agentId:String(item),tokenId:String(item),fileHash:"f"+item,submissionHash:"s"+item,taskKey:"judge"+item})),
  valid:50,distinctAgents:50,distinctSeats:50,complete:true,ranking:[{id:2,total:98},{id:1,total:20}],winners:[2,1]
} as PanelCheck;
it("pins the Goal and all reports in a stable order",()=>{
  const base=receipt(panel,ctx,goal,2);
  expect(receipt({...panel,rows:panel.rows.slice().reverse()},ctx,goal,2)).toEqual(base);
  expect(receipt(panel,ctx,goal+"x",2).report).not.toEqual(base.report);
  expect(receipt(panel,{...ctx,attempt:"2"},goal,2).report).not.toEqual(base.report);
});
it("blocks incomplete evidence, duplicated winners and incorrect order",()=>{
  for (const patch of [{valid:49},{distinctSeats:49},{distinctAgents:49},{rows:[]},{winners:[1,1]},{winners:[1,2]}])
    expect(()=>receipt({...panel,...patch},ctx,goal,2)).toThrow();
});
it("conserves wei and assigns rounding by ID, independent of rank",()=>{
  expect(shares([8,1,3],8n)).toEqual([{id:8,wei:2n},{id:1,wei:3n},{id:3,wei:3n}]);
});
function render(owner:boolean,finalized=false){
  const tree={manual:{opens:1n,until:300n,hash:"x",report:"receipt",ids:[2,1],finalized},
    activeAttempt:finalized?0n:1n,attempts:[{id:1,goalId:"0x"+goal.replaceAll("-","")}],settled:finalized,
    wishes:[{id:2,author:"author-2"},{id:1,author:"author-1"}],blockTime:200n,giftPool:9n,totalGiftContributed:9n} as unknown as TreeState;
  return renderToStaticMarkup(<ManualReview tree={tree} client={null as never} rt={null as never} run={async()=>{}} disabled={false} owner={owner}/>);
}
it("visitors can inspect the public list and verify it but cannot cancel",()=>{
  const view=render(false);
  expect(view).toContain(goal);
  expect(view).toContain("author-1");
  expect(view).toContain("Check all 50 reports");
  expect(view).not.toContain("Cancel proposal");
  expect(view).not.toContain("ETH ETH");
});
it("only an owner may cancel, and finalization requires verified evidence",()=>{
  expect(render(true)).toContain("Cancel proposal");
  expect(render(true)).not.toContain("Confirm irrevocable");
  expect(render(true,true)).not.toContain("Cancel proposal");
  expect(render(false,true)).toContain("Confirmed by owner");
});
it("fixtures and missing release gates cannot enable sales",()=>{
  for (const k of ["proposeManual","finalizeManual","cancelManual"]) expect(canDispatch(k,true)).toBe(false);
  for (const k of ["buy","openSales"]) expect(canDispatch(k,false)).toBe(false);
});

import { attemptContext, REPORT_SCHEMA, TASK_KEYS } from "../src/operator/goal";
import { loadEvidence } from "../src/operator/loadEvidence";
import { sha256Text } from "../src/operator/validate";
import type { Submission,ResultFile } from "../src/operator/reports";

it("reconstructs the production-format ranking from 50 synthetic files and blocks a changed byte",async()=>{
  const context=attemptContext(1,"0x"+"1".repeat(40),1,"0x"+"2".repeat(64),"0x"+"3".repeat(64));
  const bodies=new Map<string,string>(), files:ResultFile[]=[], submissions:Submission[]=[];
  for(const [i,taskKey] of TASK_KEYS.entries()){
    const scores=btoa(String.fromCharCode(0,1,0,9,0,1));
    const text=JSON.stringify({schema:REPORT_SCHEMA,...context,taskKey,scores});
    const hash=await sha256Text(text),submissionHash=await sha256Text(taskKey),bytes=text.length;
    bodies.set(hash,text);
    files.push({path:"artifacts/goal/items/"+taskKey+"/result.json",hash,bytes,submissionHash,url:"https://api.imd.fun/artifacts/"+hash});
    submissions.push({hash:submissionHash,nodeKey:"item_"+String(i+1).padStart(4,"0"),attempt:1,outcome:"completed",accepted:true,
      seat:{agentId:String(i+1),tokenId:String(i+200)},artifacts:[{name:"result",hash,bytes}]});
  }
  vi.stubGlobal("fetch",async (url:string)=>new Response(bodies.get(url.slice(-64))));
  try {
    const read=()=>loadEvidence(null,{files},{submissions},[1,2,3],context);
    const good=await read();
    expect(good.blocking[0]?.problem).toBeUndefined();
    expect(receipt(good,context,goal,3).ids).toEqual([2,1,3]);
    const key=files[1].hash;
    bodies.set(key,"!"+bodies.get(key)!.slice(1));
    const bad=await read();
    expect(bad.valid).toBe(49);
    expect(()=>receipt(bad,context,goal,3)).toThrow();
  } finally {vi.unstubAllGlobals();}
});
