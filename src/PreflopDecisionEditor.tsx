import { useId, useState } from 'react'
import { PreflopHandGrid } from './PreflopHandGrid.tsx'
import { legacyPreflopComboOrder, preflopComboOrder, preflopCombos, preflopCombosByHand, preflopHands, preflopPositions } from './preflop.ts'
import {
  buildEditableAction, exactComboText, frequencyBases, historyText, isPreflopBasis, isPreflopPosition, parseHistoryLines,
  readStrategyMove, type EditableAction, type EditableDecision, type FrequencyBasis, type StrategyMove,
} from './preflopCustom.ts'
import { formatWeightedPreflopRange, parseActionWeights, type PreflopVectorOrder, type PreflopWeightFormat } from './preflopImport.ts'
import { preflopPercent } from './PreflopRangeViews.tsx'

export type DecisionFieldsValue = {
  label: string; actor: EditableDecision['actor']; basis: FrequencyBasis; recorded: boolean; history: string
}
export type MoveFieldsValue = { kind: StrategyMove['kind']; amount: string; label: string }

export const initialDecisionFields: DecisionFieldsValue = {
  label: '', actor: 'UTG', basis: 'conditional', recorded: true, history: '',
}
export const initialMoveFields: MoveFieldsValue = { kind: 'raise', amount: '', label: '' }

