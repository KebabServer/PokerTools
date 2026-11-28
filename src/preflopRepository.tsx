import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { supabase } from './library.ts'
import { parsePreflopPresets, preflopStudyPath, type PreflopPreset } from './preflop.ts'
import { readStudyFile } from './studyFiles.ts'
import { studyFingerprint } from './gtoCatalog.ts'
import { inputRecord, isPreflopId, readPresetMetadata, validatePreset, type EditableDecision, type PresetDocument,
  type PresetSummary, type SavedPreflop } from './preflopCustom.ts'
import { readStoredDecision, wireDecision } from './preflopImport.ts'

type BuiltinRanges = { presets: PreflopPreset[]; fingerprint: string }
type Details = { revision: number; preset: SavedPreflop | null }
type Snapshot = {
  builtins?: BuiltinRanges | null
  custom?: PresetSummary[]
  customProblem: boolean
  details: ReadonlyMap<string, Details>
}
type Patch = { metadata?: boolean; upsert?: readonly EditableDecision[]; remove?: readonly string[] }

function client() {
  if (!supabase) throw new Error('Supabase is required for custom preflop presets.')
  return supabase
}

function readSummary(value: unknown): PresetSummary {
  const row = inputRecord(value, 'Saved preset')
  const { id, revision, configuration_fingerprint, strategy_fingerprint } = row
  if (!isPreflopId(id) || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 ||
    typeof configuration_fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(configuration_fingerprint) ||
    typeof strategy_fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(strategy_fingerprint)) throw new Error('Invalid saved preset revision.')
  return { id, revision, metadata: readPresetMetadata(row.metadata),
    configurationFingerprint: configuration_fingerprint, strategyFingerprint: strategy_fingerprint }
}

const pageSize = 50

export async function listSavedPreflopPage(after: string | undefined, signal: AbortSignal, limit = pageSize) {
  const { data, error } = await client().rpc('preflop_preset_list', { p_after: after ?? null, p_limit: limit }).abortSignal(signal)
  if (error?.code === 'PGRST202') return null
  if (error) throw new Error(error.message)
  if (!Array.isArray(data)) throw new Error('Couldn’t read the list of preflop presets.')
  return data.map(readSummary)
}

export async function getSavedPreflop(id: string, signal: AbortSignal): Promise<SavedPreflop> {
  const { data, error } = await client().rpc('preflop_preset_get', { p_id: id }).abortSignal(signal)
  if (error) throw new Error(error.message)
  const row = inputRecord(data, 'Saved preset')
  if (!Array.isArray(row.decisions)) throw new Error('Missing saved preflop decisions.')
  const preset = { ...readSummary(row), decisions: row.decisions.map(readStoredDecision) }
  validatePreset(preset)
  return preset
}

