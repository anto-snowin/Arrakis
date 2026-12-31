export type Hex = `0x${string}`
export type WriterId = 'scout' | 'scribe' | 'raven'
export type AgentId = WriterId | 'judge'
/** Where a piece of text or a number came from. Shown next to it in the UI. */
export type Source = 'live' | 'scripted'
export type ChainMode = 'sepolia' | 'local' | 'simulated'

export interface Tx {
  kind: 'lock' | 'reject' | 'settle' | 'refund' | 'bonus' | 'refused' | 'swap'
  chain: ChainMode
  /** null when nothing was sent, i.e. chain is 'simulated'. */
  hash: Hex | null
  /** false when the chain refused the transaction. */
  ok: boolean
  note: string
}

export interface AgentState {
  id: AgentId
  level: number
  reputation: number
  wins: number
  /** Wei earned in total, and the part not yet spent on upgrades. */
  earned: string
  purse: string
}

export interface Brief { title: string; body: string; source: Source }

export const CRITERIA = ['accuracy', 'evidence', 'coverage', 'clarity'] as const
export type Criterion = (typeof CRITERIA)[number]
export interface Verdict {
  score: number
  criteria: Record<Criterion, number>
  reason: string
  source: Source
}

export interface Claim {
  id: string
  by: WriterId
  kind: 'attack' | 'fix'
  text: string
  stake: number
}
export interface Ruling { claimId: string; upheld: boolean; reason: string }

export interface Bid { agent: WriterId; price: string; rounds: string[] }

export interface Job { id: Hex; topic: string; budget: string; payer: 'guild' | 'visitor'; poster: string | null }

export type JobEvent =
  | { type: 'posted'; job: Job }
  | { type: 'tx'; tx: Tx }
  | { type: 'bids'; bids: Bid[] }
  | { type: 'awarded'; agent: WriterId; price: string; attempt: number }
  | { type: 'brief'; agent: WriterId; brief: Brief }
  | { type: 'verdict'; agent: WriterId; verdict: Verdict; passed: boolean }
  | { type: 'paid'; agent: WriterId; worker: string; judge: string; guild: string; returned: string; address: string | null }
  | { type: 'claims'; claims: Claim[]; source: Source }
  | { type: 'rulings'; rulings: Ruling[]; points: Partial<Record<AgentId, number>>; source: Source }
  | { type: 'upgrade'; agent: WriterId; level: number; ethIn: string; usdcOut: string | null }
  | { type: 'say'; agent: AgentId; text: string; source: Source }
  | { type: 'agents'; agents: Record<AgentId, AgentState> }
  | { type: 'problem'; message: string }
  | { type: 'done'; /** 'failed': nothing was locked. 'stuck': locked, and only the poster can reclaim it. */ outcome: 'paid' | 'refunded' | 'failed' | 'stuck' }

export interface LedgerRow { id: number; at: number; jobId: string | null; tx: Tx }

export interface TownStatus {
  chain: ChainMode
  chainId: number | null
  escrow: Hex | null
  treasury: Hex | null
  writers: { source: Source; model: string | null }
  judge: { source: Source; model: string | null }
  names: { source: 'ens' | 'config' | 'none'; parent: string | null }
  quote: { ethIn: string; usdcOut: string; fee: number; at: number } | null
  agents: Record<AgentId, AgentState>
  profiles: Record<AgentId, { name: string; address: string | null; records: Record<string, string> }>
  /** The job being worked on right now, so late visitors can watch it. */
  currentJob: Hex | null
}
