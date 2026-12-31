import type { ReactNode } from 'react'
import { formatUnits } from 'viem/utils'

export const title = (s: string) => s[0].toUpperCase() + s.slice(1)
const trim = (s: string, digits: number) => {
  const n = Number(s)
  return n === 0 ? '0' : n.toLocaleString('en', { maximumSignificantDigits: digits })
}
export const eth = (wei: string | bigint) => `${trim(formatUnits(BigInt(wei), 18), 3)} ETH`
export const usdc = (units: string | bigint) => `${trim(formatUnits(BigInt(units), 6), 4)} USDC`
export const short = (hex: string) => `${hex.slice(0, 6)}…${hex.slice(-4)}`

/** Bold, code and https links. Everything else stays text, so model output can never inject markup. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
    if (link) return <a key={i} href={link[2]} target="_blank" rel="noreferrer nofollow">{link[1]}</a>
    return part
  })
}

/** The small part of Markdown that briefs use. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: ReactNode[] = []
  const flush = () => { if (list.length) { blocks.push(<ul key={blocks.length}>{list}</ul>); list = [] } }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const item = line.match(/^(?:[-*]|\d+\.)\s+(.*)/)
    if (item) { list.push(<li key={list.length}>{inline(item[1])}</li>); continue }
    flush()
    const heading = line.match(/^#{1,6}\s+(.*)/)
    if (heading) blocks.push(<h4 key={blocks.length}>{inline(heading[1])}</h4>)
    else if (line) blocks.push(<p key={blocks.length}>{inline(line)}</p>)
  }
  flush()
  return <div className="prose">{blocks}</div>
}
