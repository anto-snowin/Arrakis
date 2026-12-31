import { create } from 'zustand'
import { newAgents, ROLES } from '../shared/town'
import type {
  AgentId, Bid, Brief, Claim, Hex, Job, LedgerRow, Ruling, Source, TownStatus, Tx, Verdict, WriterId,
} from '../shared/types'
import { HOME, type PlaceId, type Spot } from './places'

export type Panel =
  | { kind: 'place'; id: PlaceId } | { kind: 'agent'; id: AgentId }
  | { kind: 'brief'; attempt: number } | { kind: 'proof' } | { kind: 'ranks' }

export interface Attempt { agent: WriterId; price: string; brief?: Brief; verdict?: Verdict }
export interface JobView {
  job: Job
  /** Plain sentence on what is happening right now. */
  now: string
  bids: Bid[]
  round: number
  attempts: Attempt[]
  paid: { agent: WriterId; worker: string; judge: string; guild: string; returned: string; address: string | null } | null
  claims: Claim[]
  rulings: Ruling[]
  points: Partial<Record<AgentId, number>>
  reviewSource: Source | null
  txs: Tx[]
  problems: string[]
  outcome: 'paid' | 'refunded' | 'failed' | 'stuck' | null
}
export interface Walker { goal: Spot; carry: boolean }
export interface Bubble { text: string; note?: string; key: number }

interface Town {
  status: TownStatus
  /** null until the first answer; false means the browser runs its own scripted town. */
  online: boolean | null
  ledger: LedgerRow[]
  view: JobView | null
  panel: Panel | null
  walkers: Record<AgentId, Walker>
  bubbles: Partial<Record<AgentId, Bubble>>
  lit: PlaceId | null
  set(patch: Partial<Town>): void
  patchView(patch: Partial<JobView>): void
  walk(id: AgentId, patch: Partial<Walker>): void
}

export const offlineStatus = (): TownStatus => ({
  chain: 'simulated', chainId: null, escrow: null, treasury: null,
  writers: { source: 'scripted', model: null }, judge: { source: 'scripted', model: null },
  names: { source: 'none', parent: null }, quote: null, agents: newAgents(), currentJob: null,
  profiles: Object.fromEntries((Object.keys(ROLES) as AgentId[]).map(id =>
    [id, { name: id, address: null, records: { description: ROLES[id].about } }])) as unknown as TownStatus['profiles'],
})

const atHome = () => Object.fromEntries((Object.keys(HOME) as AgentId[]).map(id =>
  [id, { goal: HOME[id], carry: false }])) as Record<AgentId, Walker>

export const useTown = create<Town>(set => ({
  status: offlineStatus(), online: null, ledger: [], view: null, panel: null,
  walkers: atHome(), bubbles: {}, lit: null,
  set: patch => set(patch),
  patchView: patch => set(s => (s.view ? { view: { ...s.view, ...patch } } : {})),
  walk: (id, patch) => set(s => ({ walkers: { ...s.walkers, [id]: { ...s.walkers[id], ...patch } } })),
}))

/** Where each figure really is, updated every frame outside React. */
export const positions = Object.fromEntries((Object.keys(HOME) as AgentId[]).map(id =>
  [id, [...HOME[id]]])) as Record<AgentId, Spot>

export const explorer = (kind: 'tx' | 'address', value: Hex | string) => `https://sepolia.etherscan.io/${kind}/${value}`
