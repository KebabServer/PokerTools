import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { cardText } from './cards.ts'
import { FlopPicker } from './FlopPicker.tsx'
import { PlayingCard } from './PlayingCard.tsx'
import { parseFlopReport, type FlopReport } from './flopReport.ts'
import { flopReportLines, type FlopReportLine } from './flopReportCatalog.ts'
import type { FlopEquityResult, FlopEquitySide } from './flopRangeEquity.ts'
import type { FlopEquityMessage } from './flopRangeEquity.worker.ts'
import { preflopCombos, type PreflopPreset } from './preflop.ts'
import {
  alternativeFlopRanges, findFlopReportBoard, flopStudySpot, preflopFlopRanges,
  type FlopRanges, type FlopStudySpot,
} from './preflopFlop.ts'
import { readStudyFile } from './studyFiles.ts'
import './preflop-flop-study.css'

const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })

function BoardFrequencies({ spot, board }: { spot: FlopStudySpot; board: number[] }) {
  const [line, setLine] = useState<FlopReportLine>('cbet')
  const [loaded, setLoaded] = useState<{ path: string; report: FlopReport | null }>()
  const [attempt, retry] = useState(0)
  const matchup = spot.matchup
  const path = matchup ? `flop-reports/${spot.groupId}-${matchup.id}-${line}.csv` : null
  const report = loaded?.path === path ? loaded?.report : undefined
  const selected = useMemo(() => report ? findFlopReportBoard(report, board) : null, [report, board])
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    void readStudyFile(path, controller.signal).then(contents => {
      if (!controller.signal.aborted) setLoaded({ path, report: parseFlopReport(contents) })
    }).catch(() => {
      if (!controller.signal.aborted) setLoaded({ path, report: null })
    })
    return () => controller.abort()
  }, [path, attempt])

  return <section className="preflop-flop-frequencies" aria-label="Flop report frequencies">
    <div className="preflop-flop-controls">
      <h3>Flop report frequencies</h3>
      {matchup && <label>Line
        <select aria-label="Line" value={line} onChange={e => setLine(e.target.value as FlopReportLine)}>
          {matchup.lines.map(item => <option value={item} key={item}>{flopReportLines[item]}</option>)}
        </select>
      </label>}
    </div>
    {!path ? <p role="status">There is no flop report for this matchup.</p>
      : report === undefined ? <p role="status">Loading flop report…</p>
        : report === null ? <div className="preflop-flop-controls">
          <p role="alert">Couldn’t load the flop report.</p>
          <button type="button" className="button" onClick={() => { setLoaded(undefined); retry(n => n + 1) }}>Retry report</button>
        </div>
          : selected ? <>
            <div className="preflop-flop-bar" aria-hidden="true">
              {report.actions.map((action, index) => <span key={action.label} style={{
                backgroundColor: action.color, flexGrow: selected.row.frequencies[index],
              }} />)}
            </div>
            <ul className="preflop-actions" aria-label="Action frequencies">
              {report.actions.map((action, index) => <li key={action.label}>
                <span className="preflop-swatch" style={{ backgroundColor: action.color }} aria-hidden="true" />
                {action.label} <strong>{percent.format(selected.row.frequencies[index])}</strong>
              </li>)}
            </ul>
            {matchup?.preflopSizesBb && <p>Report raise-to sizes {matchup.preflopSizesBb.join(' / ')} bb.</p>}
            {selected.suitMapped && <p>Suit-equivalent report board {selected.row.code}.</p>}
          </> : <p role="status">This board and its suit equivalents are missing from the report.</p>}
  </section>
}

const curveColors = ['#79d1a5', '#85b7fa']

function EquityHand({ position, side, index, onChange }: {
  position: string; side: FlopEquitySide; index: number; onChange: (index: number) => void
}) {
  const hand = side.hands[index]
  return <div className="preflop-flop-hand-details">
    <label className="preflop-flop-hand">{position} hand
      <select aria-label={position + ' hand'} value={index} onChange={event => onChange(Number(event.target.value))}>
        {side.hands.map((item, i) => <option key={item.hand} value={i}>{item.hand} · {percent.format(item.equity)}</option>)}
      </select>
    </label>
    <ul className="preflop-exact-equities" aria-label={position + ' ' + hand.hand + ' exact combo equities'}>
      {hand.combos.map(combo => <li key={combo.id}>
        {preflopCombos[combo.id].map(cardText).reverse().join(' ')} <strong>{percent.format(combo.equity)}</strong>
      </li>)}
    </ul>
  </div>
}

