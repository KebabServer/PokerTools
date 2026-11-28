import { parseRange } from './ranges.ts'
import {
  fromLegacyPreflopOrder, legacyPreflopComboOrder, parsePreflopPresets, preflopComboIndex, preflopComboOrder,
  preflopCombos, preflopCombosByHand, preflopHands, preflopPositions, preflopSpotGroups, type PreflopPreset,
} from './preflop.ts'
import {
  buildEditableAction, decisionKey, emptyPreflopConfig, exactComboText, frequencyTolerance, inputRecord,
  isPreflopBasis, isPreflopId, isPreflopPosition, readPreflopHistory, readPresetMetadata, readStrategyMove,
  validateDecision, validatePreset, type EditableDecision, type HistoryStep, type PresetDocument, type PresetMetadata,
  type StrategyMove,
} from './preflopCustom.ts'

export const preflopFileFormat = 'PokerTools-preflop'
export type PreflopVectorOrder = typeof preflopComboOrder | typeof legacyPreflopComboOrder
export type PreflopWeightFormat = 'percent' | 'fraction'

export function readPreflopVector(value: unknown, order: PreflopVectorOrder) {
  if (!Array.isArray(value) || value.length !== preflopCombos.length) throw new Error('Expected 1,326 combo values.')
  const vector = Float64Array.from(value, (weight: unknown, index) => {
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1)
      throw new Error('Combo value ' + (index + 1) + ' must be between 0 and 1.')
    return weight
  })
  return order === legacyPreflopComboOrder ? fromLegacyPreflopOrder(vector) : vector
}

