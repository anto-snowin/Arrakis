import type { PlaceId } from '../places'
import { Arch, Awning, Box, C, Dome, Drum, INK } from './sketch'
import { Line } from '@react-three/drei'

/** Slit windows on the front of a wall. */
const Slits = ({ xs, y, z, h = 0.7 }: { xs: number[]; y: number; z: number; h?: number }) =>
  <>{xs.map(x => <Arch key={x} w={0.28} h={h} at={[x, y, z]} depth={0.06} />)}</>

const Merlons = ({ w, y, z = 0, n, color }: { w: number; y: number; z?: number; n: number; color: string }) =>
  <>{Array.from({ length: n }, (_, i) => <Box key={i} size={[w / n * 0.55, 0.38, 0.34]} color={color} at={[-w / 2 + (w * (i + 0.5)) / n, y, z]} />)}</>

function Pit() {
  return (
    <group>
      <Drum r={3.5} top={3.5} h={0.14} sides={36} color={C.plaster} />
      <Drum r={2.8} top={2.8} h={0.2} sides={36} color={C.clay} />
      <Drum r={2.05} top={2.05} h={0.26} sides={36} color={C.madder} />
      <Drum r={0.62} top={0.5} h={0.75} sides={8} color={C.plaster} at={[0, 0.2, 0]} />
      <Drum r={0.09} h={1.5} sides={6} color={C.wood} at={[0, 0.9, 0]} />
      {/* the auction bell */}
      <Drum r={0.42} top={0.16} h={0.52} color={C.saffron} at={[0, 1.7, 0]} />
      <Drum r={0.1} h={0.14} color={C.saffron} at={[0, 2.22, 0]} />
    </group>
  )
}

function Board() {
  const notes: [number, number, string, number][] = [
    [-1, 2.2, C.plaster, 0.05], [-0.1, 2.35, C.saffron, -0.07], [0.85, 2.15, C.plaster, 0.04],
    [-0.75, 1.35, C.teal, -0.05], [0.25, 1.42, C.plaster, 0.06], [1.05, 1.32, C.clay, -0.04],
  ]
  return (
    <group>
      <Box size={[0.2, 3.3, 0.2]} color={C.wood} at={[-1.7, 0, 0]} />
      <Box size={[0.2, 3.3, 0.2]} color={C.wood} at={[1.7, 0, 0]} />
      <Box size={[3.2, 2.1, 0.12]} color={C.wood} at={[0, 1, 0]} />
      {notes.map(([x, y, color, tilt], i) =>
        <Box key={i} size={[0.66, 0.68, 0.03]} color={color} at={[x, y - 0.2, 0.09]} turn={[0, 0, tilt]} shadow={false} />)}
      <Awning w={4} d={1} drop={0.35} colors={[C.cobalt, C.plaster]} at={[0, 3.35, -0.1]} />
    </group>
  )
}

function Vault() {
  return (
    <group>
      <Box size={[5, 3, 3.6]} color={C.plaster} />
      <Box size={[5.4, 0.3, 4]} color={C.clay} at={[0, 3, 0]} />
      <Dome r={1.75} color={C.cobalt} at={[0, 3.3, 0]} squash={0.95} />
      <Drum r={0.12} top={0.02} h={0.7} sides={6} color={C.saffron} at={[0, 4.9, 0]} />
      {/* round vault door */}
      <Drum r={1.12} h={0.16} sides={24} color={C.saffron} at={[0, 1.35, 1.8]} turn={[Math.PI / 2, 0, 0]} />
      <Drum r={0.78} h={0.24} sides={24} color={C.dark} at={[0, 1.35, 1.8]} turn={[Math.PI / 2, 0, 0]} />
      {[0, 1, 2].map(i => <Box key={i} size={[1.3, 0.1, 0.1]} color={C.saffron} at={[0, 1.35, 2.1]} turn={[0, 0, (i * Math.PI) / 3]} />)}
      <Slits xs={[-1.95, 1.95]} y={1.3} z={1.8} />
    </group>
  )
}

function Scriptorium() {
  return (
    <group>
      <Box size={[4.6, 2.7, 3.4]} color={C.clay} />
      <Box size={[2.7, 1.8, 2.5]} color={C.plaster} at={[-0.7, 2.7, -0.2]} />
      <Merlons w={2.6} n={4} y={4.5} z={0.85} color={C.plaster} />
      <Arch w={1} h={1.9} at={[-1, 0, 1.68]} />
      <Slits xs={[-1.4, -0.7, 0]} y={3.1} z={1.04} h={0.85} />
      <Awning w={2} d={1.3} colors={[C.saffron, C.plaster]} at={[1.1, 2.3, 1.7]} />
      {/* desk with a pile of paper */}
      <Box size={[1.2, 0.7, 0.55]} color={C.wood} at={[1.1, 0, 2.15]} />
      <Box size={[0.5, 0.22, 0.38]} color={C.plaster} at={[0.95, 0.7, 2.15]} turn={[0, 0.2, 0]} />
      {/* rolled scrolls on the roof ledge */}
      {[0, 1, 2].map(i => <Drum key={i} r={0.15} h={1} sides={10} color={C.plaster} at={[1.35 + i * 0.32, 2.86, 0.4]} turn={[Math.PI / 2, 0, 0]} />)}
    </group>
  )
}