function createRepository() {
  const listeners = new Set<() => void>()
  let state: Snapshot = { details: new Map(), customProblem: false }
  let loadingBuiltins: Promise<void> | undefined, loadingCustom: Promise<void> | undefined
  const loadingDetails = new Set<string>()
  let mutation = 0

  function update(change: Partial<Snapshot>) {
    state = { ...state, ...change }
    for (const listener of listeners) listener()
  }

  function refreshBuiltins() {
    if (state.builtins || loadingBuiltins) return
    const signal = new AbortController().signal
    loadingBuiltins = readStudyFile(preflopStudyPath, signal).then(async text => {
      update({ builtins: { presets: parsePreflopPresets(text), fingerprint: await studyFingerprint(text) } })
    }).catch(() => update({ builtins: null })).finally(() => { loadingBuiltins = undefined })
  }

  function refreshCustom() {
    if (loadingCustom) return
    const generation = mutation
    const signal = new AbortController().signal
    loadingCustom = (async () => {
      const all: PresetSummary[] = []
      let after: string | undefined
      for (;;) {
        const page = await listSavedPreflopPage(after, signal)
        if (page === null) throw new Error('The custom presets migration is unavailable.')
        all.push(...page)
        if (page.length < pageSize) break
        const last = page.at(-1)!.id
        if (after !== undefined && last <= after) throw new Error('The preset list did not advance.')
        after = last
      }
      if (generation !== mutation) return
      const details = new Map([...state.details].filter(([id, detail]) =>
        all.some(summary => summary.id === id && summary.revision === detail.revision)))
      update({ custom: all, details, customProblem: false })
    })().catch(() => {
      if (generation === mutation) update({ customProblem: true })
    }).finally(() => {
      loadingCustom = undefined
      if (generation !== mutation) refreshCustom()
    })
  }

  function publish(preset: SavedPreflop) {
    const current = state.custom?.find(item => item.id === preset.id)
    if (current && current.revision > preset.revision) return
    const { decisions: _, ...summary } = preset
    update({
      custom: [...(state.custom ?? []).filter(item => item.id !== preset.id), summary],
      details: new Map(state.details).set(preset.id, { revision: preset.revision, preset }),
    })
  }

  function load(summary: PresetSummary) {
    const key = summary.id + ':' + summary.revision
    if (loadingDetails.has(key)) return
    loadingDetails.add(key)
    const generation = mutation
    void getSavedPreflop(summary.id, new AbortController().signal).then(preset => {
      if (generation !== mutation && !state.custom?.some(item => item.id === preset.id)) return
      if (preset.revision > (state.custom?.find(item => item.id === preset.id)?.revision ?? 0)) mutation++
      publish(preset)
    }).catch(() => {
      const current = state.custom?.find(item => item.id === summary.id)
      if (current?.revision === summary.revision)
        update({ details: new Map(state.details).set(summary.id, { revision: summary.revision, preset: null }) })
    }).finally(() => loadingDetails.delete(key))
  }

  async function save(id: string, before: PresetSummary | null, document: PresetDocument, patch: Patch = {}) {
    const metadata = readPresetMetadata(document.metadata)
    validatePreset({ ...document, metadata })
    const { data, error } = await client().rpc('preflop_preset_write', {
      p_id: id, p_expected_revision: before?.revision ?? null,
      p_metadata: !before || patch.metadata ? metadata : null,
      p_upserts: (before ? patch.upsert ?? [] : document.decisions).map(wireDecision),
      p_remove: patch.remove ?? [],
    })
    if (error) {
      if (error.code === '40001' || error.code === '23505') refreshCustom()
      throw new Error(error.message)
    }
    const preset = { ...readSummary(data), decisions: document.decisions }
    mutation++
    publish(preset)
    return preset
  }

  async function remove(preset: PresetSummary) {
    const { data, error } = await client().rpc('preflop_preset_delete', { p_id: preset.id, p_expected_revision: preset.revision })
    if (error) throw new Error(error.message)
    if (!data) {
      refreshCustom()
      throw new Error('The preset changed or is unavailable. Reopen it before deleting.')
    }
    mutation++
    const details = new Map(state.details)
    details.delete(preset.id)
    update({ custom: state.custom?.filter(item => item.id !== preset.id), details })
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    refresh() { refreshBuiltins(); refreshCustom() },
    load, save, remove,
  }
}

export type PreflopRepository = ReturnType<typeof createRepository>
const preflopRepository = createContext<PreflopRepository | null>(null)

export function PreflopRepositoryProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const [repository] = useState(createRepository)
  useEffect(() => {
    if (!active) return
    const refresh = () => { if (!document.hidden) repository.refresh() }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active, repository])
  return <preflopRepository.Provider value={repository}>{children}</preflopRepository.Provider>
}

export const builtinPresetKey = (name: string) => 'builtin/' + name

export function usePreflopRanges(selected: string) {
  const repository = useContext(preflopRepository)
  if (!repository) throw new Error('The preflop repository is unavailable.')
  const state = useSyncExternalStore(repository.subscribe, repository.getSnapshot)
  const builtins = state.builtins?.presets ?? []
  const custom = state.custom ?? []
  const builtin = builtins.find(item => builtinPresetKey(item.name) === selected)
  const summary = custom.find(item => item.id === selected)
  const details = summary && state.details.get(summary.id)
  const saved = summary && details?.revision === summary.revision ? details.preset : undefined

  useEffect(() => {
    if (summary && saved === undefined) repository.load(summary)
  }, [repository, summary, saved])

  return { repository, state, builtins, custom, builtin, summary, saved }
}
