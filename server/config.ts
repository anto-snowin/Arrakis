import { existsSync, readFileSync } from 'node:fs'
import { mnemonicToAccount, privateKeyToAccount, type LocalAccount } from 'viem/accounts'
import type { AgentId, ChainMode, Hex } from '../shared/types'

if (existsSync('.env')) process.loadEnvFile('.env')
const env = (name: string) => process.env[name]?.trim() || undefined

export interface Deployment { chainId: number; escrow: Hex; treasury: Hex; usdc: Hex }
export type Accounts = Record<AgentId | 'guild', LocalAccount>

export const LOCAL_RPC = 'http://127.0.0.1:8545'
export const SEPOLIA_RPC = env('SEPOLIA_RPC_URL') ?? 'https://ethereum-sepolia-rpc.publicnode.com'
export const PORT = Number(env('PORT') ?? 8787)
export const ENS_PARENT = env('ENS_PARENT')?.toLowerCase()

export const OPENAI_MODEL = env('OPENAI_MODEL') ?? 'gpt-5.4-mini'
export const JUDGE_MODEL = env('JUDGE_MODEL') ?? 'claude-opus-5-6'
export const writersLive = Boolean(env('OPENAI_API_KEY'))
export const judgeLive = Boolean(env('ANTHROPIC_API_KEY') ?? env('ANTHROPIC_AUTH_TOKEN') ?? env('ANTHROPIC_PROFILE'))

const KEYS = { guild: 'GUILD_KEY', judge: 'JUDGE_KEY', scout: 'SCOUT_KEY', scribe: 'SCRIBE_KEY', raven: 'RAVEN_KEY' } as const

export function sepoliaAccounts(): Accounts | null {
  const entries = Object.entries(KEYS).map(([who, name]) => {
    const key = env(name)
    if (!key) return null
    if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error(`${name} is not a 0x-prefixed 32-byte key`)
    return [who, privateKeyToAccount(key as Hex)] as const
  })
  if (entries.some(e => !e)) return null
  const accounts = Object.fromEntries(entries as [string, LocalAccount][]) as Accounts
  const distinct = new Set(Object.values(accounts).map(a => a.address))
  if (distinct.size !== entries.length) throw new Error('Every key in .env must be different')
  return accounts
}

/** Hardhat's public test accounts. Worthless by design. */
export function localAccounts(): Accounts {
  const at = (addressIndex: number) =>
    mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex })
  return { guild: at(1), judge: at(2), scout: at(3), scribe: at(4), raven: at(5) }
}

export function deployment(name: 'sepolia' | 'local'): Deployment | null {
  const file = `deployments/${name}.json`
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

/** Decide how real this run is, and say why when it is not. */
export function chooseChain(): { mode: ChainMode; why: string; accounts: Accounts | null; deployed: Deployment | null } {
  const asked = process.argv.find(a => a.startsWith('--chain='))?.slice(8) ?? env('ARRAKIS_CHAIN') ?? 'auto'
  if (asked === 'local') {
    const deployed = deployment('local')
    if (!deployed) throw new Error('No local deployment. Start with: npm run dev:local')
    return { mode: 'local', why: 'local development chain', accounts: localAccounts(), deployed }
  }
  if (asked === 'off') return { mode: 'simulated', why: 'switched off', accounts: null, deployed: null }
  if (asked !== 'auto' && asked !== 'sepolia') throw new Error(`Unknown ARRAKIS_CHAIN "${asked}"`)

  const accounts = sepoliaAccounts()
  const deployed = deployment('sepolia')
  // A scripted score must never release real escrow, even on a testnet.
  const missing = [
    !accounts && 'wallet keys', !deployed && 'a Sepolia deployment', !judgeLive && 'a live judge (ANTHROPIC_API_KEY)',
  ].filter(Boolean)
  if (missing.length) {
    if (asked === 'sepolia') throw new Error(`Sepolia mode needs ${missing.join(', ')}`)
    return { mode: 'simulated', why: `missing ${missing.join(', ')}`, accounts: null, deployed: null }
  }
  return { mode: 'sepolia', why: 'configured', accounts, deployed }
}