function EquityChart({ players, positions }: { players: FlopEquityResult['players']; positions: readonly string[] }) {
  const [indices, setIndices] = useState(() => players.map(side => Math.floor(side.hands.length / 2)))
  const rows = useMemo(() => {
    const [oop, ip] = players.map(side => new Map(side.hands.map(item => [item.hand, item.equity])))
    return [...new Set([...oop.keys(), ...ip.keys()])].map(hand => {
      const equities = [oop.get(hand), ip.get(hand)]
      const [a, b] = equities
      const rank = a === undefined ? b! : b === undefined ? a : (a + b) / 2
      return { hand, equities, rank }
    }).sort((a, b) => a.rank - b.rank || a.hand.localeCompare(b.hand))
  }, [players])

  const x = (i: number) => 40 + (rows.length === 1 ? 143 : i / (rows.length - 1) * 286)
  const y = (equity: number) => 113 - equity * 96
  const axisLabel = rows.length === 1 ? rows[0].hand + ' showdown equity' : 'Hands sorted by average equity'

  return <div className="preflop-flop-graph">
    <ul className="preflop-actions preflop-curve-legend" aria-label="Range equity totals">
      {players.map((side, player) => <li key={positions[player]}>
        <span aria-hidden="true" className="preflop-curve-key" data-player={player}
          style={{ borderColor: curveColors[player] }} />
        {positions[player]} <strong>{percent.format(side.equity)}</strong>
      </li>)}
    </ul>
    <svg viewBox="0 0 346 151" className="preflop-equity-chart" role="img"
      aria-label={positions.join(' and ') + ' showdown equity on the same starting-hand axis'}>
      {[0, .25, .5, .75, 1].map(value => <g key={value}>
        <line x1="40" x2="326" y1={y(value)} y2={y(value)} className="preflop-equity-guide" />
        <text x="34" y={y(value) + 4} textAnchor="end">{value * 100}%</text>
      </g>)}
      {players.map((side, player) => {
        const color = curveColors[player]
        const hand = side.hands[indices[player]]
        const selected = rows.findIndex(row => row.hand === hand.hand)
        const path = rows.map(({ equities }, i) => {
          const equity = equities[player]
          if (equity === undefined) return ''
          return (rows[i - 1]?.equities[player] === undefined ? 'M' : 'L') + x(i) + ',' + y(equity)
        }).join(' ')
        return <g key={positions[player]} data-player={player}>
          <path d={path} fill="none" stroke={color} strokeWidth="2" strokeDasharray={player ? '5 3' : undefined} />
          {rows.map(({ equities, hand }, i) => {
            const equity = equities[player]
            return equity !== undefined && rows[i - 1]?.equities[player] === undefined &&
              rows[i + 1]?.equities[player] === undefined
              ? <circle key={hand} cx={x(i)} cy={y(equity)} r="1.5" fill={color} /> : null
          })}
          <circle cx={x(selected)} cy={y(hand.equity)} r="4" fill={color} stroke="var(--surface)" strokeWidth="1.5">
            <title>{positions[player]} {hand.hand} {percent.format(hand.equity)}</title>
          </circle>
        </g>
      })}
      {rows.length > 1 && <>
        <text x="40" y="130">{rows[0].hand}</text>
        <text x="326" y="130" textAnchor="end">{rows.at(-1)?.hand}</text>
      </>}
      <text x="183" y="145" textAnchor="middle">{axisLabel}</text>
    </svg>
    <div className="preflop-flop-hand-details-grid">
      {players.map((side, player) => <EquityHand key={positions[player]} position={positions[player]}
        side={side} index={indices[player]} onChange={index => setIndices(current =>
          current.map((value, i) => i === player ? index : value))} />)}
    </div>
  </div>
}

