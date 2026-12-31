import { useId } from 'react'
import type { Line } from '../lib/engine'

const at = (r: number, deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return [50 + r * Math.cos(a), 50 + r * Math.sin(a)] }
const arc = (r: number, a: number, b: number) => { const [x, y] = at(r, a), [u, v] = at(r, b); return `M${x} ${y}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${u} ${v}` }

/** The day as a ring: one segment for each objective, filled as it is done. */
export function DayRing({ lines, pct }: { lines: Line[]; pct: number | null }) {
  const n = lines.length
  const step = 360 / Math.max(1, n), gap = n > 1 ? Math.min(5, step * 0.28) : 0.01
  return (
    <svg viewBox="0 0 100 100" className={pct === 100 ? 'ring full' : 'ring'} aria-hidden>
      {n ? lines.map((l, i) => <path key={l.id} d={arc(44, i * step + gap / 2, (i + 1) * step - gap / 2)} className={l.done ? 'on' : ''} />)
        : <circle cx="50" cy="50" r="44" />}
      <text x="50" y="50" dy=".33em" textAnchor="middle">{pct ?? 0}<tspan className="pc">%</tspan></text>
    </svg>
  )
}

const METAL = [
  ['#f0c39a', '#b87443', '#7a4521', '#d79a69', '#5d3216'],
  ['#ffffff', '#a4abb3', '#646b74', '#c3c9cf', '#30353b'],
  ['#fff0bd', '#d3a848', '#8f6a1e', '#efcf7c', '#654810'],
  ['#ffffff', '#8fa9bb', '#486274', '#b9cfdd', '#1f3441'],
]
/**
 * Medals are struck coins of the same sun: on the horizon for Bronze, clear of it by Silver, high for Gold,
 * and ringed with stars for Platinum. Drawn from scratch for DAILY.
 */
export function MedalCoin({ level, size = 64, locked = false }: { level: number; size?: number; locked?: boolean }) {
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const [hi, mid, lo, face, ink] = METAL[level]
  const sunY = [63, 54, 50, 50][level]
  const rays = [7, 9, 12, 16][level]
  const horizon = level < 2
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={locked ? 'coin locked' : 'coin'} role="img" aria-label={`${['Bronze', 'Silver', 'Gold', 'Platinum'][level]} medal${locked ? ', not reached yet' : ''}`}>
      <defs>
        <linearGradient id={id + 'a'} x1="0" y1="0" x2="1" y2="1"><stop stopColor={hi} /><stop offset=".35" stopColor={mid} /><stop offset=".6" stopColor={lo} /><stop offset=".8" stopColor={face} /><stop offset="1" stopColor={lo} /></linearGradient>
        <linearGradient id={id + 'b'} x1="1" y1="1" x2="0" y2="0"><stop stopColor={mid} /><stop offset=".55" stopColor={lo} /><stop offset="1" stopColor={ink} /></linearGradient>
        <linearGradient id={id + 'c'} x1="0" y1="0" x2="0" y2="1"><stop stopColor={hi} /><stop offset="1" stopColor={face} /></linearGradient>
        <clipPath id={id + 'd'}><path d={horizon ? 'M12 12H88V63H12Z' : 'M0 0H100V100H0Z'} /></clipPath>
      </defs>
      <circle cx="50" cy="50" r="48" fill={`url(#${id}a)`} />
      <circle cx="50" cy="50" r="45.5" fill="none" stroke={ink} strokeOpacity=".55" strokeWidth="3" strokeDasharray="1.1 1.28" />
      <circle cx="50" cy="50" r="41" fill={`url(#${id}b)`} stroke={ink} strokeOpacity=".5" strokeWidth=".8" />
      <circle cx="50" cy="50" r="37.5" fill="none" stroke={hi} strokeOpacity=".7" strokeWidth=".7" />
      <g clipPath={`url(#${id}d)`}>
        {Array.from({ length: rays }, (_, i) => {
          const a = horizon ? -90 + (180 / (rays - 1)) * i : (360 / rays) * i
          const long = level === 3 && i % 2 ? 24 : horizon ? 27 : 27.5
          return <path key={i} d="M-1.7 0L0 -1L1.7 0L0 1Z" transform={`translate(50 ${sunY}) rotate(${a}) translate(0 ${-(16 + long) / 2}) scale(1 ${(long - 16) / 2})`} fill={`url(#${id}c)`} stroke={ink} strokeOpacity=".45" strokeWidth=".25" />
        })}
        <circle cx="50" cy={sunY} r="12.5" fill={`url(#${id}c)`} stroke={ink} strokeOpacity=".6" strokeWidth=".9" />
      </g>
      {horizon && [0, 1, 2].map(i => <path key={i} d={`M${24 + i * 6} ${64.5 + i * 5.5}H${76 - i * 6}`} stroke={i ? ink : hi} strokeOpacity={i ? 0.5 : 0.95} strokeWidth="1.8" strokeLinecap="round" />)}
      {level === 3 && Array.from({ length: 12 }, (_, i) => { const [x, y] = at(33, i * 30 + 15); return <circle key={i} cx={x} cy={y} r="1.3" fill={hi} stroke={ink} strokeOpacity=".4" strokeWidth=".3" /> })}
      <path d="M17 32A38 38 0 0 1 50 11" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
export const Wordmark = () => <span className="wordmark">DAILY<i>.</i></span>
