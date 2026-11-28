import { useEffect, useMemo, useRef, useState } from 'react'
import { cardText } from './cards.ts'
import { clearRetiredFlops, gtoStorageUsage, listCloudFlops, publishFlop, retireCloudFlop, type CloudFlop } from './gtoCatalog.ts'
import { cachedFlop, createFlopCache, currentCachedFlops, type CachedFlop } from './gtoFlopCache.ts'
import {
  flopBoardKey, flopMarginal, flopMatchKey, flopReach, flopSha256, gzipFlop, mapFlopCombo, matchFlopSolution,
  probabilityScale, readFlopFile, verifiedFlop, type FlopAction, type FlopMatch,
} from './gtoFlopFormat.ts'
import { downloadFlop, resolveFlop, type ViewedFlop } from './gtoFlopResolve.ts'
import type { FlopLaunch } from './gtoFlopMatch.ts'
import { PreflopHandGrid } from './PreflopHandGrid.tsx'
import { preflopCombos, preflopCombosByHand, preflopHands, type PreflopAction } from './preflop.ts'
import { startingHandName } from './ranges.ts'

const percentages = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 4 })
const numbers = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const megabytes = (bytes: number) => numbers.format(bytes / 1_000_000) + ' MB'
const boardText = (cards: readonly number[]) => cards.map(cardText).join(' ')
const comboText = (id: number) => boardText([...preflopCombos[id]].reverse())
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const actionColors = { check: '#526d92', fold: '#56616c', call: '#26754d', bet: '#ac3e36', raise: '#a1349e' }
const handIndex = new Map(preflopHands.map((hand, i) => [hand, i]))
const flopActionLabel = (action: FlopAction, match: FlopMatch) => action.kind === 'bet' || action.kind === 'raise'
  ? (action.kind === 'bet' ? 'Bet ' : 'Raise to ') + numbers.format(action.total / match.unitsPerBb) + ' bb'
  : action.kind[0].toUpperCase() + action.kind.slice(1) + (action.paid ? ' ' + numbers.format(action.paid / match.unitsPerBb) + ' bb' : '')

