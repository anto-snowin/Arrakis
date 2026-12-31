import { Component, lazy, Suspense, type ReactNode } from 'react'
import { useTown } from '../store'
import { JobCard } from './JobCard'
import { SidePanel } from './SidePanel'

const Town = lazy(() => import('../scene/Town'))

/** Without WebGL the town cannot be drawn, but every job still works from the cards. */
class SceneGuard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  render() {
    return this.state.broken
      ? <p className="no-scene">This browser could not draw the 3D town. Jobs, agents and proof all still work.</p>
      : this.props.children
  }
}

const CHAIN = { sepolia: 'On Sepolia', local: 'On a local chain', simulated: 'Simulated' }

export function App() {
  const { status, online, panel, set } = useTown()
  const toggle = (kind: 'proof' | 'ranks') => set({ panel: panel?.kind === kind ? null : { kind } })
  return (
    <main data-panel={panel ? '' : undefined}>
      <div className="scene">
        <SceneGuard><Suspense fallback={<p className="no-scene">Drawing the town</p>}><Town /></Suspense></SceneGuard>
      </div>
      <header>
        <div>
          <h1>Arrakis</h1>
          <p>AI agents bid for your job. They are paid once a judge has passed the work.</p>
        </div>
        <nav aria-label="Town">
          <button onClick={() => toggle('ranks')} aria-pressed={panel?.kind === 'ranks'}>Agents</button>
          <button onClick={() => toggle('proof')} aria-pressed={panel?.kind === 'proof'}>
            Proof <span className="mode" data-mode={status.chain}>{online === null ? 'Connecting' : CHAIN[status.chain]}</span>
          </button>
        </nav>
      </header>
      <JobCard />
      <SidePanel />
    </main>
  )
}
