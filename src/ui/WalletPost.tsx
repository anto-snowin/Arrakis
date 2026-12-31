import '@rainbow-me/rainbowkit/styles.css'
import { ConnectButton, connectorsForWallets, getDefaultConfig, lightTheme, RainbowKitProvider } from '@rainbow-me/rainbowkit'
import { injectedWallet } from '@rainbow-me/rainbowkit/wallets'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { parseEther } from 'viem'
import { createConfig, http, useAccount, useConfig, useSwitchChain, WagmiProvider } from 'wagmi'
import { waitForTransactionReceipt, writeContract } from 'wagmi/actions'
import { sepolia } from 'wagmi/chains'
import { escrowAbi, hashText } from '../../shared/abi'
import type { Hex } from '../../shared/types'
import { postJob } from '../director'
import { useTown } from '../store'

const projectId = import.meta.env.VITE_REOWN_PROJECT_ID as string | undefined
// WalletConnect needs a Reown project id. Without one, browser wallets still work.
const config = projectId
  ? getDefaultConfig({ appName: 'Arrakis', projectId, chains: [sepolia] })
  : createConfig({
      chains: [sepolia], transports: { [sepolia.id]: http() },
      connectors: connectorsForWallets([{ groupName: 'Browser', wallets: [injectedWallet] }], { appName: 'Arrakis', projectId: 'none' }),
    })
const queries = new QueryClient()
const theme = lightTheme({ accentColor: '#2a5bd0', borderRadius: 'small' })

/** A locked budget whose job did not reach the server, kept so it can be sent again instead of paid twice. */
const PENDING = 'arrakis.pending'
interface Pending { id: Hex; topic: string; hash: Hex }
const readPending = (): Pending | null => { try { return JSON.parse(localStorage.getItem(PENDING) ?? 'null') } catch { return null } }

interface Props { topic: string; ready: boolean; onError(message: string): void }

function Form({ topic, ready, onError }: Props) {
  const { isConnected, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const wagmi = useConfig()
  const escrow = useTown(s => s.status.escrow)
  const [budget, setBudget] = useState('0.001')
  const [step, setStep] = useState('')
  const [pending, setPending] = useState(readPending)

  const deliver = async (p: Pending) => {
    setStep('Waiting for the lock to confirm')
    const receipt = await waitForTransactionReceipt(wagmi, { hash: p.hash, chainId: sepolia.id })
    const clear = () => { localStorage.removeItem(PENDING); setPending(null) }
    if (receipt.status !== 'success') { clear(); throw new Error('The lock transaction failed. Nothing was taken except gas.') }
    setStep('Handing the job to the town')
    await postJob(p.topic, p.id)
    clear()
  }
  const run = async (work: () => Promise<void>) => {
    onError('')
    try { await work() } catch (e) {
      const { shortMessage, message } = e as Error & { shortMessage?: string }
      onError(shortMessage ?? message)
    }
    setStep('')
  }
  const lock = () => run(async () => {
    if (!ready) throw new Error('Write a question of at least a few words.')
    let value: bigint
    try { value = parseEther(budget) } catch { throw new Error('Enter the budget as a number, such as 0.001.') }
    if (value < parseEther('0.0001')) throw new Error('The smallest budget is 0.0001 ETH.')
    if (chainId !== sepolia.id) await switchChainAsync({ chainId: sepolia.id })
    const id = `0x${[...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('')}` as Hex
    setStep('Confirm in your wallet')
    const hash = await writeContract(wagmi, {
      address: escrow!, abi: escrowAbi, functionName: 'postJob', args: [id, hashText(topic)], value, chainId: sepolia.id,
    })
    const p = { id, topic, hash }
    localStorage.setItem(PENDING, JSON.stringify(p)); setPending(p)
    await deliver(p)
  })

  return (
    <div className="wallet">
      <ConnectButton showBalance={false} chainStatus="none" />
      {pending && !step && (
        <div className="pending">
          <p>You already locked a budget for “{pending.topic}”, and it has not reached the town yet.</p>
          <button type="button" className="primary" onClick={() => run(() => deliver(pending))}>Send it again</button>
          <button type="button" className="link" onClick={() => { localStorage.removeItem(PENDING); setPending(null) }}>Forget it</button>
        </div>
      )}
      {isConnected && !(pending && !step) && <>
        <label htmlFor="budget">Budget in Sepolia ETH</label>
        <input id="budget" inputMode="decimal" value={budget} onChange={e => setBudget(e.target.value)} />
        <button type="button" className="primary" disabled={Boolean(step)} onClick={lock}>{step || 'Lock budget and post'}</button>
        <p className="hint">Whatever the winning bid leaves over comes back to you. If nobody rules within a day, you can reclaim it all.</p>
      </>}
    </div>
  )
}

export default function WalletPost(props: Props) {
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queries}>
        <RainbowKitProvider theme={theme}><Form {...props} /></RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  )
}
