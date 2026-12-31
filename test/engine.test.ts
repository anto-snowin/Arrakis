import { describe, expect, it } from 'vitest'
import { runJob, scoreRulings } from '../shared/engine'
import { scriptedServices } from '../shared/scripted'
import { auction, maxBid, newAgents, split } from '../shared/town'
import type { Claim, Job, JobEvent, Verdict } from '../shared/types'

const job: Job = { id: '0x01', topic: 'What limits desert solar farms?', budget: `${10n ** 15n}`, payer: 'guild', poster: null }
const verdict = (score: number): Verdict =>
  ({ score, criteria: { accuracy: 0, evidence: 0, coverage: 0, clarity: 0 }, reason: '', source: 'scripted' })

function setup(scores: number[]) {
  const events: JobEvent[] = []
  const services = scriptedServices(newAgents(), e => events.push(e))
  services.judge = async () => verdict(scores.shift() ?? 0)
  const kinds = () => events.flatMap(e => (e.type === 'tx' ? [e.tx.kind] : []))
  return { events, services, kinds, last: () => events.at(-1) }
}

describe('job engine', () => {
  it('gives the job to the cheapest bidder and pays on a pass', async () => {
    const t = setup([85])
    await runJob(job, t.services)
    const bids = t.events.find(e => e.type === 'bids')!.bids
    const awarded = t.events.filter(e => e.type === 'awarded')
    expect(awarded).toHaveLength(1)
    expect(awarded[0].agent).toBe(bids[0].agent)
    expect(t.kinds()[0]).toBe('settle')
    expect(t.services.agents[bids[0].agent].wins).toBe(1)
    expect(t.last()).toEqual({ type: 'done', outcome: 'paid' })
  })

  it('passes a failed job to the next bidder and pays only that one', async () => {
    const t = setup([69, 70])
    await runJob(job, t.services)
    const [first, second] = t.events.filter(e => e.type === 'awarded')
    expect(t.kinds().slice(0, 2)).toEqual(['reject', 'settle'])
    expect(t.services.agents[first.agent].earned).toBe('0')
    expect(BigInt(t.services.agents[second.agent].earned)).toBe(BigInt(second.price))
  })

  it('refunds the poster when every bidder fails', async () => {
    const t = setup([10, 20, 30])
    await runJob(job, t.services)
    expect(t.kinds()).toEqual(['reject', 'reject', 'reject', 'refund'])
    expect(t.last()).toEqual({ type: 'done', outcome: 'refunded' })
  })

  it('refunds instead of paying when the judge breaks', async () => {
    const t = setup([])
    t.services.judge = async () => { throw new Error('model unavailable') }
    await runJob(job, t.services)
    expect(t.kinds()).toEqual(['refund'])
  })

  it('keeps the payment when a later step breaks', async () => {
    const t = setup([90])
    t.services.review = async () => { throw new Error('nope') }
    t.services.bonus = async () => { throw new Error('nope') }
    await runJob(job, t.services)
    expect(t.kinds()).not.toContain('refund')
    expect(t.last()).toEqual({ type: 'done', outcome: 'paid' })
  })

  it('does not upgrade an agent when the swap is refused', async () => {
    const t = setup([90])
    const swap = t.services.swap
    t.services.swap = async (a, n) => { const r = await swap(a, n); return { ...r, tx: { ...r.tx, ok: false } } }
    await runJob(job, t.services)
    expect(Object.values(t.services.agents).every(a => a.level === 1)).toBe(true)
  })
})

describe('auction', () => {
  it('replays identically, sorts by price and always leaves room for fees', () => {
    for (let i = 0; i < 200; i++) {
      const budget = 10n ** 14n + BigInt(i) * 12345678901n
      const agents = newAgents()
      agents.scout.level = 1 + (i % 4); agents.raven.reputation = i * 3
      const bids = auction(`0x${i}`, budget, agents)
      expect(auction(`0x${i}`, budget, agents)).toEqual(bids)
      const prices = bids.map(b => BigInt(b.price))
      expect(prices[0] <= prices[1] && prices[1] <= prices[2]).toBe(true)
      for (const p of prices) {
        expect(p > 0n && p <= maxBid(budget)).toBe(true)
        const s = split(budget, p)
        expect(s.returned >= 0n && s.worker + s.judge + s.guild + s.returned === budget).toBe(true)
      }
    }
  })
})

describe('reputation', () => {
  const claims: Claim[] = [
    { id: 'c1', by: 'raven', kind: 'attack', text: '', stake: 10 },
    { id: 'c2', by: 'raven', kind: 'attack', text: '', stake: 6 },
    { id: 'c3', by: 'scribe', kind: 'fix', text: '', stake: 0 },
    { id: 'c4', by: 'raven', kind: 'attack', text: '', stake: 99 },
  ]
  it('moves points only for claims the judge ruled on', () => {
    const points = scoreRulings('scout', claims, [
      { claimId: 'c1', upheld: true, reason: '' },
      { claimId: 'c2', upheld: false, reason: '' },
      { claimId: 'c3', upheld: true, reason: '' },
      { claimId: 'unknown', upheld: true, reason: '' },
    ])
    expect(points).toEqual({ raven: 4, scout: -5, scribe: 5 })
  })
})
