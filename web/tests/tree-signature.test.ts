import { describe, expect, it } from 'vitest'
import { decodeFunctionData, recoverAddress, hashTypedData, type Abi, type Hex, type PublicClient } from 'viem'
import { readOracle } from '../src/operator/oracle'
import { verifySettlement } from '../src/operator/settlement'
import type { Runtime } from '../src/config'
import abi from '../public/abi/ImdChristmasTreeV3.json'
import signed from './fixtures/tree-signed-test.json'
import manifest from '../deployment/mainnet.json'

const rt = { address: '0xfe324945bf6dd21f293cfadeabf2515a76874055', chain: { id: 1 }, abi } as unknown as Runtime
const window = { fromBlock: BigInt(signed.window.fromBlock), toBlock: BigInt(signed.window.toBlock), blockHash: signed.window.toBlockHash as Hex }
const {transaction, binding} = readOracle(signed, signed.id, rt, window)
const digest = '0x7da6261996bcd50918520e54fface46c8b7e92fdfdff58571c960c29fd1fa30d'
const expected = '0x5598aa9146215bc13eb26f2c692ad1461fd32982'
describe('Archived V3 compatibility test ca799ec3', () => {
  it('rejects the V3 test signature for the active V4 consumer',()=>{
    expect(manifest.contracts[0].name).toBe('ImdChristmasTreeV4')
    expect(()=>readOracle(signed,signed.id,{...rt,address:manifest.contracts[0].address as Hex},window)).toThrow(/consumer/)
  })
  it('reproduces the actual contract digest and IMD signature from the public record', async () => {
    const decoded = decodeFunctionData({abi:abi as Abi,data:transaction.data})
    const [message, signature] = decoded.args as [Record<string, unknown>,Hex]
    const components = (abi.find(f=>f.name==='attestationDigest')!.inputs![0] as {components:{name:string;type:string}[]}).components
    const hash=hashTypedData({domain:{name:'IdentityMD Oracle',version:'2',chainId:1,verifyingContract:rt.address},
      primaryType:'OracleAttestation',types:{OracleAttestation:components.map(({name,type})=>({name,type}))},message})
    expect(hash).toBe(digest)
    expect((await recoverAddress({hash,signature})).toLowerCase()).toBe(expected)
    expect(message.agreed).toBe(52)
  })
  it('rejects a valid test signature as settlement even with matching ranks, signer and time', async () => {
    // Deliberately give the test every other advantage. A real election has a different question.
    const vals: Record<string,unknown> = {oracleSigner:expected,settled:false,activeAttempt:1n,wishCount:3n,
      minPanelSize:50,minQuorum:50,minAgreed:50,usedRequestIds:false,attestationDigest:digest,
      attempts:[expected,1n,BigInt(signed.attestation.issuedAt-1),'0x11111111111111111111111111111111',1],
      questionDocument:'{"purpose":"actual paid wishes"}'}
    const client = {getBlockNumber: async()=>26620314n,getBlock:async()=>({timestamp:BigInt(signed.attestation.issuedAt+1)}),
      readContract:async({functionName}:{functionName:string})=>vals[functionName],simulateContract:async()=>({})} as unknown as PublicClient
    const review=await verifySettlement(client,rt,transaction,{binding,expectedWinners:[1,2,3],caller:rt.address})
    expect(review.checks.find(c=>c.id==='signature')?.ok).toBe(true)
    expect(review.checks.find(c=>c.id==='binding')?.ok).toBe(false)
    expect(review.supported).toBe(false)
  })
})
