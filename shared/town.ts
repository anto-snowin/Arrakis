import type { AgentId, AgentState, Bid, Hex, WriterId } from './types'

export const WRITERS: WriterId[] = ['scout', 'scribe', 'raven']
export const AGENTS: AgentId[] = [...WRITERS, 'judge']

export const PASS_SCORE = 70
export const FEE_BPS = 500n
export const MAX_LEVEL = 4
export const DEMO_BUDGET = 10n ** 15n // 0.001 ETH
export const MIN_BUDGET = 10n ** 14n
export const MAX_BUDGET = 10n ** 16n
export const TOPIC_MIN = 8
export const TOPIC_MAX = 280

export const ROLES: Record<AgentId, { trade: string; about: string }> = {
  scout: { trade: 'Fast researcher', about: 'Goes wide first and reports what it finds in plain terms.' },
  scribe: { trade: 'Careful writer', about: 'Structures the argument before writing a line of it.' },
  raven: { trade: 'Sceptic', about: 'Looks for the weak claim, in its own work and everyone else\'s.' },
  judge: { trade: 'Independent judge', about: 'Runs on a model from a different lab than the writers, and never bids.' },
}

export const UPGRADES = ['', 'counter-arguments', 'confidence ratings', 'a source check']

export const newAgent = (id: AgentId): AgentState =>
  ({ id, level: 1, reputation: 50, wins: 0, earned: '0', purse: '0' })
export const newAgents = () =>
  Object.fromEntries(AGENTS.map(id => [id, newAgent(id)])) as Record<AgentId, AgentState>

export const upgradeCost = (level: number) => BigInt(level) * 5n * 10n ** 14n

/** Small deterministic random generator (FNV-1a into mulberry32), so a job replays identically. */
export function seeded(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Highest bid that still leaves room for both fees in the budget. */
export const maxBid = (budget: bigint) => (budget * 10_000n) / (10_000n + 2n * FEE_BPS)

export function split(budget: bigint, bid: bigint) {
  const fee = (bid * FEE_BPS) / 10_000n
  return { worker: bid, judge: fee, guild: fee, returned: budget - bid - 2n * fee }
}

/**
 * Bid prices come from this formula, not from a model: better agents ask for more,
 * and a per-job random part decides close auctions. The Proof panel says so.
 * Returned cheapest first, which is also the order in which bidders get the job.
 */
export function auction(jobId: Hex, budget: bigint, agents: Record<AgentId, AgentState>): Bid[] {
  const cap = maxBid(budget)
  return WRITERS.map(agent => {
    const random = seeded(jobId + agent)
    const { level, reputation } = agents[agent]
    const asked = 500 + (level - 1) * 40 + Math.max(0, Math.min(200, reputation)) / 2 + random() * 220
    const floor = Math.round(Math.min(1000, asked))
    const rounds = [1000, 0, 0, floor].map((v, i, all) =>
      i === 0 || i === 3 ? v : Math.round(all[0] - (1000 - floor) * (i / 3 + (random() - 0.5) * 0.15)))
    const toWei = (permille: number) => ((cap * BigInt(permille)) / 1000n).toString()
    return { agent, price: toWei(floor), rounds: rounds.map(toWei) }
  }).sort((a, b) => (BigInt(a.price) < BigInt(b.price) ? -1 : BigInt(a.price) > BigInt(b.price) ? 1 : 0))
}
