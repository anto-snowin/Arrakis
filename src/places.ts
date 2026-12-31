import type { AgentId } from '../shared/types'

export type PlaceId = 'pit' | 'board' | 'vault' | 'scriptorium' | 'gate' | 'steps' | 'swap' | 'treasury' | 'registry'
export type Spot = [x: number, z: number]

/** `at` is the building, `door` is where agents stand to use it, `label` is the height of its sign. */
export const PLACES: Record<PlaceId, { name: string; at: Spot; door: Spot; label: number; about: string }> = {
  pit: {
    name: 'Auction pit', at: [0, 0], door: [0, 4.6], label: 2.2,
    about: 'Writers bid against each other here and the cheapest one gets the job. Bids start at the most the budget can cover once both fees are set aside, then fall.',
  },
  board: {
    name: 'Job board', at: [-12, 4], door: [-9.6, 4.4], label: 3.9,
    about: 'Every job starts here as a question with a budget. Nobody starts work until the budget is locked.',
  },
  vault: {
    name: 'Escrow vault', at: [-7.4, -11], door: [-6, -7.6], label: 5.6,
    about: 'The budget waits here while the work is done. A passing score opens the vault once: the writer gets their bid, the judge and the guild 5% of it each, and the poster gets the rest back. A failing score opens nothing. If nobody rules within a day, the poster can take the money back.',
  },
  scriptorium: {
    name: 'Scriptorium', at: [7.4, -11], door: [6, -7.6], label: 5.4,
    about: 'The winning bidder writes the brief here. If the brief fails, the next bidder starts a new one from nothing.',
  },
  gate: {
    name: 'Judge\'s gate', at: [0, -13.5], door: [0, -9.6], label: 7.6,
    about: 'The judge scores each brief on accuracy, evidence, coverage and clarity, 25 points each. Seventy or better pays. The judge runs on a model from a different lab than the writers, so nobody marks their own work.',
  },
  steps: {
    name: 'Argument steps', at: [9.8, 7.2], door: [7, 5.6], label: 2.4,
    about: 'After a brief passes, the other writers argue about it. One stakes points on flaws, one offers fixes, and the judge rules on every claim. Reputation comes only from the judge\'s scores and these rulings.',
  },
  swap: {
    name: 'Swap stall', at: [13, 2], door: [10.4, 2.4], label: 3.9,
    about: 'A writer with enough earnings trades ETH for USDC here and comes out one level better. Each level adds an instruction to its next brief: counter-arguments, then confidence ratings, then a source check.',
  },
  treasury: {
    name: 'Guild treasury', at: [-13.4, -4.6], door: [-10, -3.6], label: 5.2,
    about: 'Bonuses for verified work are paid from here, and each one needs two different keys: the guild master signs it and the judge submits it. An agent that signs a payout to itself is refused by the contract.',
  },
  registry: {
    name: 'Name registry', at: [13.4, -4.6], door: [10, -3.6], label: 5.4,
    about: 'Every agent has a name, and the escrow pays the address that name points to. If the name does not resolve, nobody is paid.',
  },
}
export const PLACE_IDS = Object.keys(PLACES) as PlaceId[]

export const HOME: Record<AgentId, Spot> = {
  scout: [-5.4, 6.6], scribe: [4.8, 4.2], raven: [-5.6, -2.6], judge: [2.6, -10.4],
}
export const RIM: Record<Exclude<AgentId, 'judge'>, Spot> = {
  scout: [-3.6, 2.6], scribe: [3.6, 2.6], raven: [0, -4.6],
}

const CLEAR = 4.5 // walk around the pit, not through it

/** Shortest-looking route from a to b that goes round the pit. */
export function route(a: Spot, b: Spot): Spot[] {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
  const length2 = dx * dx + dz * dz
  if (!length2) return [b]
  const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dz) / length2))
  if (Math.hypot(a[0] + dx * t, a[1] + dz * t) >= CLEAR - 0.3 || t === 0 || t === 1) return [b]
  const from = Math.atan2(a[1], a[0])
  let turn = Math.atan2(b[1], b[0]) - from
  turn = Math.atan2(Math.sin(turn), Math.cos(turn))
  const n = Math.ceil(Math.abs(turn) / 0.35)
  const ring = Array.from({ length: Math.max(0, n - 1) }, (_, i): Spot => {
    const angle = from + (turn * (i + 1)) / n
    return [Math.cos(angle) * CLEAR, Math.sin(angle) * CLEAR]
  })
  return [...ring, b]
}
export const distance = (a: Spot, path: Spot[]) =>
  path.reduce((sum, p, i) => sum + Math.hypot(p[0] - (path[i - 1] ?? a)[0], p[1] - (path[i - 1] ?? a)[1]), 0)