export function parseWeightedPreflopRange(text: string, weightFormat: PreflopWeightFormat = 'percent') {
  const tokens = text.trim().replace(/[–—]/g, '-').replace(/\s*([-:])\s*/g, '$1').split(/[\s,]+/).filter(Boolean)
  const vector = new Float64Array(preflopCombos.length)
  const provided = new Uint8Array(vector.length)
  for (const token of tokens) {
    const match = /^([^:]+)(?::((?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?)?$/i.exec(token)
    if (!match) throw new Error('Invalid weight in ' + token + '.')
    const usePercent = weightFormat === 'percent' || match[3] === '%'
    const max = usePercent ? 100 : 1
    const weight = match[2] === undefined ? max : Number(match[2])
    if (!Number.isFinite(weight) || weight < 0 || weight > max)
      throw new Error('Use a ' + (usePercent ? 'percentage from 0 to 100' : 'fraction from 0 to 1') + ' in ' + token + '.')
    const value = weight / max
    for (const { cards: [low, high] } of parseRange(match[1]).combos) {
      const index = preflopComboIndex(low, high)
      if (provided[index] && vector[index] !== value) throw new Error('Conflicting weights for ' + exactComboText(index) + '.')
      vector[index] = value
      provided[index] = 1
    }
  }
  return vector
}

export function formatWeightedPreflopRange(vector: Float64Array, weightFormat: PreflopWeightFormat = 'percent') {
  function token(name: string, frequency: number) {
    if (frequency === 1) return name
    if (weightFormat === 'fraction') return name + ':' + frequency
    // Keep ordinary percentages readable. Preset JSON is the lossless vector export.
    return name + ':' + Number((frequency * 100).toPrecision(15)).toString()
  }
  return preflopCombosByHand.flatMap((indices, hand) => {
    const first = vector[indices[0]]
    if (indices.every(index => vector[index] === first)) return first > 0 ? [token(preflopHands[hand], first)] : []
    return indices.flatMap(index => vector[index] > 0 ? [token(exactComboText(index), vector[index])] : [])
  }).join(', ')
}

export function parseActionWeights(text: string, order: PreflopVectorOrder, weightFormat: PreflopWeightFormat = 'percent') {
  const source = text.trim()
  if (source.startsWith('[')) {
    let vector: unknown
    try { vector = JSON.parse(source) } catch { throw new Error('Invalid JSON frequency vector.') }
    return readPreflopVector(vector, order)
  }
  if (source && /^[\d.,\s+eE-]+$/.test(source))
    return readPreflopVector(source.split(/[\s,]+/).filter(Boolean).map(Number), order)
  return parseWeightedPreflopRange(source, weightFormat)
}

type BasicStrategy = { label: string; move: StrategyMove }
export const decisionMetadata = (decision: EditableDecision) => ({
  id: decision.id, key: decisionKey(decision), label: decision.label, actor: decision.actor,
  history: decision.history, legacy: decision.legacy ?? null, basis: decision.basis,
  actions: decision.actions.map(({ label, move }): BasicStrategy => ({ label, move })),
})
export const wireDecision = (decision: EditableDecision) => ({
  ...decisionMetadata(decision), vectors: decision.actions.map(action => [...action.comboFrequencies]),
})

function readLegacyContext(value: unknown) {
  if (value == null) return undefined
  const { spot, investedBb } = inputRecord(value, 'TSV context')
  if (typeof spot !== 'string' || !spot.trim() ||
    (investedBb !== null && (!Array.isArray(investedBb) || investedBb.length !== preflopPositions.length ||
      investedBb.some(amount => typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0)))) {
    throw new Error('Invalid original TSV context.')
  }
  return { spot, investedBb: investedBb as number[] | null }
}

function decisionFromJson(value: unknown, order: PreflopVectorOrder, wire = false): EditableDecision {
  const row = inputRecord(value, 'Decision')
  const label = row.label
  if (typeof label !== 'string' || !label.trim() || !isPreflopPosition(row.actor) || !isPreflopBasis(row.basis))
    throw new Error('A decision needs a label, acting position and frequency basis.')
  if (row.id !== undefined && !isPreflopId(row.id)) throw new Error('Invalid decision ID in ' + label + '.')
  if (!Array.isArray(row.actions)) throw new Error('Provide an action list for ' + label + '.')
  const vectors = row.vectors
  if (wire && (!Array.isArray(vectors) || vectors.length !== row.actions.length))
    throw new Error('Action vectors do not match ' + label + '.')
  return {
    id: row.id ?? crypto.randomUUID(), label: label.trim(), actor: row.actor, history: readPreflopHistory(row.history),
    legacy: readLegacyContext(row.legacy), basis: row.basis,
    actions: row.actions.map((item, index) => {
      const { move, label, frequencies, range } = inputRecord(item, 'Strategy action')
      const parsed = readStrategyMove(move)
      if (label !== undefined && (typeof label !== 'string' || !label.trim())) throw new Error('Action labels must contain text.')
      if (parsed.kind === 'source' && typeof label !== 'string') throw new Error('Enter the original source action label.')
      if (!wire && frequencies !== undefined && range !== undefined) throw new Error('Use either frequencies or range per action.')
      const vector = wire ? readPreflopVector((vectors as unknown[])[index], order)
        : typeof range === 'string' ? parseWeightedPreflopRange(range) : readPreflopVector(frequencies, order)
      return buildEditableAction(parsed, vector, label as string | undefined)
    }),
  }
}

export const readStoredDecision = (row: unknown) => decisionFromJson(row, preflopComboOrder, true)

const spotLabels = new Map(preflopSpotGroups.flatMap(group =>
  group.spots.map(spot => [spot.id, spot.label + ' · ' + group.label] as const)))

function sourceHistory(spot: string, actor: EditableDecision['actor'], invested: number[] | null, smallBlind: number | null): HistoryStep[] | null {
  if (!invested || smallBlind === null) return null
  const [stage, opener, responder] = spot.split('/')
  if (!isPreflopPosition(opener) || !isPreflopPosition(responder)) return null
  const open = preflopPositions.indexOf(opener), response = preflopPositions.indexOf(responder)
  const expected = [0, 0, 0, 0, smallBlind, 1]
  if (stage !== '2Bet') expected[open] = invested[open]
  if (stage === '4Bet') expected[response] = invested[response]
  if (expected.some((amount, i) => amount !== invested[i]) || (stage !== '2Bet' && invested[open] <= 1)) return null
  const until = stage === '2Bet' ? open : response + Number(stage === '4Bet')
  const history = preflopPositions.slice(0, until).map((position, i): HistoryStep => ({
    actor: position, move: stage !== '2Bet' && (i === open || i === response)
      ? { kind: 'raise', toBb: invested[i] } : { kind: 'fold' },
  }))
  if (stage === '4Bet') history.push(...preflopPositions.slice(response + 1).map(position => ({
    actor: position, move: { kind: 'fold' } as const,
  })))
  if (actor !== (stage === '3Bet' ? responder : opener)) return null
  return history
}

function sourceMove(label: string): StrategyMove {
  const raise = /^(?:Raise |R)(\d+(?:\.\d+)?)bb$/i.exec(label)
  if (raise) return { kind: 'raise', toBb: Number(raise[1]) }
  switch (label.toLowerCase()) {
    case 'call': return { kind: 'call' }
    case 'check': return { kind: 'check' }
    case 'fold': return { kind: 'fold' }
    case 'all in': case 'all-in': return { kind: 'all-in' }
    default: return { kind: 'source' }
  }
}

// Deterministic IDs make the same imported source spots identifiable across exports.
function legacyDecisionId(spot: string) {
  const index = [...spotLabels.keys()].indexOf(spot)
  return '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0')
}

export function fromLegacyPreset(preset: PreflopPreset): PresetDocument {
  const openingContexts = [...preset.contexts].filter(([spot]) => spot.startsWith('2Bet/')).map(([, context]) => context.investedBb)
  const observed = openingContexts[0]?.[4]
  const smallBlind = observed !== undefined && observed > 0 && observed < 1 && openingContexts.every(invested =>
    invested?.slice(0, 4).every(amount => amount === 0) && invested[4] === observed && invested[5] === 1) ? observed : null
  const metadata = readPresetMetadata({ name: preset.name, source: 'PokerTools preflop TSV',
    config: { ...emptyPreflopConfig, smallBlind, bigBlind: smallBlind === null ? null : 1 } })
  const decisions = [...preset.ranges].flatMap(([spot, rows]): EditableDecision[] => {
    if (!rows.length) return []
    const context = preset.contexts.get(spot)
    const actor = context?.actor === 'HJ' ? 'MP' : context?.actor || spot.split('/')[spot.startsWith('3Bet/') ? 2 : 1]
    if (!isPreflopPosition(actor)) throw new Error('Unknown acting position in ' + spot + '.')
    const investedBb = context?.investedBb ?? null
    const decision: EditableDecision = { id: legacyDecisionId(spot), label: spotLabels.get(spot) ?? spot, actor,
      history: sourceHistory(spot, actor, investedBb, smallBlind), legacy: { spot, investedBb }, basis: 'unknown',
      actions: rows.map(action => ({ ...action, move: sourceMove(action.label) })),
    }
    try {
      validateDecision(decision, metadata.config)
    } catch (error) {
      if (decision.history === null) throw error
      // Preserve a questionable context as a source row without a reconstructed path.
      decision.history = null
    }
    return [decision]
  })
  const result = { metadata, decisions }
  validatePreset(result)
  return result
}

export function readPreflopImport(text: string, target?: PresetMetadata): PresetDocument[] {
  const source = text.trim()
  if (!source) throw new Error('Choose a file or paste range data.')
  if (!source.startsWith('{')) return parsePreflopPresets(source).map(fromLegacyPreset)
  let parsed: unknown
  try { parsed = JSON.parse(source) } catch { throw new Error('Invalid preset JSON.') }
  const { format, version, comboOrder, preset, decisions } = inputRecord(parsed, 'Preset file')
  if (format !== preflopFileFormat || version !== 1) throw new Error('Expected PokerTools-preflop format version 1.')
  if (comboOrder !== preflopComboOrder && comboOrder !== legacyPreflopComboOrder) throw new Error('Unknown or missing combo order.')
  if (!Array.isArray(decisions)) throw new Error('Provide a decisions array.')
  const metadata = preset == null && target ? target : readPresetMetadata(preset)
  const document = { metadata, decisions: decisions.map(row => decisionFromJson(row, comboOrder)) }
  validatePreset(document)
  return [document]
}

export function preflopPresetFile({ metadata, decisions }: PresetDocument) {
  return { format: preflopFileFormat, version: 1, comboOrder: preflopComboOrder, preset: metadata,
    decisions: decisions.map(decision => {
      const { key, vectors, actions, ...fields } = wireDecision(decision)
      return { ...fields, actions: actions.map((action, index) => ({ ...action, frequencies: vectors[index] })) }
    }),
  }
}

export const exportPreflopPreset = (document: PresetDocument) => JSON.stringify(preflopPresetFile(document)) + '\n'

export function hasOverlappingSource(decision: EditableDecision) {
  return decision.basis === 'unknown' && preflopCombos.some((_, i) =>
    decision.actions.reduce((sum, action) => sum + action.comboFrequencies[i], 0) > 1 + frequencyTolerance)
}