function RangeEquity({ board, ranges, positions, preset }: {
  board: number[]; ranges: FlopRanges; positions: readonly string[]; preset: string
}) {
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<FlopEquityResult>()
  const [problem, setProblem] = useState('')
  const [cancelled, setCancelled] = useState(false)
  const [attempt, retry] = useState(0)
  const worker = useRef<Worker | null>(null)

  useEffect(() => {
    let job: Worker
    try {
      job = new Worker(new URL('./flopRangeEquity.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      setProblem('The browser could not start the equity calculation.')
      return
    }
    worker.current = job
    function stop() {
      worker.current = null
      job.terminate()
    }
    job.onmessage = ({ data }: MessageEvent<FlopEquityMessage>) => {
      if (worker.current !== job) return
      if (data.type === 'progress') { setProgress(data.progress); return }
      if (data.type === 'result') setResult(data.result)
      else setProblem(data.message)
      stop()
    }
    job.onerror = () => {
      if (worker.current !== job) return
      setProblem('The equity worker could not finish the calculation.')
      stop()
    }
    job.postMessage({ board, weights: ranges.weights })
    return stop
  }, [board, ranges, attempt])

  const retryCalculation = () => {
    setCancelled(false)
    setProgress(0)
    setProblem('')
    retry(value => value + 1)
  }

  return <>
    <p>{preset} · {ranges.line}</p>
    {result ? <>
      <p>Exact showdown equity across all legal turn and river cards.</p>
      <EquityChart players={result.players} positions={positions} />
    </> : problem || cancelled ? <div className="preflop-flop-controls">
      <p role={problem ? 'alert' : 'status'}>{problem || 'Equity calculation cancelled.'}</p>
      <button type="button" className="button" onClick={retryCalculation}>Calculate equity</button>
    </div> : <div className="preflop-flop-controls">
      <p role="status">Calculating exact equity… {percent.format(progress)}</p>
      <button type="button" className="button" onClick={() => {
        worker.current?.terminate()
        worker.current = null
        setCancelled(true)
      }}>Cancel calculation</button>
    </div>}
  </>
}

function EquityStudy({ presets, preset, spot, board }: {
  presets: PreflopPreset[]; preset: PreflopPreset; spot: FlopStudySpot; board: number[]
}) {
  const [useAlternate, setAlternate] = useState(false)
  const primary = useMemo(() => preflopFlopRanges(preset, spot), [preset, spot])
  const alternate = useMemo(() => 'ranges' in primary ? null
    : alternativeFlopRanges(presets, preset, spot), [presets, preset, spot, primary])
  const choice = 'ranges' in primary ? { preset: preset.name, ranges: primary.ranges } : useAlternate ? alternate : null

  return <section className="preflop-flop-equity" aria-label="Range vs range equity">
    <h3>Range vs range equity</h3>
    {choice ? <RangeEquity key={board.join('-') + choice.preset} board={board} positions={spot.positions}
      preset={choice.preset} ranges={choice.ranges} /> : <>
      {'reason' in primary && <p>{primary.reason}</p>}
      {alternate && <div>
        <button type="button" className="button" onClick={() => setAlternate(true)}>Use {alternate.preset} ranges</button>
      </div>}
    </>}
  </section>
}

export function PreflopFlopStudy({ presets, preset, spotId }: {
  presets: PreflopPreset[]; preset: PreflopPreset; spotId: string
}) {
  const [board, setBoard] = useState<number[]>([])
  const spot = useMemo(() => flopStudySpot(spotId), [spotId])
  if (!spot) return null

  return <>
    <div className="preflop-flop-controls preflop-flop-trigger">
      <FlopPicker board={board} onFlop={setBoard} label={board.length ? 'Change flop' : 'Flop'} />
      {board.length === 0 && <small>{spot.label}</small>}
      {board.map(card => <PlayingCard key={card} card={card} />)}
    </div>
    {board.length === 3 && <section className="panel preflop-flop-study" aria-label="Flop study">
      <h2>{spot.label}</h2>
      <BoardFrequencies key={spot.groupId + spot.matchup?.id} spot={spot} board={board} />
      <EquityStudy key={preset.name + spotId} presets={presets} preset={preset} spot={spot} board={board} />
    </section>}
  </>
}
