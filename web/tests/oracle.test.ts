import { describe, it, expect } from "vitest";
import { decodeFunctionData, recoverTypedDataAddress, type Abi, type Hex } from "viem";
import type { Runtime } from "../src/config";
import { readOracle } from "../src/operator/oracle";
import abi from "../public/abi/ImdChristmasTreeV3.json";
import sample from "./fixtures/historical-list.json";
import manifest from "../deployment/mainnet.json";

// Public IMD request 01489191-c6ed-44ca-9643-6ddac515fad0. Expired and for a different contract.
const rt = { address: sample.consumer.verifyingContract, chain: { id: 1 }, abi } as unknown as Runtime;
const window = { fromBlock: BigInt(sample.window.fromBlock), toBlock: BigInt(sample.window.toBlock), blockHash: sample.window.toBlockHash as Hex };
describe("historical IMD list response", () => {
  it("preserves the original EIP-712 signature and message in the ABI conversion", async () => {
    const { transaction } = readOracle(sample, sample.id, rt, window);
    const decoded = decodeFunctionData({ abi: abi as Abi, data: transaction.data });
    expect(decoded.functionName).toBe("settle");
    const [message, signature] = decoded.args as [Record<string, unknown>, Hex];
    const fields = (abi.find(f => f.name === "settle")!.inputs![0] as { components: { name: string; type: string }[] }).components.map(({ name, type }) => ({ name, type }));
    const address = await recoverTypedDataAddress({ domain: { name: "IdentityMD Oracle", version: "2", chainId: 1, verifyingContract: rt.address },
      types: { OracleAttestation: fields }, primaryType: "OracleAttestation", message, signature });
    expect(address.toLowerCase()).toBe("0x5598aa9146215bc13eb26f2c692ad1461fd32982");
  });
  it("refuses the same response for the Tree, an altered panel job or a different cutoff", () => {
    expect(() => readOracle(sample, sample.id, { ...rt, address: manifest.contracts[0].address as Hex }, window)).toThrow(/consumer/);
    expect(() => readOracle({ ...sample, jobId: sample.id }, sample.id, rt, window)).toThrow(/Inconsistent/);
    expect(() => readOracle(sample, sample.id, rt, { ...window, toBlock: window.toBlock + 1n })).toThrow(/Inconsistent/);
    expect(() => readOracle({ ...sample, status: "pending" }, sample.id, rt, window)).toThrow(/No signed/);
  });
});
