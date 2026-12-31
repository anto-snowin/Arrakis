import {
  createPublicClient, createWalletClient, encodeFunctionData, formatEther, formatUnits, getAddress, http, keccak256, parseEventLogs,
  type Abi, type Address, type LocalAccount,
} from 'viem'
import { hardhat, sepolia } from 'viem/chains'
import { normalize } from 'viem/ens'
import {
  bonusTypes, erc20Abi, escrowAbi, hashText, JOB_OPEN, quoterAbi, routerAbi, treasuryAbi, UNISWAP,
} from '../shared/abi'
import { AGENTS, MIN_BUDGET, ROLES } from '../shared/town'
import type { AgentId, Brief, Hex, Job, TownStatus, Tx, WriterId } from '../shared/types'
import { ENS_PARENT, LOCAL_RPC, SEPOLIA_RPC, type Accounts, type Deployment } from './config'

const BONUS = 1_000_000n // 1 USDC
const RECORDS = ['description', 'arrakis.trade']

/** Read-only Sepolia access. Works without any keys, so quotes are live in every mode. */
const reader = createPublicClient({ chain: sepolia, transport: http(SEPOLIA_RPC, { timeout: 15_000 }) })

export async function quote(ethIn: bigint) {
  const tries = await Promise.allSettled(UNISWAP.fees.map(async fee => {
    const { result } = await reader.simulateContract({
      address: UNISWAP.quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
      args: [{ tokenIn: UNISWAP.weth, tokenOut: UNISWAP.usdc, amountIn: ethIn, fee, sqrtPriceLimitX96: 0n }],
    })
    return { fee, usdcOut: result[0] }
  }))
  const found = tries.flatMap(t => (t.status === 'fulfilled' ? [t.value] : []))
  if (!found.length) throw new Error('No Uniswap pool answered with a price')
  return found.reduce((a, b) => (b.usdcOut > a.usdcOut ? b : a))
}

const nameOf = (id: AgentId) => normalize(`${id}.${ENS_PARENT}`)

export async function profiles(accounts: Accounts | null): Promise<TownStatus['profiles']> {
  const rows = await Promise.all(AGENTS.map(async id => {
    const fallback = { name: id as string, address: accounts?.[id].address ?? null, records: { description: ROLES[id].about } }
    if (!ENS_PARENT) return [id, fallback] as const
    const name = nameOf(id)
    const [address, ...texts] = await Promise.all([
      reader.getEnsAddress({ name }).catch(() => null),
      ...RECORDS.map(key => reader.getEnsText({ name, key }).catch(() => null)),
    ])
    const records = Object.fromEntries(RECORDS.flatMap((key, i) => (texts[i] ? [[key, texts[i]]] : [])))
    return [id, { name, address, records }] as const
  }))
  return Object.fromEntries(rows) as TownStatus['profiles']
}

