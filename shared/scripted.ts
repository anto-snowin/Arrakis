import type { Services } from './engine'
import { seeded, UPGRADES } from './town'
import { CRITERIA, type AgentId, type AgentState, type Brief, type Claim, type Job, type Tx, type Verdict, type WriterId } from './types'

/** Stand-ins used when no model or chain is available. They never claim to be more than that. */

export function scriptedBrief(agent: WriterId, level: number, job: Job): Brief {
  const extras = UPGRADES.slice(1, level).map(u => `- Level upgrade in use: ${u}`)
  return {
    source: 'scripted',
    title: `Sample brief by ${agent}`,
    body: [
      'This is placeholder text. No model was called, so nothing below is research.',
      '', '## Question', job.topic,
      '', '## What a live brief contains',
      '- A direct answer in the first paragraph',
      '- The three or four findings that support it, each with a source',
      '- What is uncertain, and what would change the answer',
      ...extras,
    ].join('\n'),
  }
}

export function scriptedVerdict(agent: WriterId, level: number, job: Job): Verdict {
  const random = seeded(`${job.id}${agent}verdict`)
  const target = Math.min(97, 52 + level * 5 + Math.floor(random() * 31))
  const criteria = Object.fromEntries(CRITERIA.map((c, i) =>
    [c, Math.floor(target / 4) + (i < target % 4 ? 1 : 0)])) as Verdict['criteria']
  return {
    score: target, criteria, source: 'scripted',
    reason: 'Scripted score, drawn from the job number and the agent\'s level. No model read this brief.',
  }
}

export function scriptedReview(agent: WriterId, kind: Claim['kind']): Omit<Claim, 'id'>[] {
  return kind === 'attack'
    ? [
        { by: agent, kind, stake: 10, text: 'The main finding has no source behind it.' },
        { by: agent, kind, stake: 5, text: 'The opening paragraph does not answer the question.' },
      ]
    : [{ by: agent, kind, stake: 0, text: 'Add a line on what evidence would change the conclusion.' }]
}

export function scriptedRulings(job: Job, claims: Claim[]) {
  const random = seeded(`${job.id}rulings`)
  return claims.map(c => {
    const upheld = random() > 0.45
    return { claimId: c.id, upheld, reason: upheld ? 'Upheld (scripted ruling).' : 'Dismissed (scripted ruling).' }
  })
}

const LINES: Record<AgentId, string[]> = {
  scout: ['I know where to look.', 'Quick and tidy. Watch.', 'Back in a moment.'],
  scribe: ['Structure first, then words.', 'I will need more ink.', 'Slow is fine if it passes.'],
  raven: ['Someone always overclaims.', 'I would check that twice.', 'Let us see if it holds.'],
  judge: ['Bring me the work, not the pitch.', 'Seventy or better.', 'I read all of it.'],
}
export function scriptedLine(agent: AgentId, situation: string) {
  const lines = LINES[agent]
  return lines[Math.floor(seeded(agent + situation)() * lines.length)]
}

export const simulatedTx = (kind: Tx['kind'], note: string, ok = true): Tx =>
  ({ kind, chain: 'simulated', hash: null, ok, note })

export function scriptedServices(agents: Record<AgentId, AgentState>, emit: Services['emit']): Services {
  return {
    agents, emit,
    write: async (agent, job) => scriptedBrief(agent, agents[agent].level, job),
    judge: async (agent, job) => scriptedVerdict(agent, agents[agent].level, job),
    review: async (agent, kind) => ({ claims: scriptedReview(agent, kind), source: 'scripted' }),
    rule: async (job, _brief, claims) => ({ rulings: scriptedRulings(job, claims), source: 'scripted' }),
    speak: async (agent, situation) => ({ text: scriptedLine(agent, situation), source: 'scripted' }),
    reject: async () => simulatedTx('reject', 'Score too low, nothing released'),
    settle: async () => ({ tx: simulatedTx('settle', 'Worker, judge and guild paid'), address: null }),
    refund: async () => simulatedTx('refund', 'Budget returned to the poster'),
    bonus: async (_job, agent) => simulatedTx('bonus', `USDC bonus for ${agent}: master signed, judge submitted`),
    swap: async () => ({ tx: simulatedTx('swap', 'ETH to USDC for an upgrade'), usdcOut: null }),
  }
}