function Gate() {
  return (
    <group>
      {[-1, 1].map(s => (
        <group key={s} position={[s * 2.45, 0, 0]}>
          <Drum r={1.15} top={0.88} h={5.4} sides={4} color={C.madder} turn={[0, Math.PI / 4, 0]} />
          <Box size={[1.6, 0.3, 1.6]} color={C.plaster} at={[0, 5.4, 0]} />
          <Dome r={0.62} color={C.saffron} at={[0, 5.7, 0]} squash={1.2} />
          <Slits xs={[0]} y={3.3} z={0.72} h={0.95} />
        </group>
      ))}
      <Box size={[3.6, 1.5, 1.1]} color={C.madder} at={[0, 3.5, 0]} />
      <Arch w={2.7} h={3.5} at={[0, 0, 0.35]} depth={0.1} />
      <Box size={[4, 0.26, 1.4]} color={C.plaster} at={[0, 5, 0]} />
      {/* scales */}
      <Drum r={0.07} h={1.35} sides={6} color={C.saffron} at={[0, 5.26, 0]} />
      <Box size={[1.9, 0.09, 0.09]} color={C.saffron} at={[0, 6.45, 0]} />
      {[-1, 1].map(s => (
        <group key={s} position={[s * 0.88, 0, 0]}>
          <Line points={[[0, 6.45, 0], [-0.3, 5.86, 0], [0.3, 5.86, 0], [0, 6.45, 0]]} color={INK} lineWidth={1.4} raycast={() => null} />
          <Drum r={0.16} top={0.36} h={0.14} color={C.saffron} at={[0, 5.74, 0]} />
        </group>
      ))}
      <Box size={[3.4, 0.16, 1.2]} color={C.plaster} at={[0, 0, 1.2]} />
    </group>
  )
}

function Steps() {
  return (
    <group rotation={[0, -Math.PI * 0.77, 0]}>
      {[0, 1, 2].map(i => <Box key={i} size={[5 - i * 0.2, 0.5 * (i + 1), 0.8]} color={i % 2 ? C.clay : C.plaster} at={[0, 0, -i * 0.8]} />)}
      <Box size={[0.5, 1.5, 0.5]} color={C.cobalt} at={[-2.6, 0, 0.7]} />
      <Box size={[0.5, 1.5, 0.5]} color={C.cobalt} at={[2.6, 0, 0.7]} />
    </group>
  )
}

function Swap() {
  return (
    <group>
      <Box size={[3.6, 2.8, 2]} color={C.teal} at={[0, 0, -0.6]} />
      <Merlons w={3.5} n={5} y={2.8} z={0.2} color={C.teal} />
      <Arch w={2.2} h={2} at={[0, 0.7, 0.36]} depth={0.08} />
      <Box size={[3.4, 0.95, 0.7]} color={C.wood} at={[0, 0, 0.85]} />
      <Awning w={3.9} d={1.7} drop={0.5} colors={[C.madder, C.plaster]} at={[0, 2.75, 0.4]} />
      {/* the two piles being traded */}
      {[0, 1, 2].map(i => <Drum key={i} r={0.2} h={0.1} color={C.saffron} at={[-0.8, 0.95 + i * 0.11, 0.9]} />)}
      {[0, 1, 2, 3].map(i => <Drum key={i} r={0.2} h={0.1} color={C.cobalt} at={[0.8, 0.95 + i * 0.11, 0.9]} />)}
    </group>
  )
}

function Treasury() {
  return (
    <group>
      <Drum r={2.3} top={1.95} h={3.1} sides={24} color={C.plaster} />
      <Drum r={2.15} h={0.26} sides={24} color={C.clay} at={[0, 3.1, 0]} />
      <Dome r={1.6} color={C.saffron} at={[0, 3.36, 0]} />
      <Arch w={1.15} h={2} at={[0, 0, 2.18]} />
      {/* two locks, two keys */}
      {[-1, 1].map(s => <Box key={s} size={[0.34, 0.44, 0.14]} color={s < 0 ? C.madder : C.cobalt} at={[s * 0.24, 0.85, 2.3]} />)}
    </group>
  )
}

function Registry() {
  return (
    <group>
      <Box size={[3.4, 2.2, 3]} color={C.plaster} />
      <Box size={[2.2, 2.1, 2]} color={C.cobalt} at={[0, 2.2, -0.2]} />
      <Box size={[2.5, 0.24, 2.3]} color={C.plaster} at={[0, 4.3, -0.2]} />
      <Arch w={1} h={1.75} at={[0, 0, 1.48]} />
      {[-1.15, 1.15].map(x => <Slits key={x} xs={[x]} y={0.8} z={1.48} />)}
      {/* name plates */}
      {[0, 1, 2, 3].map(i => <Box key={i} size={[0.78, 0.34, 0.06]} color={[C.saffron, C.plaster, C.clay, C.teal][i]} at={[i % 2 ? 0.46 : -0.46, 2.75 + (i > 1 ? 0.6 : 0), 0.83]} />)}
    </group>
  )
}

export const BUILDINGS: Record<PlaceId, () => React.JSX.Element> = {
  pit: Pit, board: Board, vault: Vault, scriptorium: Scriptorium, gate: Gate,
  steps: Steps, swap: Swap, treasury: Treasury, registry: Registry,
}