export function openChain(mode: 'sepolia' | 'local', accounts: Accounts, at: Deployment) {
  const chain = mode === 'sepolia' ? sepolia : hardhat
  const transport = http(mode === 'sepolia' ? SEPOLIA_RPC : LOCAL_RPC, { timeout: 20_000 })
  const client = createPublicClient({ chain, transport, pollingInterval: mode === 'local' ? 100 : 3_000 })
  const wallet = createWalletClient({ chain, transport })

  interface Call { address: Address; abi: Abi; functionName: string; args: unknown[]; value?: bigint }
  async function send(from: LocalAccount, call: Call) {
    // Simulating first turns a revert into a readable error before any gas is spent.
    await client.simulateContract({ ...call, account: from } as never)
    const hash = await wallet.writeContract({ ...call, account: from } as never)
    const receipt = await client.waitForTransactionReceipt({ hash, timeout: 300_000 })
    if (receipt.status !== 'success') throw new Error(`Transaction ${hash} reverted`)
    return receipt
  }
  const escrow = (functionName: string, args: unknown[], value?: bigint): Call =>
    ({ address: at.escrow, abi: escrowAbi, functionName, args, value })
  const tx = (kind: Tx['kind'], hash: Hex, note: string, ok = true): Tx => ({ kind, chain: mode, hash, ok, note })

  /** The name decides who gets paid. If it does not resolve, nobody does. */
  async function addressOf(agent: AgentId): Promise<Address> {
    if (mode === 'local' || !ENS_PARENT) return accounts[agent].address
    const address = await reader.getEnsAddress({ name: nameOf(agent) })
    if (!address) throw new Error(`${nameOf(agent)} does not resolve to an address`)
    return getAddress(address)
  }
  const readJob = async (id: Hex) => {
    const [poster, budget, , status, , topicHash] =
      await client.readContract({ address: at.escrow, abi: escrowAbi, functionName: 'jobs', args: [id] })
    return { poster, budget, status, topicHash }
  }
  const signBonus = (by: LocalAccount, jobId: Hex, to: Address, deadline: bigint) => by.signTypedData!({
    domain: { name: 'ArrakisTreasury', version: '1', chainId: chain.id, verifyingContract: at.treasury },
    types: bonusTypes, primaryType: 'Bonus', message: { jobId, to, amount: BONUS, deadline },
  })
  const inAnHour = () => BigInt(Math.floor(Date.now() / 1000) + 3600)

  return {
    mode, chainId: chain.id, at,
    isOpen: async (id: Hex) => (await readJob(id)).status === JOB_OPEN,

    async lock(job: Job) {
      const { transactionHash } = await send(accounts.guild,
        escrow('postJob', [job.id, hashText(job.topic)], BigInt(job.budget)))
      return tx('lock', transactionHash, `${formatEther(BigInt(job.budget))} ETH locked by the guild's demo wallet`)
    },

    /** Check that a visitor really locked money for exactly this topic. */
    async verifyPosted(id: Hex, topic: string) {
      for (let attempt = 0; ; attempt++) {
        const found = await readJob(id)
        if (found.status === JOB_OPEN) {
          if (found.topicHash !== hashText(topic)) throw new Error('The locked job is for a different topic')
          if (found.budget < MIN_BUDGET) throw new Error('The locked budget is too small')
          return { poster: found.poster, budget: found.budget }
        }
        if (found.status !== 0 || attempt === 4) throw new Error('No open job with this id in the escrow')
        await new Promise(r => setTimeout(r, 2_000)) // the RPC node may lag behind the visitor's
      }
    },

    async reject(job: Job, agent: WriterId, score: number, brief: Brief) {
      const { transactionHash } = await send(accounts.judge,
        escrow('reject', [job.id, await addressOf(agent), BigInt(score), hashText(brief.body)]))
      return tx('reject', transactionHash, `Scored ${score}: nothing released`)
    },

    async settle(job: Job, agent: WriterId, bid: bigint, score: number, brief: Brief) {
      const address = await addressOf(agent)
      const { transactionHash } = await send(accounts.judge,
        escrow('settle', [job.id, address, bid, BigInt(score), hashText(brief.body)]))
      return { address, tx: tx('settle', transactionHash, `${agent} paid ${formatEther(bid)} ETH, judge and guild took their fee`) }
    },

    async refund(job: Job) {
      const { transactionHash } = await send(accounts.judge, escrow('refund', [job.id]))
      return tx('refund', transactionHash, 'Budget returned to the poster')
    },

    /** Two keys: the guild master signs, the judge submits. */
    async bonus(job: Job, agent: WriterId): Promise<Tx | null> {
      const funds = await client.readContract({ address: at.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [at.treasury] })
      if (funds < BONUS) return null
      const to = await addressOf(agent)
      const deadline = inAnHour()
      const signature = await signBonus(accounts.guild, job.id, to, deadline)
      const { transactionHash } = await send(accounts.judge,
        { address: at.treasury, abi: treasuryAbi, functionName: 'payBonus', args: [job.id, to, BONUS, deadline, signature] })
      return tx('bonus', transactionHash, `${formatUnits(BONUS, 6)} USDC to ${agent}: master signed, judge submitted`)
    },

    /** An agent signs a payout to itself. Sent on purpose without a simulation, so the refusal is on record. */
    async selfPayout(agent: WriterId) {
      const account = accounts[agent]
      const jobId = hashText(`self-payout ${agent} ${Date.now()}`)
      const deadline = inAnHour()
      const signature = await signBonus(account, jobId, account.address, deadline)
      const request = await client.prepareTransactionRequest({
        account, to: at.treasury, gas: 150_000n,
        data: encodeFunctionData({
          abi: treasuryAbi, functionName: 'payBonus', args: [jobId, account.address, BONUS, deadline, signature],
        }),
      })
      // Signed first so the hash is known: the local chain mines a refusal but answers with an error.
      const serializedTransaction = await account.signTransaction(request as never)
      const hash = keccak256(serializedTransaction)
      await client.sendRawTransaction({ serializedTransaction }).catch(e => { if (mode === 'sepolia') throw e })
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 300_000 })
      if (receipt.status === 'success') throw new Error('The treasury paid a self-signed payout. This must never happen.')
      return tx('refused', hash, `${agent} signed a payout to itself: refused`, false)
    },

    async swap(agent: WriterId, ethIn: bigint) {
      const { fee, usdcOut } = await quote(ethIn)
      const receipt = await send(accounts.guild, {
        address: UNISWAP.router, abi: routerAbi, functionName: 'exactInputSingle', value: ethIn,
        args: [{
          tokenIn: UNISWAP.weth, tokenOut: UNISWAP.usdc, fee, recipient: at.treasury,
          amountIn: ethIn, amountOutMinimum: (usdcOut * 98n) / 100n, sqrtPriceLimitX96: 0n,
        }],
      })
      const got = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs })
        .find(l => getAddress(l.address) === getAddress(UNISWAP.usdc) && getAddress(l.args.to) === getAddress(at.treasury))
      const out = got?.args.value ?? usdcOut
      return {
        usdcOut: `${out}`,
        tx: tx('swap', receipt.transactionHash, `${formatEther(ethIn)} ETH to ${formatUnits(out, 6)} USDC for ${agent}'s upgrade`),
      }
    },
  }
}
export type Chain = ReturnType<typeof openChain>
