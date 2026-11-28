import { useState } from 'react'
import type { PreflopPreset } from './preflop.ts'
import { emptyPreflopConfig, historySummary, readPresetMetadata, type EditableDecision, type PreflopConfig,
  type PresetDocument, type PresetMetadata, type SavedPreflop } from './preflopCustom.ts'
import { exportPreflopPreset, fromLegacyPreset } from './preflopImport.ts'
import { PreflopDecisionEditor } from './PreflopDecisionEditor.tsx'
import { PreflopRangeImporter } from './PreflopRangeImporter.tsx'
import { DecisionSelect, orderDecisions } from './PreflopRangeViews.tsx'
import type { PreflopRepository } from './preflopRepository.tsx'

type ManagerScreen =
  | { screen: 'overview' | 'import' }
  | { screen: 'metadata'; id: string; document: PresetDocument; base: SavedPreflop | null }
  | { screen: 'decision'; base: SavedPreflop; decision?: EditableDecision }

const numberFields = [
  ['stackBb', 'Starting stack (bb)'], ['smallBlind', 'Small blind'], ['bigBlind', 'Big blind'],
  ['anteBb', 'Ante per player (bb)'], ['rakePercent', 'Rake (%)'], ['rakeCapBb', 'Rake cap (bb)'],
] satisfies readonly (readonly [keyof PreflopConfig, string])[]

function MetadataEditor({ metadata, creating, busy, onSave, onCancel }: {
  metadata: PresetMetadata; creating: boolean; busy: boolean; onSave: (value: PresetMetadata) => void; onCancel: () => void
}) {
  const [draft, setDraft] = useState(metadata)
  return <form className="preflop-edit-section" onSubmit={event => { event.preventDefault(); onSave(draft) }}>
    <h3>{creating ? 'New preset' : 'Edit preset details'}</h3>
    <p>6-max No-Limit Hold’em cash. Blinds use the same stake units. Leave unknown values blank. Enter 0 for a game without antes.</p>
    <div className="preflop-fields">
      <label>Preset name<input required maxLength={120} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label>Source<input value={draft.source} onChange={event => setDraft({ ...draft, source: event.target.value })} /></label>
      <label className="preflop-full-width">Description<textarea value={draft.description} rows={2}
        onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
      {numberFields.map(([key, label]) => <label key={key}>{label}
        <input type="number" min="0" step="any" inputMode="decimal" value={draft.config[key] ?? ''}
          onChange={event => setDraft({ ...draft, config: { ...draft.config, [key]: event.target.value ? Number(event.target.value) : null } })} />
      </label>)}
      <label className="preflop-full-width">Betting configuration
        <textarea rows={2} value={draft.config.betting} onChange={event => setDraft({ ...draft, config: { ...draft.config, betting: event.target.value } })} />
      </label>
    </div>
    <div className="preflop-toolbar">
      <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : creating ? 'Create preset' : 'Save preset'}</button>
      <button className="button" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  </form>
}

