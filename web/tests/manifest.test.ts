// @vitest-environment node
// Build-time release checks: emit-manifest refuses a readiness record that could open purchases without
// every required gate, its evidence and a hosted HTTPS service.
import { describe, expect, it } from "vitest";
import readiness from "../deployment/readiness.json";
import { purchasesAllowed, REQUIRED_GATES } from "../src/release";
// @ts-ignore plain ESM build script without types
import { buildManifest, checkRelease, REQUIRED_GATES as BUILD_GATES } from "../scripts/deployment.mjs";

const verified = (id: string) => ({ id, label: id, status: "verified", evidence: "TEST evidence", missing: null });
const rec = (o: object = {}) => ({ schema: "imd-tree-readiness-v1", releasedAt: "", checkedAt: "", block: null, ready: true, salesAuthorized: true,
  serviceUrl: "https://judging.test.example", gates: REQUIRED_GATES.map(verified), ...o });

describe("build-time release record", () => {
  it("uses the same required gates as the browser", () => expect(BUILD_GATES).toEqual([...REQUIRED_GATES]));
  it("rejects the checked-in record cut down to its contract gate, even claiming ready", () => {
    const contractOnly = { ...readiness, ready: true, salesAuthorized: true, serviceUrl: null, gates: readiness.gates.filter((g) => g.id === "contract") };
    expect(() => buildManifest([], contractOnly)).toThrow(/missing/);
  });
  it("rejects omissions, repeats, unknown gates, unevidenced gates and a missing or plain-HTTP service", () => {
    for (const bad of [rec({ gates: REQUIRED_GATES.slice(1).map(verified) }), rec({ gates: [...REQUIRED_GATES.map(verified), verified("contract")] }),
      rec({ gates: [...REQUIRED_GATES.map(verified), verified("extra")] }), rec({ gates: REQUIRED_GATES.map((id) => ({ ...verified(id), evidence: "" })) }),
      rec({ serviceUrl: null }), rec({ serviceUrl: "http://judging.test.example" }), rec({ ready: false })]) expect(() => checkRelease(bad)).toThrow();
    expect(() => buildManifest([], rec())).not.toThrow();
  });
  it("allows explicit direct IMD access only with all evidence and owner authorization", () => {
    const direct = rec({ operatorMode: "direct-imd", serviceUrl: null });
    expect(purchasesAllowed(checkRelease(direct))).toBe(true);
    expect(purchasesAllowed(checkRelease({ ...direct, salesAuthorized: false }))).toBe(false);
    expect(() => checkRelease({ ...direct, gates: direct.gates.filter(g => g.id !== "service-hosting") })).toThrow(/missing/);
    expect(() => checkRelease({ ...direct, serviceUrl: "http://example.org" })).toThrow();
  });
  it("builds the checked-in record, closed", () => {
    const m = buildManifest([]);
    expect(m.release.ready).toBe(false); expect(m.release.salesAuthorized).toBe(false); expect(m.release.serviceUrl).toBeNull();
  });
});

import {loadRuntime, V4_MAINNET} from "../src/config";
import v4abi from "../public/abi/ImdChristmasTreeV4.json";
const runtimeFor = (record: unknown, abi: unknown=v4abi)=>loadRuntime(async(url)=>Response.json(String(url).includes("imd-deployment")?record:abi));
it("pins the Ethereum V4 deployment and rejects V3, another address or a swapped ABI",async()=>{
  const record=buildManifest([]);
  const runtime=await runtimeFor(record);
  expect(runtime.address.toLowerCase()).toBe(V4_MAINNET.address.toLowerCase());
  expect(runtime.manifest.deployBlock).toBe(26634923);
  expect(runtime.manifest.release?.salesAuthorized).toBe(false);
  for(const patch of [{name:"ImdChristmasTreeV3"},{address:"0xfe324945bf6dd21f293cfadeabf2515a76874055"}])
    await expect(runtimeFor({...record,contracts:[{...record.contracts[0],...patch}]})).rejects.toThrow();
  await expect(runtimeFor(record,[])).rejects.toThrow(/ABI/);
});