export function DecisionFields({ value, onChange }: { value: DecisionFieldsValue; onChange: (next: DecisionFieldsValue) => void }) {
  const historyHint = useId()
  return <div className="preflop-fields">
    <label>Decision name
      <input value={value.label} maxLength={160} onChange={event => onChange({ ...value, label: event.target.value })} />
    </label>
    <label>Acting position
      <select aria-label="Acting position" value={value.actor} onChange={event => { if (isPreflopPosition(event.target.value)) onChange({ ...value, actor: event.target.value }) }}>
        {preflopPositions.map(position => <option key={position}>{position}</option>)}
      </select>
    </label>
    <label>Frequency basis
      <select aria-label="Frequency basis" value={value.basis} onChange={event => { if (isPreflopBasis(event.target.value)) onChange({ ...value, basis: event.target.value }) }}>
        {Object.entries(frequencyBases).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <label className="preflop-checkbox"><input type="checkbox" checked={value.recorded}
      onChange={event => onChange({ ...value, recorded: event.target.checked })} />Complete history from UTG</label>
    {value.recorded && <label className="preflop-full-width">Betting history
      <textarea aria-label="Betting history" aria-describedby={historyHint} value={value.history} rows={3} placeholder={'UTG raise 2.5\nMP fold'}
        onChange={event => onChange({ ...value, history: event.target.value })} />
      <small id={historyHint}>One action per line. Enter raise-to totals in bb. Leave empty for the first UTG decision.</small>
    </label>}
  </div>
}

export function MoveFields({ value, onChange, allowSource }: {
  value: MoveFieldsValue; onChange: (next: MoveFieldsValue) => void; allowSource: boolean
}) {
  return <div className="preflop-fields">
    <label>Action type
      <select aria-label="Action type" value={value.kind} onChange={event => onChange({ kind: event.target.value as StrategyMove['kind'], amount: '', label: '' })}>
        <option value="fold">Fold</option><option value="check">Check</option><option value="call">Call</option>
        <option value="raise">Raise</option><option value="all-in">All-in</option>
        {allowSource && <option value="source">Combined source label</option>}
      </select>
    </label>
    {(value.kind === 'raise' || value.kind === 'call' || value.kind === 'all-in') && <label>
      {value.kind === 'raise' ? 'Raise to (bb)' : 'Total (bb, optional)'}
      <input type="number" inputMode="decimal" min="0.01" step="0.01" value={value.amount}
        onChange={event => onChange({ ...value, amount: event.target.value })} />
    </label>}
    <label>Action label {value.kind !== 'source' && '(optional)'}
      <input value={value.label} maxLength={160} onChange={event => onChange({ ...value, label: event.target.value })} />
    </label>
  </div>
}

export function makeDraftAction(fields: MoveFieldsValue, vector: Float64Array = new Float64Array(preflopCombos.length)) {
  const amount = fields.amount.trim()
  const move = readStrategyMove({ kind: fields.kind, ...(amount ? { toBb: Number(amount) } : {}) })
  if (move.kind === 'source' && !fields.label.trim()) throw new Error('Enter the original source action label.')
  return buildEditableAction(move, vector, fields.label)
}

export function makeDraftDecision(fields: DecisionFieldsValue, actions: EditableAction[], id: string, legacy?: EditableDecision['legacy']): EditableDecision {
  return { id, label: fields.label.trim(), actor: fields.actor, basis: fields.basis, actions, legacy,
    history: fields.recorded ? parseHistoryLines(fields.history) : null }
}

export function ComboOrderSelect({ value, onChange }: { value: PreflopVectorOrder; onChange: (value: PreflopVectorOrder) => void }) {
  return <label>Vector order
    <select aria-label="Vector order" value={value} onChange={event => onChange(event.target.value === legacyPreflopComboOrder ? legacyPreflopComboOrder : preflopComboOrder)}>
      <option value={preflopComboOrder}>PokerTools JSON (lower card first)</option>
      <option value={legacyPreflopComboOrder}>Legacy TSV (higher card first)</option>
    </select>
  </label>
}

export function RangeWeightSelect({ value, onChange }: { value: PreflopWeightFormat; onChange: (value: PreflopWeightFormat) => void }) {
  return <label>Notation weights
    <select aria-label="Notation weights" value={value} onChange={event => onChange(event.target.value === 'fraction' ? 'fraction' : 'percent')}>
      <option value="percent">Percentages (0–100)</option>
      <option value="fraction">Fractions (0–1)</option>
    </select>
  </label>
}

function toggleSelection(values: Set<number>, value: number) {
  const result = new Set(values)
  if (!result.delete(value)) result.add(value)
  return result
}

type ActionRow = { id: string; data: EditableAction; original: Float64Array }

export function PreflopDecisionEditor({ initial, onSave, onCancel }: {
  initial?: EditableDecision; onSave: (decision: EditableDecision) => Promise<void>; onCancel: () => void
}) {
  const [id] = useState(() => initial?.id ?? crypto.randomUUID())
  const [fields, setFields] = useState<DecisionFieldsValue>(() => initial ? {
    label: initial.label, basis: initial.basis, actor: initial.actor,
    recorded: initial.history !== null, history: historyText(initial.history),
  } : initialDecisionFields)
  const [rows, setRows] = useState<ActionRow[]>(() => initial?.actions.map((action, index) => ({
    id: String(index), data: action, original: action.comboFrequencies,
  })) ?? [])
  const [actionIndex, selectAction] = useState(0)
  const [actionChange, setActionChange] = useState<'add' | 'edit' | null>(initial?.actions.length ? null : 'add')
  const [moveFields, setMoveFields] = useState(initialMoveFields)
  const [hand, setHand] = useState(0)
  const [mode, setMode] = useState<'hands' | 'combos'>('hands')
  const [hands, setHands] = useState(new Set<number>())
  const [combos, setCombos] = useState(new Set<number>())
  const [frequency, setFrequency] = useState('100')
  const [pasted, setPasted] = useState('')
  const [weightFormat, setWeightFormat] = useState<PreflopWeightFormat>('percent')
  const [order, setOrder] = useState<PreflopVectorOrder>(preflopComboOrder)
  const [problem, setProblem] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const current = rows[actionIndex]
  const targets = mode === 'hands' ? [...hands].flatMap(index => preflopCombosByHand[index]) : [...combos]
  const actions = rows.map(row => row.data)

  function changeVector(vector: Float64Array) {
    if (!current) return
    const updated = buildEditableAction(current.data.move, vector, current.data.label)
    setRows(values => values.map(row => row.id === current.id ? { ...row, data: updated } : row))
  }

  function run(action: () => void) {
    setProblem('')
    setMessage('')
    try { action() } catch (error) { setProblem(error instanceof Error ? error.message : 'Couldn’t edit the range.') }
  }

  function applyFrequency(reset = false, clear = false) {
    run(() => {
      if (!current || !targets.length) return
      const value = clear ? 0 : Number(frequency) / 100
      if (!reset && !clear && (!frequency.trim() || !Number.isFinite(value) || value < 0 || value > 1))
        throw new Error('Enter a frequency from 0 to 100.')
      const updated = current.data.comboFrequencies.slice()
      for (const index of targets) updated[index] = reset ? current.original[index] : value
      changeVector(updated)
    })
  }

  function openAction(edit: boolean) {
    if (edit && current) {
      const { move, label } = current.data
      setMoveFields({ kind: move.kind, amount: 'toBb' in move ? String(move.toBb ?? '') : '', label })
    } else setMoveFields(initialMoveFields)
    setActionChange(edit ? 'edit' : 'add')
    setProblem('')
  }

  function applyAction() {
    run(() => {
      const vector = actionChange === 'edit' ? current?.data.comboFrequencies : undefined
      const action = makeDraftAction(moveFields, vector)
      if (actionChange === 'edit' && current) {
        setRows(values => values.map(row => row.id === current.id ? { ...row, data: action } : row))
      } else {
        const row = { id: crypto.randomUUID(), data: action, original: action.comboFrequencies }
        setRows(values => [...values, row])
        selectAction(rows.length)
      }
      setActionChange(null)
    })
  }

  async function copyRange() {
    if (!current) return
    const text = formatWeightedPreflopRange(current.data.comboFrequencies, weightFormat)
    setPasted(text)
    setProblem('')
    try {
      await navigator.clipboard.writeText(text)
      setMessage('Range notation copied.')
    } catch {
      setMessage('Range notation is ready to copy from the text box.')
    }
  }

  async function save() {
    if (busy) return
    setBusy(true)
    setProblem('')
    try {
      if (actionChange) throw new Error('Finish or cancel the action edit first.')
      await onSave(makeDraftDecision(fields, actions, id, initial?.legacy))
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Couldn’t save the decision.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="preflop-edit-section" aria-labelledby="preflop-decision-editor">
    <h3 id="preflop-decision-editor">{initial ? 'Edit decision' : 'New decision'}</h3>
    <DecisionFields value={fields} onChange={setFields} />
    <div className="preflop-action-edit">
      {!!rows.length && <label>Selected action
        <select aria-label="Selected action" value={actionIndex} onChange={event => { selectAction(Number(event.target.value)); setActionChange(null); setProblem('') }}>
          {rows.map((row, index) => <option key={row.id} value={index}>{row.data.label}</option>)}
        </select>
      </label>}
      <div className="preflop-toolbar">
        <button type="button" className="button small" disabled={busy} onClick={() => openAction(false)}>Add action</button>
        {current && <>
          <button type="button" className="button small" disabled={busy} onClick={() => openAction(true)}>Edit action</button>
          <button type="button" className="button small" disabled={busy} onClick={() => {
            setRows(values => values.filter(row => row.id !== current.id))
            selectAction(Math.max(0, actionIndex - 1))
            setActionChange(rows.length === 1 ? 'add' : null)
            if (rows.length === 1) setMoveFields(initialMoveFields)
          }}>Remove action</button>
        </>}
      </div>
      {actionChange && <div className="preflop-edit-box">
        <MoveFields value={moveFields} onChange={setMoveFields} allowSource={fields.basis === 'unknown'} />
        <div className="preflop-toolbar">
          <button type="button" className="button small" onClick={applyAction}>Apply action</button>
          {!!rows.length && <button type="button" className="button small" onClick={() => setActionChange(null)}>Cancel action edit</button>}
        </div>
      </div>}
    </div>
    {current && <>
      <div className="preflop-toolbar" role="group" aria-label="Select by hand class or exact combo">
        <button type="button" className="button small" aria-pressed={mode === 'hands'} onClick={() => setMode('hands')}>Hand classes</button>
        <button type="button" className="button small" aria-pressed={mode === 'combos'} onClick={() => setMode('combos')}>Exact combos</button>
        <button type="button" className="button small" onClick={() => mode === 'hands' ? setHands(new Set()) : setCombos(new Set())}>Clear selection</button>
      </div>
      <div className="preflop-editor-layout">
        <div className="panel preflop-chart">
          <PreflopHandGrid actions={actions} hand={hand} onHandChange={setHand}
            selectedHands={mode === 'hands' ? hands : undefined}
            onToggleHand={mode === 'hands' ? index => setHands(values => toggleSelection(values, index)) : undefined} />
        </div>
        <div className="preflop-edit-box">
          <h3>{mode === 'combos' ? 'Exact combos · ' + preflopHands[hand] : current.data.label}</h3>
          {mode === 'combos' && <div className="preflop-combo-select" role="group" aria-label="Exact combinations">
            {preflopCombosByHand[hand].map(index => <button key={index} className="button small" type="button" aria-pressed={combos.has(index)}
              onClick={() => setCombos(values => toggleSelection(values, index))}>
              {exactComboText(index)} {preflopPercent.format(current.data.comboFrequencies[index])}
            </button>)}
          </div>}
          <p className="preflop-note" role="status">{targets.length} exact {targets.length === 1 ? 'combo' : 'combos'} selected</p>
          <label>Frequency (%)
            <input type="number" min="0" max="100" step="any" inputMode="decimal" value={frequency}
              onChange={event => setFrequency(event.target.value)} />
          </label>
          <div className="preflop-toolbar">
            <button className="button small" type="button" disabled={!targets.length} onClick={() => applyFrequency()}>Apply frequency</button>
            <button className="button small" type="button" disabled={!targets.length} onClick={() => applyFrequency(false, true)}>Clear selected</button>
            <button className="button small" type="button" disabled={!targets.length} onClick={() => applyFrequency(true)}>Reset selected</button>
          </div>
          <details className="preflop-decision-history">
            <summary>Copy / paste range</summary>
            <label>Range notation or vector
              <textarea aria-label="Range notation or vector" rows={3} value={pasted} onChange={event => setPasted(event.target.value)}
                placeholder={weightFormat === 'fraction' ? '2d2c: 0.079, 6d6c: 1.000' : 'AA, KK, AKs, A5s:50'} />
            </label>
            <RangeWeightSelect value={weightFormat} onChange={setWeightFormat} />
            <ComboOrderSelect value={order} onChange={setOrder} />
            <div className="preflop-toolbar">
              <button className="button small" type="button" onClick={() => void copyRange()}>Copy notation</button>
              <button className="button small" type="button" onClick={() => run(() => { changeVector(parseActionWeights(pasted, order, weightFormat)); setMessage('Range applied to ' + current.data.label + '.') })}>Apply pasted range</button>
            </div>
          </details>
        </div>
      </div>
    </>}
    {message && <p role="status">{message}</p>}
    {problem && <p className="error" role="alert">{problem}</p>}
    <div className="preflop-toolbar">
      <button type="button" className="button primary" disabled={busy || !rows.length} onClick={() => void save()}>{busy ? 'Saving…' : 'Save decision'}</button>
      <button type="button" className="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </section>
}