function downloadPreset(document: PresetDocument) {
  const blob = new Blob([exportPreflopPreset(document)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = window.document.createElement('a')
  link.href = url
  link.download = (document.metadata.name.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'preflop-preset') + '.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function PresetMetadataSummary({ metadata }: { metadata: PresetMetadata }) {
  const { stackBb, smallBlind, bigBlind, anteBb, rakePercent, rakeCapBb, betting } = metadata.config
  return <details className="preflop-decision-history">
    <summary>Preset details</summary>
    {metadata.description && <p>{metadata.description}</p>}
    {metadata.source && <p>{metadata.source}</p>}
    <dl className="preflop-metadata-summary">
      <div><dt>Game</dt><dd>6-max NLHE cash</dd></div>
      <div><dt>Stack</dt><dd>{stackBb === null ? 'Unspecified' : stackBb + ' bb'}</dd></div>
      <div><dt>Blinds</dt><dd>{smallBlind ?? 'Unspecified'} / {bigBlind ?? 'Unspecified'}</dd></div>
      <div><dt>Ante</dt><dd>{anteBb === null ? 'Unspecified' : anteBb + ' bb'}</dd></div>
      <div><dt>Rake</dt><dd>{rakePercent === null ? 'Unspecified' : rakePercent + '%'}</dd></div>
      <div><dt>Rake cap</dt><dd>{rakeCapBb === null ? 'Unspecified' : rakeCapBb + ' bb'}</dd></div>
      {betting && <div><dt>Betting configuration</dt><dd>{betting}</dd></div>}
    </dl>
  </details>
}

export function PreflopRangeManager({ repository, builtin, saved, cloudReady, onSelect }: {
  repository: PreflopRepository; builtin?: PreflopPreset; saved?: SavedPreflop | null; cloudReady: boolean; onSelect: (id: string) => void
}) {
  const [mode, setMode] = useState<ManagerScreen>({ screen: 'overview' })
  const [chosen, setChosen] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [message, setMessage] = useState('')
  const selected = saved && (saved.decisions.find(item => item.id === chosen) ?? orderDecisions(saved.decisions)[0])

  function cancel() {
    setMode({ screen: 'overview' })
    setProblem('')
    setMessage('')
  }

  function finish(id: string, status: string) {
    setMode({ screen: 'overview' })
    setMessage(status)
    onSelect(id)
  }

  async function perform(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setProblem('')
    setMessage('')
    try { await action() } catch (error) { setProblem(error instanceof Error ? error.message : 'Couldn’t update the preset.') }
    finally { setBusy(false) }
  }

  function startPreset(duplicate = false) {
    setProblem('')
    setMessage('')
    try {
      const original = duplicate ? saved ?? (builtin && fromLegacyPreset(builtin)) : null
      const metadata = original ? { ...original.metadata, name: original.metadata.name.slice(0, 115) + ' copy' }
        : { name: '', description: '', source: '', config: { ...emptyPreflopConfig } }
      setMode({ screen: 'metadata', id: crypto.randomUUID(), base: null, document: { metadata, decisions: original?.decisions ?? [] } })
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Couldn’t duplicate this preset.')
    }
  }

  function exportPreset() {
    setProblem('')
    try {
      const document = saved ?? (builtin && fromLegacyPreset(builtin))
      if (document) downloadPreset(document)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Couldn’t export the preset.')
    }
  }

  return <div className="preflop-manager-body">
    {mode.screen === 'overview' && <>
      <div className="preflop-toolbar">
        <button type="button" className="button small" disabled={!cloudReady || busy} onClick={() => startPreset()}>New preset</button>
        <button type="button" className="button small" disabled={!cloudReady || busy} onClick={() => { setMode({ screen: 'import' }); setProblem(''); setMessage('') }}>Import ranges</button>
        {(saved || builtin) && <>
          <button type="button" className="button small" disabled={!cloudReady || busy} onClick={() => startPreset(true)}>Duplicate preset</button>
          <button type="button" className="button small" onClick={exportPreset}>Export preset</button>
        </>}
      </div>
      {!cloudReady && <p>Custom range management is unavailable until the preset store loads.</p>}
      {builtin && <p>{builtin.name} is a read-only preset. Duplicate it to edit a copy.</p>}
      {saved && <>
        <PresetMetadataSummary metadata={saved.metadata} />
        <div className="preflop-toolbar">
          <button type="button" className="button small" disabled={busy} onClick={() => {
            setProblem('')
            setMessage('')
            setMode({ screen: 'metadata', id: saved.id, base: saved, document: saved })
          }}>Edit preset details</button>
          <button type="button" className="button small danger" disabled={busy} onClick={() => {
            if (window.confirm('Delete “' + saved.metadata.name + '” and all its decisions?')) void perform(async () => {
              await repository.remove(saved)
              finish('', 'Preset deleted.')
            })
          }}>Delete preset</button>
        </div>
        <div className="preflop-edit-section">
          <h3>Decisions</h3>
          {selected && <>
            <DecisionSelect decisions={saved.decisions} selected={selected.id} onSelect={setChosen} label="Decision to manage" />
            <p>{historySummary(selected.history)}</p>
          </>}
          <div className="preflop-toolbar">
            <button type="button" className="button small" disabled={busy} onClick={() => {
              setProblem('')
              setMessage('')
              setMode({ screen: 'decision', base: saved })
            }}>Add decision</button>
            {selected && <>
              <button type="button" className="button small" disabled={busy} onClick={() => {
                setProblem('')
                setMessage('')
                setMode({ screen: 'decision', base: saved, decision: selected })
              }}>Edit decision</button>
              <button type="button" className="button small danger" disabled={busy} onClick={() => {
                if (!window.confirm('Delete decision “' + selected.label + '”?')) return
                void perform(async () => {
                  await repository.save(saved.id, saved, { metadata: saved.metadata, decisions: saved.decisions.filter(item => item.id !== selected.id) },
                    { remove: [selected.id] })
                  setMessage('Decision deleted.')
                })
              }}>Delete decision</button>
            </>}
          </div>
        </div>
      </>}
    </>}
    {mode.screen === 'metadata' && <MetadataEditor metadata={mode.document.metadata} creating={!mode.base}
      busy={busy} onCancel={cancel} onSave={metadata => void perform(async () => {
        const saved = await repository.save(mode.id, mode.base, { metadata: readPresetMetadata(metadata), decisions: mode.document.decisions }, { metadata: true })
        finish(saved.id, 'Preset saved.')
      })} />}
    {mode.screen === 'decision' && <PreflopDecisionEditor initial={mode.decision} onCancel={cancel} onSave={async decision => {
      const base = mode.base
      const decisions = [...base.decisions.filter(item => item.id !== decision.id), decision]
      await repository.save(base.id, base, { metadata: base.metadata, decisions }, { upsert: [decision] })
      setChosen(decision.id)
      finish(base.id, 'Decision saved.')
    }} />}
    {mode.screen === 'import' && <PreflopRangeImporter repository={repository} target={saved ?? undefined}
      onDone={id => finish(id, 'Import saved.')} onCancel={cancel} />}
    {problem && <p className="error" role="alert">{problem}</p>}
    {message && <p role="status">{message}</p>}
  </div>
}