function FlopDecisionView({ view }: { view: ViewedFlop }) {
  const { solution, map } = view
  const { header } = solution
  const [trail, setTrail] = useState<[number, number][]>([])
  const [hand, setHand] = useState(0)
  const edge = trail.at(-1)
  const next = edge ? header.nodes[edge[0]].actions[edge[1]].next : 0
  const nodeId = typeof next === 'number' ? next : null
  const node = nodeId === null ? null : header.nodes[nodeId]
  const chart = useMemo(() => {
    if (nodeId === null || !node) return null
    const rows = solution.ids[node.player].map((id, index) => ({ index, combo: mapFlopCombo(id, map) }))
    const { probability, ev } = solution.policies[nodeId]
    const mass = flopMarginal(solution, nodeId, flopReach(solution, trail))
    const byHand = new Float64Array(169)
    const totals = new Float64Array(node.actions.length)
    const actions = node.actions.map((action): PreflopAction => ({
      label: flopActionLabel(action, solution.match), color: actionColors[action.kind],
      frequencies: new Float64Array(169), comboFrequencies: new Float64Array(1326),
    }))
    rows.forEach(({ combo, index }) => {
      const h = handIndex.get(startingHandName(...preflopCombos[combo]))!
      byHand[h] += mass[index]
      actions.forEach((action, a) => {
        const p = probability[index * actions.length + a] / probabilityScale
        action.comboFrequencies[combo] = p
        action.frequencies[h] += p * mass[index]
        totals[a] += p * mass[index]
      })
    })
    for (const action of actions) action.frequencies.forEach((weight, h) => { if (byHand[h]) action.frequencies[h] = weight / byHand[h] })
    return { rows, actions, totals, ev, mass: mass.reduce((sum, value) => sum + value, 0) }
  }, [solution, map, node, nodeId, trail])
  const selectedRows = chart?.rows.filter(row => preflopCombosByHand[hand].includes(row.combo)) ?? []
  const bb = (chips: number) => numbers.format(chips / header.unitsPerBb) + ' bb'
  const { diagnostics } = header

  return <div className="gto-flop-study">
    <div className="gto-flop-quality">
      <strong>{verifiedFlop(header) ? 'Verified full-game equilibrium' : diagnostics.evaluation === 'fixed-sampled-flop' ? 'Fixed sampled game' : 'Full-runout solve above verification criteria'}</strong>
      <small>Exploitability {bb(diagnostics.exploitability)} ({percentages.format(diagnostics.exploitability / header.pot)} of starting pot) · {diagnostics.iteration} iterations</small>
      <small>{header.positions[0]} EV interval {bb(diagnostics.lower)} to {bb(diagnostics.upper)}</small>
      {map.some((suit, i) => suit !== i) && <small>Exact suit mapping from {boardText(header.board)}</small>}
    </div>
    <div className="gto-flop-controls" aria-label="Flop betting history">
      <button type="button" className="button small" onClick={() => setTrail([])} aria-current={!trail.length ? 'step' : undefined}>Flop start</button>
      {trail.map(([id, a], i) => <button key={id} type="button" className="button small" aria-current={i === trail.length - 1 ? 'step' : undefined}
        onClick={() => setTrail(trail.slice(0, i + 1))}>{header.positions[header.nodes[id].player]} {flopActionLabel(header.nodes[id].actions[a], solution.match)}</button>)}
      {!!trail.length && <button type="button" className="button small" onClick={() => setTrail(trail.slice(0, -1))}>Back</button>}
    </div>
    {nodeId === null || !node || !chart
      ? <p>{next === 'turn' ? 'Turn reached. Turn strategies are unavailable.' : next === 'runout' ? 'All-in runout.' : 'Hand ends with a fold.'}</p>
      : <>
        <dl className="gto-postflop-stats">
          <div><dt>Pot</dt><dd>{bb(node.pot)}</dd></div>
          {header.positions.map((position, i) => <div key={position}><dt>{position} stack</dt><dd>{bb(header.stack - node.committed[i])}</dd></div>)}
        </dl>
        <h3>{header.positions[node.player]} to act</h3>
        <div className="gto-flop-controls" aria-label="Flop actions">
          {chart.actions.map((action, i) => <button key={i} type="button" className="button small" style={{ borderColor: action.color }}
            onClick={() => setTrail([...trail, [nodeId, i]])}>{action.label} · {chart.mass ? percentages.format(chart.totals[i] / chart.mass) : '—'}</button>)}
        </div>
        <PreflopHandGrid actions={chart.actions} hand={hand} onHandChange={setHand} />
        <div className="gto-flop-data" tabIndex={0} role="region" aria-label={preflopHands[hand] + ' exact combination frequencies and EVs'}>
          <table><thead><tr><th scope="col">Combo</th>{chart.actions.map((action, i) => <th key={i} scope="col">{action.label}</th>)}</tr></thead>
            <tbody>{selectedRows.map(({ combo, index }) => {
              const evs = Array.from(chart.ev.subarray(index * chart.actions.length, (index + 1) * chart.actions.length))
              const best = Math.max(...evs.filter(Number.isFinite))
              return <tr key={combo}><th scope="row">{comboText(combo)}</th>{chart.actions.map((action, a) => <td key={a}>
                <strong>{percentages.format(action.comboFrequencies[combo])}</strong>
                <small>{Number.isFinite(evs[a]) ? bb(evs[a]) + ' EV · ' + bb(evs[a] - best) + ' vs best' : 'EV unavailable'}</small>
              </td>)}</tr>
            })}{!selectedRows.length && <tr><td colSpan={chart.actions.length + 1}>No available combos for this hand.</td></tr>}</tbody>
          </table>
        </div>
      </>}
  </div>
}

