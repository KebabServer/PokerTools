import { useState } from 'react'
import { preflopComboOrder } from './preflop.ts'
import { historySummary, readPresetMetadata, validatePreset, type PresetDocument, type SavedPreflop } from './preflopCustom.ts'
import { hasOverlappingSource, parseActionWeights, readPreflopImport, type PreflopVectorOrder, type PreflopWeightFormat } from './preflopImport.ts'
import { ComboOrderSelect, DecisionFields, initialDecisionFields, initialMoveFields, makeDraftAction, makeDraftDecision, MoveFields, RangeWeightSelect } from './PreflopDecisionEditor.tsx'
import type { PreflopRepository } from './preflopRepository.tsx'
import { orderDecisions } from './PreflopRangeViews.tsx'

type Candidate = { id: string; document: PresetDocument }

export function PreflopRangeImporter({ repository, target, onDone, onCancel }: {
  repository: PreflopRepository; target?: SavedPreflop; onDone: (id: string) => void; onCancel: () => void
}) {
  const [source, setSource] = useState<'file' | 'single'>('file')
  const [append, setAppend] = useState(false)
  const [file, setFile] = useState<File>()
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const [fields, setFields] = useState(initialDecisionFields)
  const [move, setMove] = useState(initialMoveFields)
  const [order, setOrder] = useState<PreflopVectorOrder>(preflopComboOrder)
  const [weightFormat, setWeightFormat] = useState<PreflopWeightFormat>('percent')
  const [preview, setPreview] = useState<Candidate[]>()
  const [include, setInclude] = useState(new Set<string>())
  const [completed, setCompleted] = useState<string[]>([])
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [targetAtPreview, setTargetAtPreview] = useState<SavedPreflop>()

  function invalidate() {
    setPreview(undefined)
    setProblem('')
  }

  async function inspect() {
    if (busy) return
    setBusy(true)
    invalidate()
    try {
      const input = file ? await file.text() : text
      const existing = append && target ? target : undefined
      let documents: PresetDocument[]
      if (source === 'single') {
        if (!input.trim()) throw new Error('Choose a vector file or paste a range.')
        const metadata = existing?.metadata ?? readPresetMetadata({ name })
        const action = makeDraftAction(move, parseActionWeights(input, order, weightFormat))
        documents = [{ metadata, decisions: [makeDraftDecision(fields, [action], crypto.randomUUID())] }]
      } else documents = readPreflopImport(input, existing?.metadata)
      for (const document of documents) validatePreset(document)
      const candidates = documents.map(document => ({ id: crypto.randomUUID(), document }))
      setPreview(candidates)
      setInclude(new Set(existing ? [candidates[0].id] : candidates.map(item => item.id)))
      setTargetAtPreview(existing)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Couldn’t read the import.')
    } finally {
      setBusy(false)
    }
  }

  const selected = preview?.filter(candidate => include.has(candidate.id)) ?? []
  let appendProblem = ''
  if (targetAtPreview && selected.length === 1) {
    try {
      const { decisions } = selected[0].document
      if (!decisions.length) throw new Error('This import has no decisions to add.')
      validatePreset({ metadata: targetAtPreview.metadata, decisions: [...targetAtPreview.decisions, ...decisions] })
    } catch (error) {
      appendProblem = error instanceof Error ? error.message : 'The import does not match the target preset.'
    }
  }

  async function apply() {
    if (busy || !selected.length || appendProblem) return
    setBusy(true)
    setProblem('')
    try {
      if (targetAtPreview) {
        const { decisions } = selected[0].document
        await repository.save(targetAtPreview.id, targetAtPreview,
          { metadata: targetAtPreview.metadata, decisions: [...targetAtPreview.decisions, ...decisions] }, { upsert: decisions })
        onDone(targetAtPreview.id)
      } else {
        for (const { id, document } of selected) {
          if (completed.includes(id)) continue
          await repository.save(id, null, document)
          setCompleted(done => [...done, id])
        }
        onDone(selected[0].id)
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Couldn’t save the import.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="preflop-edit-section">
    <h3>Import ranges</h3>
    <fieldset className="preflop-import-input" disabled={busy || completed.length > 0}>
      <div className="preflop-fields">
        <label>Import format
          <select aria-label="Import format" value={source} onChange={event => { setSource(event.target.value === 'single' ? 'single' : 'file'); invalidate() }}>
            <option value="file">Preset / decisions (JSON, TSV)</option>
            <option value="single">Single action (text, vector)</option>
          </select>
        </label>
        <label>Import into
          <select aria-label="Import into" value={append ? 'append' : 'new'} onChange={event => { setAppend(event.target.value === 'append'); invalidate() }}>
            <option value="new">New preset</option>
            {!!target && <option value="append">{target.metadata.name}</option>}
          </select>
        </label>
        <label className="preflop-full-width">Range file
          <input type="file" accept=".tsv,.txt,.json,.csv" onChange={event => { setFile(event.currentTarget.files?.[0]); invalidate() }} />
        </label>
        {!file && <label className="preflop-full-width">Paste range data
          <textarea aria-label="Paste range data" rows={4} value={text}
            placeholder={source === 'single' ? weightFormat === 'fraction' ? '2d2c: 0.079, 6d6c: 1.000' : 'AA, KK, AKs, A5s:50' : 'Paste PokerTools preset JSON or TSV'}
            onChange={event => { setText(event.target.value); invalidate() }} />
        </label>}
        {file && <button type="button" className="button small preflop-inline-button" onClick={() => { setFile(undefined); invalidate() }}>Remove file</button>}
        {source === 'single' && !append && <label>New preset name
          <input maxLength={120} value={name} onChange={event => { setName(event.target.value); invalidate() }} />
        </label>}
        {source === 'single' && <>
          <RangeWeightSelect value={weightFormat} onChange={value => { setWeightFormat(value); invalidate() }} />
          <ComboOrderSelect value={order} onChange={value => { setOrder(value); invalidate() }} />
        </>}
      </div>
      {source === 'single' && <>
        <DecisionFields value={fields} onChange={value => { setFields(value); invalidate() }} />
        <MoveFields value={move} allowSource={fields.basis === 'unknown'} onChange={value => { setMove(value); invalidate() }} />
      </>}
      <button type="button" className="button" onClick={() => void inspect()}>Preview import</button>
    </fieldset>
    {preview && <div className="preflop-import-preview" aria-label="Import preview">
      <h3>Import preview</h3>
      {preview.map(({ id, document }) => <div key={id} className="preflop-preview-preset">
        <label className="preflop-checkbox">
          <input type={targetAtPreview ? 'radio' : 'checkbox'} name={targetAtPreview ? 'preflop-import-preset' : undefined}
            checked={include.has(id)} disabled={busy || completed.includes(id)} onChange={() => {
              setInclude(items => {
                if (targetAtPreview) return new Set([id])
                const next = new Set(items)
                if (!next.delete(id)) next.add(id)
                return next
              })
            }} />
          {document.metadata.name} · {document.decisions.length} {document.decisions.length === 1 ? 'decision' : 'decisions'}{completed.includes(id) ? ' · saved' : ''}
        </label>
        <details className="preflop-decision-history" open={preview.length === 1}>
          <summary>Recognized decisions</summary>
          <ul className="preflop-import-rows">
            {orderDecisions(document.decisions).map(decision => <li key={decision.id}>
              <strong>{decision.label} · {decision.actor}</strong>
              <span>{historySummary(decision.history)}</span>
              <span>{decision.actions.map(action => action.label).join(' · ')}</span>
              {hasOverlappingSource(decision) && <span>Some original action totals exceed 100%. Source weights are preserved.</span>}
            </li>)}
          </ul>
        </details>
      </div>)}
    </div>}
    {appendProblem && <p className="error" role="alert">{appendProblem}</p>}
    {problem && <p className="error" role="alert">{problem}</p>}
    {completed.length > 0 && <p role="status">{completed.length} presets saved.</p>}
    <div className="preflop-toolbar">
      <button type="button" className="button primary" disabled={busy || !selected.length || !!appendProblem}
        onClick={() => void apply()}>{busy ? 'Working…' : targetAtPreview ? 'Add imported decisions' : 'Save imported presets'}</button>
      <button type="button" className="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </section>
}
