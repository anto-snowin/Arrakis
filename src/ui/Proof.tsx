import { explorer, useTown } from '../store'
import { short, title } from '../text'
import { Ledger } from './SidePanel'

type How = 'Live' | 'Local chain' | 'Simulated' | 'Scripted' | 'Not set up'

/** Every claim the town makes, how real it is in this run, and where to check it. */
export function Proof() {
  const { status, ledger, online } = useTown()
  const { chain, escrow, treasury, writers, judge, names, quote } = status
  const onChain: How = chain === 'sepolia' ? 'Live' : chain === 'local' ? 'Local chain' : 'Simulated'
  const latest = (kind: string) => {
    const row = ledger.find(r => r.tx.kind === kind && r.tx.chain === 'sepolia' && r.tx.hash)
    return row && <a href={explorer('tx', row.tx.hash!)} target="_blank" rel="noreferrer">Latest {short(row.tx.hash!)}</a>
  }
  const contract = (address: string | null) => chain === 'sepolia' && address &&
    <a href={explorer('address', address)} target="_blank" rel="noreferrer">Contract {short(address)}</a>

  const rows: { claim: string; how: How; detail: string; links?: React.ReactNode[] }[] = [
    { claim: 'The budget is locked before any agent starts', how: onChain, links: [contract(escrow), latest('lock')],
      detail: chain === 'simulated' ? 'No chain is connected, so no money moves.' : 'The job waits for the lock transaction to confirm.' },
    { claim: 'One transaction pays writer, judge and guild', how: onChain, links: [latest('settle')],
      detail: 'The contract refuses any score under 70. It trusts the judge\'s key for the score, the writer and the bid.' },
    { claim: 'A rejected brief releases nothing', how: onChain, links: [latest('reject')], detail: 'The rejection is recorded and the budget stays put.' },
    { claim: 'The judge is not from the writers\' lab', how: writers.source === 'live' && judge.source === 'live' ? 'Live' : 'Scripted',
      detail: `Writers: ${writers.model ?? 'scripted text'}. Judge: ${judge.model ?? 'scripted scores'}.` },
    { claim: 'Payments go to the address behind each name', how: names.source === 'ens' && chain === 'sepolia' ? 'Live' : 'Not set up',
      detail: names.source === 'ens' ? `Names under ${names.parent}, resolved through ENS just before paying.` : 'No ENS name is configured for this town.' },
    { claim: 'Upgrade prices come from Uniswap v3', how: quote ? 'Live' : 'Not set up',
      detail: quote ? 'Read from the QuoterV2 contract on Sepolia.' : 'No quote available right now.' },
    { claim: 'Upgrades are real ETH to USDC swaps', how: chain === 'sepolia' ? 'Live' : 'Simulated', links: [latest('swap')],
      detail: chain === 'sepolia' ? 'Signed and paid for by the guild, on the agent\'s behalf.' : 'Uniswap is only used on Sepolia.' },
    { claim: 'A bonus needs two different keys', how: onChain, links: [contract(treasury), latest('bonus'), latest('refused')],
      detail: 'The guild master signs, the judge submits. The server holds both keys, so this guards against one leaking, not against the operator.' },
    { claim: 'Agents compete on price', how: 'Simulated', detail: 'Bids come from a formula on level and reputation, with a random part per job. No model chooses them.' },
  ]
  return <>
    <h2>Proof</h2>
    <p>What is real in this town right now, claim by claim.</p>
    {online === false && <p className="error">The server cannot be reached, so your browser is running a scripted town.</p>}
    <ul className="proof">{rows.map(r => (
      <li key={r.claim}>
        <h3>{r.claim}</h3><span className="how" data-how={r.how}>{r.how}</span>
        <p>{r.detail}</p>
        {r.links?.some(Boolean) && <p className="links">{r.links.filter(Boolean).map((l, i) => <span key={i}>{l}</span>)}</p>}
      </li>
    ))}</ul>
    <h3>{title('ledger')}</h3>
    <Ledger empty="No transactions yet. Post a job to see some." />
  </>
}