export function GtoFlopArchive({ match, board, userId, chooseBoard, onSolveFlop }: {
  match: FlopMatch; board: readonly number[]; userId: string; chooseBoard: (board: number[]) => void; onSolveFlop: (launch: FlopLaunch) => void
}) {
  const cache = useMemo(() => createFlopCache(userId), [userId])
  const [refresh, setRefresh] = useState(0)
  const [catalog, setCatalog] = useState<CloudFlop[] | null | undefined>()
  const [cached, setCached] = useState<Pick<CachedFlop, 'source' | 'sha' | 'board'>[]>([])
  const [cloudBoard, setCloudBoard] = useState<string>()
  const [resolved, setResolved] = useState<{ board: string; view: ViewedFlop | null; error?: string }>()
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof gtoStorageUsage>>>()
  const [space, setSpace] = useState<Awaited<ReturnType<typeof cache.status>>>()
  const [limit, setLimit] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const boardKey = flopBoardKey(board)
  const view = resolved?.board === boardKey ? resolved.view : null
  const reference = catalog?.find(row => flopBoardKey(row.board) === boardKey)

  useEffect(() => {
    const changed = () => setRefresh(value => value + 1)
    window.addEventListener('gto-flop-files', changed)
    return () => window.removeEventListener('gto-flop-files', changed)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void listCloudFlops(match, controller.signal).then(rows => {
      if (!controller.signal.aborted) setCatalog(rows)
    }).catch(() => { if (!controller.signal.aborted) setCatalog(null) })
    void cache.list(flopMatchKey(match)).then(rows => {
      if (!controller.signal.aborted) setCached(rows.map(({ source, sha, board }) => ({ source, sha, board })))
    }).catch(() => {})
    void cache.status().then(value => {
      if (!controller.signal.aborted) { setSpace(value); setLimit(String(value.limit / 1_000_000)) }
    }).catch(() => {})
    void gtoStorageUsage().then(value => { if (!controller.signal.aborted) setUsage(value) }).catch(() => {})
    return () => controller.abort()
  }, [match, cache, refresh])
  useEffect(() => {
    if (catalog === undefined || board.length !== 3) return
    const controller = new AbortController()
    setResolved(undefined)
    void resolveFlop(cache, match, board, catalog, controller.signal, cloudBoard === boardKey).then(view => {
      if (!controller.signal.aborted) setResolved({ board: boardKey, view })
      void cache.status().then(value => { if (!controller.signal.aborted) setSpace(value) }).catch(() => {})
    }).catch(error => { if (!controller.signal.aborted) setResolved({ board: boardKey, view: null, error: message(error) }) })
    return () => controller.abort()
  }, [match, board, boardKey, catalog, cache, refresh, cloudBoard])

  async function act(action: () => Promise<string>) {
    setBusy(true); setNotice('')
    try { setNotice(await action()) }
    catch (error) { setNotice(message(error)) }
    finally { setBusy(false); setRefresh(value => value + 1) }
  }
  async function importFile(file: File) {
    const solution = await readFlopFile(file)
    matchFlopSolution(solution, match, solution.header.board)
    const data = new Uint8Array(await file.arrayBuffer())
    const gzip = data[0] === 0x1f && data[1] === 0x8b ? file : new Blob([await gzipFlop(data)], { type: 'application/gzip' })
    const sha = await flopSha256(new Uint8Array(await gzip.arrayBuffer()))
    if (!await cache.save(cachedFlop(solution, gzip, sha, 'local', verifiedFlop(solution.header))))
      throw new Error('Increase the browser cache limit to import this file.')
    chooseBoard(solution.header.board)
    return 'Compact flop imported into the browser cache.'
  }

  const current = currentCachedFlops(cached, catalog ? new Set(catalog.map(row => row.strategy_sha256)) : null)
  const boards = [...new Map([...current, ...(catalog ?? [])].map(row => [flopBoardKey(row.board), row.board])).values()]
  return <div className="gto-flop-archive">
    <div className="gto-flop-controls">
      {boards.length > 0 && <label className="gto-saved-board">Saved flops<select value={boards.some(x => flopBoardKey(x) === boardKey) ? boardKey : ''}
        onChange={event => { const cards = boards.find(x => flopBoardKey(x) === event.target.value); if (cards) chooseBoard(cards) }}>
        <option value="" disabled>Choose a saved flop</option>
        {boards.map(cards => <option key={flopBoardKey(cards)} value={flopBoardKey(cards)}>{boardText(cards)}</option>)}
      </select></label>}
      {board.length === 3 && <button type="button" className="button small" onClick={() => onSolveFlop({ board: [...board], match })}>Open in solver</button>}
      <button type="button" className="button small" disabled={busy} onClick={() => fileInput.current?.click()}>Import flop file</button>
      <input type="file" hidden ref={fileInput} accept=".ptf,.gz,application/gzip,application/octet-stream" onChange={event => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void act(() => importFile(file))
      }} />
      {view && <button type="button" className="button small" onClick={() => downloadFlop(view.file, flopBoardKey(view.solution.header.board))}>Download flop</button>}
      {view && reference && current.some(item => item.source === 'local' && flopBoardKey(item.board) === boardKey &&
        item.sha !== reference.strategy_sha256) && <button type="button" className="button small"
        onClick={() => setCloudBoard(view.cloud ? undefined : boardKey)}>{view.cloud ? 'View browser version' : 'View cloud version'}</button>}
      {usage?.publisher && !match.library.startsWith('custom-') && view?.local?.source === 'local' &&
        flopBoardKey(view.solution.header.board) === boardKey && <button type="button" className="button small" disabled={busy} onClick={() => {
          if (!reference || reference.strategy_sha256 === view.local!.sha || window.confirm('Replace the cloud version of this flop?'))
            void act(() => publishFlop(match, view.solution, view.file, view.local!.sha, reference?.strategy_sha256 ?? null))
        }}>Publish flop</button>}
      {usage?.publisher && reference?.asset_bytes && <button type="button" className="button small" disabled={busy} onClick={() => {
        if (window.confirm('Delete the cloud version of this flop?')) void act(async () => { await retireCloudFlop(reference.strategy_path); return 'Cloud flop deleted.' })
      }}>Delete cloud flop</button>}
    </div>
    <div className="gto-catalog-status" role="status">
      {notice && <p>{notice}</p>}
      {catalog === null && <p>The private strategy catalog is unavailable. Browser files remain available.</p>}
      {board.length !== 3 ? <p>Choose a flop to check the strategy catalog.</p> : view ? null
        : resolved?.board !== boardKey ? <p>Checking for a stored flop…</p>
          : <p>{resolved.error ? 'Incompatible flop file. ' + resolved.error : 'No stored flop solution for this matchup and board.'}</p>}
    </div>
    {view && <FlopDecisionView key={boardKey + view.solution.header.solverFingerprint} view={view} />}
    <details className="gto-flop-storage">
      <summary>Flop storage</summary>
      {space && <p>Browser cache {megabytes(space.bytes)} of {megabytes(space.limit)} · {space.count} files. Keep a downloaded copy of imported and locally solved flops.</p>}
      {usage && <p>Cloud library {megabytes(usage.used)} of {megabytes(usage.budget)} · {megabytes(usage.reserved)} reserved · up to {megabytes(usage.projectHeadroom)} of project storage available.</p>}
      <div className="gto-flop-controls">
        <label>Cache limit (MB) <input type="number" min="0" step="any" value={limit} onChange={event => setLimit(event.target.value)} /></label>
        <button type="button" className="button small" disabled={busy || !limit.trim()} onClick={() => void act(async () => {
          await cache.setLimit(Math.round(Number(limit) * 1_000_000)); return 'Cache limit updated.'
        })}>Apply limit</button>
        <button type="button" className="button small" disabled={busy || !space?.count} onClick={() => {
          if (window.confirm('Clear all cached flop files from this browser?')) void act(async () => { await cache.clear(); return 'Browser cache cleared.' })
        }}>Clear cache</button>
        <button type="button" className="button small" disabled={busy} onClick={() => setRefresh(value => value + 1)}>Refresh catalog</button>
        {usage?.publisher && <button type="button" className="button small" disabled={busy}
          onClick={() => void act(async () => { await clearRetiredFlops(); return 'Cloud cleanup complete.' })}>Clean outdated cloud files</button>}
      </div>
    </details>
  </div>
}
