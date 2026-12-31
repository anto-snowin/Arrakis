import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { AgentId } from '../../shared/types'
import { isHurrying, WALK_SPEED } from '../director'
import { route, type Spot } from '../places'
import { positions, useTown } from '../store'
import { title } from '../text'
import { Box, C, Dome, Drum } from './sketch'

const ROBE: Record<AgentId, string> = { scout: C.cobalt, scribe: C.saffron, raven: C.dark, judge: C.madder }
const SKIN = '#c98a5e'

function Figure({ id }: { id: AgentId }) {
  const robe = ROBE[id]
  return (
    <group>
      <Drum r={0.5} top={0.24} h={1.15} color={robe} />
      <Drum r={0.24} h={0.42} color={SKIN} at={[0, 1.12, 0]} />
      {[-0.09, 0.09].map(x => <Box key={x} size={[0.05, 0.09, 0.03]} color={C.dark} at={[x, 1.3, 0.23]} shadow={false} />)}
      {id === 'scout' && <>
        <Dome r={0.33} color={C.plaster} at={[0, 1.42, 0]} />
        <Drum r={0.3} h={0.16} color={C.clay} at={[0, 1.02, 0]} />
        <Box size={[0.16, 0.6, 0.06]} color={C.clay} at={[0.16, 0.5, -0.36]} turn={[0.25, 0, 0]} />
      </>}
      {id === 'scribe' && <>
        <Drum r={0.36} top={0.3} h={0.24} color={C.madder} at={[0, 1.46, 0]} />
        <Drum r={0.13} h={0.85} sides={10} color={C.plaster} at={[0.4, 0.75, -0.3]} turn={[0, 0, Math.PI / 3]} />
      </>}
      {id === 'raven' && <>
        <Dome r={0.36} color={C.dark} at={[0, 1.34, -0.03]} squash={1.35} />
        <Drum r={0.11} top={0.01} h={0.42} sides={8} color={C.saffron} at={[0, 1.24, 0.2]} turn={[Math.PI / 2 + 0.2, 0, 0]} />
      </>}
      {id === 'judge' && <>
        <Drum r={0.33} top={0.4} h={0.62} sides={20} color={C.plaster} at={[0, 1.5, 0]} />
        <Drum r={0.42} h={0.1} color={C.saffron} at={[0, 0.98, 0]} />
        <Drum r={0.035} h={1.9} sides={6} color={C.wood} at={[0.6, 0, 0.12]} />
        <Dome r={0.12} color={C.saffron} at={[0.6, 1.9, 0.12]} />
      </>}
    </group>
  )
}

export function Agent({ id }: { id: AgentId }) {
  const walker = useTown(s => s.walkers[id])
  const bubble = useTown(s => s.bubbles[id])
  const level = useTown(s => s.status.agents[id].level)
  const chosen = useTown(s => s.panel?.kind === 'agent' && s.panel.id === id)
  const set = useTown(s => s.set)
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const stride = useRef(0)
  const path = useMemo<{ left: Spot[] }>(() => ({ left: route(positions[id], walker.goal) }), [id, walker.goal])

  useFrame((_, frame) => {
    if (!group.current || !body.current) return
    const at = positions[id]
    let step = Math.min(frame, 0.1) * WALK_SPEED * (isHurrying() ? 12 : 1)
    while (path.left.length && step > 0) {
      const [x, z] = path.left[0]
      const [dx, dz] = [x - at[0], z - at[1]]
      const left = Math.hypot(dx, dz)
      if (left > 0.01) {
        const face = Math.atan2(dx, dz)
        const turn = Math.atan2(Math.sin(face - group.current.rotation.y), Math.cos(face - group.current.rotation.y))
        group.current.rotation.y += turn * Math.min(1, frame * 12)
      }
      if (left <= step) { at[0] = x; at[1] = z; path.left.shift(); step -= left; continue }
      at[0] += (dx / left) * step; at[1] += (dz / left) * step
      step = 0
    }
    group.current.position.set(at[0], 0, at[1])
    const walking = path.left.length > 0
    stride.current = walking ? stride.current + frame * 13 : 0
    body.current.position.y = walking ? Math.abs(Math.sin(stride.current)) * 0.16 : 0
    body.current.rotation.z = walking ? Math.sin(stride.current) * 0.09 : 0
    if (!walking) {
      // Face the visitor when standing still.
      const turn = Math.atan2(Math.sin(-group.current.rotation.y), Math.cos(-group.current.rotation.y))
      group.current.rotation.y += turn * Math.min(1, frame * 4)
    }
  })

  return (
    <group ref={group} position={[positions[id][0], 0, positions[id][1]]}
      onClick={e => { e.stopPropagation(); set({ panel: { kind: 'agent', id } }) }}
      onPointerOver={e => { e.stopPropagation(); document.body.style.cursor = 'pointer' }}
      onPointerOut={() => { document.body.style.cursor = '' }}>
      <group ref={body} scale={1.15}>
        <Figure id={id} />
        {walker.carry && <Box size={[0.52, 0.66, 0.04]} color="#ffffff" at={[0, 0.5, 0.5]} turn={[-0.25, 0, 0]} />}
      </group>
      {/* zero-size anchor above the head; the bubble grows upwards from the name */}
      <Html position={[0, 2.75, 0]} center zIndexRange={bubble ? [39, 31] : [30, 20]} style={{ pointerEvents: 'none' }}>
        <div className="tag-anchor">
          {bubble && <p className="bubble" key={bubble.key}>{bubble.text}{bubble.note && <small>{bubble.note}</small>}</p>}
          <button className="agent-tag" data-on={chosen || undefined} onClick={() => set({ panel: { kind: 'agent', id } })}>
            {title(id)}{id !== 'judge' && <span> level {level}</span>}
          </button>
        </div>
      </Html>
    </group>
  )
}
