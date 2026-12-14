import { encodeFunctionData, type Hex, type PublicClient } from "viem";
import type { Runtime } from "../config";
import { uuidWord } from "./goal";
import type { Attestation, OracleBinding } from "./settlement";
import type { SnapshotExport } from "./snapshot";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const uuid = (id: unknown): id is string => typeof id === "string" && UUID.test(id) && /[1-9a-f]/.test(id);
function uint(v: unknown) {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  if (typeof v === "string" && /^(0|[1-9][0-9]{0,77})$/.test(v)) return BigInt(v);
  throw new Error("Invalid oracle integer");
}
function hex(v: unknown, size: number): Hex {
  if (typeof v !== "string" || v.length !== size * 2 + 2 || !/^0x[0-9a-f]+$/i.test(v)) throw new Error("Invalid oracle field length or encoding");
  return v.toLowerCase() as Hex;
}
type RecordFields = Record<string, unknown>;
function obj(v: unknown): RecordFields {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Missing oracle record");
  return v as RecordFields;
}

export async function buildOracle(client: PublicClient, rt: Runtime, snap: SnapshotExport, goal: string) {
  const fromBlock = Number(rt.manifest.deployBlock), toBlock = Number(snap.cutoffBlocks.lastBefore.number);
  const raw = await client.readContract({ address: rt.address, abi: rt.abi, functionName: "questionDocument",
    args: [BigInt(fromBlock), BigInt(toBlock)], blockTag: "finalized" } as never) as string;
  const q = JSON.parse(raw);
  if (!uuid(goal) || !q.definitions?.binding?.includes(";goal=0x" + goal.replaceAll("-", "") + ";snapshot=" + snap.onchain.snapshotHash + ";rules=" + snap.onchain.rulesHash + ";") ||
      rt.chain.id !== 1 || q.chainId !== 1 || q.answerType !== "bytes32[]" || q.evidence !== "panel" ||
      q.head !== Math.min(10, snap.entries.length) || !q.head || q.window.fromBlock !== fromBlock || q.window.toBlock !== toBlock)
    throw new Error("Finalized question does not match the reviewed Goal and snapshot.");
  return { requestKey: crypto.randomUUID(), action: "oracle.request", input: { ...q, panelSize: 75, quorum: 50,
    validForSeconds: 86400, consumer: { chainId: 1, verifyingContract: rt.address } } };
}

// Parse the public IMD response. Only verifySettlement can approve the resulting unsigned call.
export function readOracle(value: unknown, id: string, rt: Runtime, cutoff: Pick<OracleBinding, "fromBlock" | "toBlock" | "blockHash">) {
  const r = obj(value);
  if (!uuid(id) || r.id !== id || !uuid(r.jobId)) throw new Error("Oracle request or panel job ID mismatch");
  if (r.status !== "attested") throw new Error("No signed answer available for this request.");
  const consumer = obj(r.consumer), w = obj(r.window), m = obj(r.attestation);
  if (rt.chain.id !== 1 || consumer.chainId !== 1 || hex(consumer.verifyingContract, 20) !== rt.address.toLowerCase() ||
      r.chainId !== 1 || m.chainId !== 1 || r.evidence !== "panel" || r.answerType !== "bytes32[]" || m.answerType !== r.answerType)
    throw new Error("Wrong consumer, network or answer type");
  const binding = { ...cutoff, requestId: uuidWord(id), panelJobId: uuidWord(r.jobId) };
  if (m.requestId !== binding.requestId || m.panelJobId !== binding.panelJobId || m.questionHash !== r.questionHash ||
      m.panelSize !== r.panelSize || m.quorum !== r.quorum || uint(w.fromBlock) !== cutoff.fromBlock ||
      uint(w.toBlock) !== cutoff.toBlock || hex(w.toBlockHash, 32) !== cutoff.blockHash.toLowerCase() ||
      m.blockHash !== w.toBlockHash || m.fromBlock !== w.fromBlock || m.toBlock !== w.toBlock)
    throw new Error("Inconsistent request, signed result or cutoff");
  if (typeof m.answer !== "string" || m.answer.length > 770 || !/^0x[0-9a-f]+$/i.test(m.answer)) throw new Error("Invalid answer");
  const a: Attestation = {
    requestId: binding.requestId, panelJobId: binding.panelJobId, chainId: 1n, answerType: 5, answer: m.answer as Hex,
    questionHash: hex(m.questionHash, 32), figure: uint(m.figure), fromBlock: cutoff.fromBlock, toBlock: cutoff.toBlock,
    blockHash: cutoff.blockHash, panelSize: Number(uint(m.panelSize)), quorum: Number(uint(m.quorum)), agreed: Number(uint(m.agreed)),
    issuedAt: uint(m.issuedAt), expiresAt: uint(m.expiresAt),
  };
  const signature = hex(r.signature, 65);
  return { binding, transaction: { to: rt.address, data: encodeFunctionData({ abi: rt.abi, functionName: "settle", args: [a, signature] }) } };
}

export async function loadOracle(id: string) {
  if (!uuid(id)) throw new Error("Enter the oracle request UUID from IMD.");
  const response = await fetch("https://api.imd.fun/oracle/requests/" + id, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error("Oracle request unavailable (HTTP " + response.status + ")");
  return response.json() as Promise<unknown>;
}
