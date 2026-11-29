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
  findFlopReportBoard, flopStudySpot, generalFlopRangePreset, preflopFlopRanges,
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
            {selected.suitMapped && <p>Suit-equivalent report board {selected.row.code}.</p>}
          </> : <p role="status">This board and its suit equivalents are missing from the report.</p>}
  </section>
}

function EquityChart({ position, side, color }: { position: string; side: FlopEquitySide; color: string }) {
  const title = useId()
  const [index, setIndex] = useState(Math.floor(side.hands.length / 2))
  const hand = side.hands[index]
  const x = (i: number) => 40 + (side.hands.length === 1 ? 136 : i / (side.hands.length - 1) * 272)
  const y = (equity: number) => 116 - equity * 96

  return <section className="preflop-flop-graph" aria-labelledby={title}>
    <h4 id={title}>{position} · {percent.format(side.equity)} range equity</h4>
    <svg viewBox="0 0 332 149" className="preflop-equity-chart" role="img"
      aria-label={position + ' showdown equity by starting hand, sorted from lowest to highest equity'}>
      {[0, .25, .5, .75, 1].map(value => <g key={value}>
        <line x1="40" x2="312" y1={y(value)} y2={y(value)} className="preflop-equity-guide" />
        <text x="35" y={y(value) + 4} textAnchor="end">{value * 100}%</text>
      </g>)}
      <polyline points={side.hands.map((item, i) => x(i) + ',' + y(item.equity)).join(' ')} fill="none"
        stroke={color} strokeWidth="2" />
      <circle cx={x(index)} cy={y(hand.equity)} r="4" fill={color} stroke="var(--surface)" strokeWidth="1.5" />
      <text x="40" y="132" textAnchor="start">{side.hands[0].hand}</text>
      {side.hands.length > 1 && <text x="312" y="132" textAnchor="end">{side.hands.at(-1)?.hand}</text>}
      <text x="176" y="145" textAnchor="middle">Hands sorted by equity</text>
    </svg>
    <label className="preflop-flop-hand">{position} hand
      <select aria-label={position + ' hand'} value={index} onChange={event => setIndex(Number(event.target.value))}>
        {side.hands.map((item, i) => <option key={item.hand} value={i}>{item.hand} · {percent.format(item.equity)}</option>)}
      </select>
    </label>
    <ul className="preflop-exact-equities" aria-label={position + ' ' + hand.hand + ' exact combo equities'}>
      {hand.combos.map(combo => <li key={combo.id}>
        {preflopCombos[combo.id].map(cardText).reverse().join(' ')} <strong>{percent.format(combo.equity)}</strong>
      </li>)}
    </ul>
  </section>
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
      <div className="preflop-flop-graphs">
        {result.players.map((side, i) => <EquityChart key={positions[i]} side={side}
          position={positions[i]} color={i ? '#85b7fa' : '#79d1a5'} />)}
      </div>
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
  const alternate = useMemo(() => {
    if ('ranges' in primary || spot.pot !== '4bet') return null
    const source = presets.find(item => item.name !== preset.name && item.name === generalFlopRangePreset)
    const result = source && preflopFlopRanges(source, spot)
    return result && 'ranges' in result ? { preset: source.name, ranges: result.ranges } : null
  }, [presets, preset, spot, primary])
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
