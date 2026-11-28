import { cardText } from './cards.ts'
import {
  gtoLegalMoves, gtoMoveKey, gtoPlayer, playGtoMove, startGtoGame,
  type GtoGameConfig, type GtoGameState, type GtoPosition,
} from './gtoGame.ts'
import {
  colorForAction, preflopColors, preflopCombos, preflopPositions, summarizePreflopCombos, type PreflopAction,
} from './preflop.ts'

export type PreflopConfig = {
  players: 6
  stackBb: number | null
  smallBlind: number | null
  bigBlind: number | null
  anteBb: number | null
  rakePercent: number | null
  rakeCapBb: number | null
  betting: string
}

export type PresetMetadata = { name: string; description: string; source: string; config: PreflopConfig }
export type FrequencyBasis = 'conditional' | 'absolute' | 'unknown'
export type HistoryMove =
  | { kind: 'fold' | 'check' }
  | { kind: 'call' | 'all-in'; toBb?: number }
  | { kind: 'raise'; toBb: number }
export type StrategyMove = HistoryMove | { kind: 'source' }
export type HistoryStep = { actor: GtoPosition; move: HistoryMove }
export type EditableAction = PreflopAction & { move: StrategyMove }
export type LegacyContext = { spot: string; investedBb: number[] | null }
export type EditableDecision = {
  id: string
  label: string
  actor: GtoPosition
  history: HistoryStep[] | null
  legacy?: LegacyContext
  basis: FrequencyBasis
  actions: EditableAction[]
}
export type PresetDocument = { metadata: PresetMetadata; decisions: EditableDecision[] }
export type PresetSummary = {
  id: string
  revision: number
  configurationFingerprint: string
  strategyFingerprint: string
  metadata: PresetMetadata
}
export type SavedPreflop = PresetSummary & Pick<PresetDocument, 'decisions'>

export const emptyPreflopConfig: PreflopConfig = {
  players: 6, stackBb: null, smallBlind: null, bigBlind: null, anteBb: null, rakePercent: null, rakeCapBb: null, betting: '',
}
export const frequencyBases = {
  conditional: 'Conditional probabilities',
  absolute: 'Absolute range weights',
  unknown: 'Source weights · basis unspecified',
} satisfies Record<FrequencyBasis, string>

const moveNames = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise', 'all-in': 'All-in', source: 'Source action' }
export const preflopChipScale = 100
export const frequencyTolerance = 1e-9
export const isPreflopPosition = (value: unknown): value is GtoPosition => preflopPositions.some(position => position === value)
export const isPreflopBasis = (value: unknown): value is FrequencyBasis => value === 'conditional' || value === 'absolute' || value === 'unknown'
export const isPreflopId = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
export const exactComboText = (index: number) => {
  const [low, high] = preflopCombos[index]
  return cardText(high) + cardText(low)
}

export function preflopChips(bb: number) {
  const amount = Math.round(bb * preflopChipScale)
  if (!Number.isSafeInteger(amount * 6) || amount / preflopChipScale !== bb)
    throw new Error('Use amounts in increments of 0.01 bb.')
  return amount
}

export function inputRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + ' must be an object.')
  return value as Record<string, unknown>
}

function optionalNumber(value: unknown, label: string, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new Error(label + ' must be a number between ' + min + ' and ' + max + '.')
  return value
}

function inputText(value: unknown, label: string, required = false) {
  if (!required && (value === undefined || value === null)) return ''
  if (typeof value !== 'string' || (required && !value.trim())) throw new Error('Enter ' + label + '.')
  return value.trim()
}

export function readPresetMetadata(value: unknown): PresetMetadata {
  const input = inputRecord(value, 'Preset metadata')
  const config = input.config == null ? {} : inputRecord(input.config, 'Game configuration')
  const name = inputText(input.name, 'a preset name', true)
  if (name.length > 120) throw new Error('Use a preset name of at most 120 characters.')
  if (config.players !== undefined && config.players !== 6) throw new Error('Presets use six seats.')
  if (config.variant !== undefined && config.variant !== 'nlhe') throw new Error('Presets use No-Limit Texas Hold’em.')
  const smallBlind = optionalNumber(config.smallBlind, 'Small blind', Number.EPSILON)
  const bigBlind = optionalNumber(config.bigBlind, 'Big blind', Number.EPSILON)
  const stackBb = optionalNumber(config.stackBb, 'Starting stack', Number.EPSILON)
  const anteBb = optionalNumber(config.anteBb, 'Ante')
  if (smallBlind !== null && bigBlind !== null && smallBlind >= bigBlind)
    throw new Error('The small blind must be smaller than the big blind.')
  if (stackBb !== null && preflopChips(stackBb) <= preflopChipScale + preflopChips(anteBb ?? 0))
    throw new Error('The starting stack must cover the big blind and ante.')
  if (anteBb !== null) preflopChips(anteBb)
  return {
    name, description: inputText(input.description, 'a description'), source: inputText(input.source, 'a source'),
    config: { players: 6, stackBb, smallBlind, bigBlind, anteBb,
      rakePercent: optionalNumber(config.rakePercent, 'Rake percentage', 0, 100),
      rakeCapBb: optionalNumber(config.rakeCapBb, 'Rake cap'),
      betting: inputText(config.betting, 'a betting configuration') },
  }
}

export function presetGameConfig(config: PreflopConfig, key: string): GtoGameConfig | null {
  const { stackBb, smallBlind, bigBlind, anteBb } = config
  if (stackBb === null || smallBlind === null || bigBlind === null || anteBb === null) return null
  const sb = smallBlind / bigBlind
  const units = Math.round(sb * preflopChipScale)
  if (units <= 0 || units >= preflopChipScale || Math.abs(units / preflopChipScale - sb) > 1e-9) return null
  return { key, variant: 'nlhe', format: '6-max cash', unitsPerBb: preflopChipScale, stack: preflopChips(stackBb),
    smallBlind: units, bigBlind: preflopChipScale, ante: preflopChips(anteBb),
    rake: config.rakePercent === null || config.rakeCapBb === null ? null
      : { percent: config.rakePercent, cap: config.rakeCapBb * preflopChipScale } }
}

function readMove(value: unknown, allowSource: boolean): StrategyMove {
  const { kind, toBb } = inputRecord(value, 'Action')
  if (kind === 'source' && allowSource && toBb === undefined) return { kind }
  if ((kind === 'fold' || kind === 'check') && toBb === undefined) return { kind }
  if (kind === 'call' || kind === 'all-in' || kind === 'raise') {
    if (toBb === undefined && kind !== 'raise') return { kind }
    const amount = optionalNumber(toBb, 'Action total', 0.01)
    if (amount !== null) return { kind, toBb: preflopChips(amount) / preflopChipScale }
    if (kind === 'raise') throw new Error('Enter the raise-to total in bb.')
  }
  throw new Error('Use fold, check, call, raise, or all-in with the appropriate size.')
}

export const readStrategyMove = (value: unknown) => readMove(value, true)
export function readPreflopHistory(value: unknown): HistoryStep[] | null {
  if (value === null) return null
  if (!Array.isArray(value)) throw new Error('Provide a betting history array, or null if the history is unknown.')
  return value.map((step, index) => {
    const { actor, move } = inputRecord(step, 'History action ' + (index + 1))
    if (!isPreflopPosition(actor)) throw new Error('Unknown position in history action ' + (index + 1) + '.')
    const action = readMove(move, false)
    if (action.kind === 'source') throw new Error('A source label cannot be used as a history action.')
    return { actor, move: action }
  })
}

export function parseHistoryLines(text: string) {
  const steps = text.trim().split(/\s*[\n;]\s*/).filter(Boolean).map((line, i) => {
    const match = /^(UTG|MP|CO|BTN|SB|BB)\s+(fold|check|call|all-in|raise)(?:\s+(?:to\s+)?(\d+(?:\.\d+)?)(?:\s*bb)?)?$/i.exec(line.trim())
    if (!match) throw new Error('Invalid history line ' + (i + 1) + '. Example: UTG raise 2.5.')
    return { actor: match[1].toUpperCase(), move: { kind: match[2].toLowerCase(), ...(match[3] && { toBb: Number(match[3]) }) } }
  })
  return readPreflopHistory(steps)!
}

export const moveLabel = (move: StrategyMove) => moveNames[move.kind] + (
  'toBb' in move && move.toBb !== undefined ? ' to ' + move.toBb + ' bb' : ''
)
export const historyLine = ({ actor, move }: HistoryStep) =>
  actor + ' ' + move.kind + ('toBb' in move && move.toBb !== undefined ? ' ' + move.toBb : '')
export const historyText = (history: HistoryStep[] | null) => history?.map(historyLine).join('\n') ?? ''
export const historySummary = (history: HistoryStep[] | null) => history?.map(historyLine).join(' · ') || (history ? 'Before any action' : 'History unavailable')
export const historyKey = (steps: readonly HistoryStep[]) => 'preflop' + steps.map(({ actor, move }) =>
  '/' + actor + '-' + (move.kind === 'raise' ? 'raise-' + preflopChips(move.toBb) : move.kind)).join('')
export const decisionKey = ({ actor, history, legacy, id }: EditableDecision) =>
  history ? historyKey(history) + ':' + actor : 'source:' + (legacy?.spot ?? id)

export function buildEditableAction(move: StrategyMove, vector: Float64Array, label?: string): EditableAction {
  const name = label?.trim() || moveLabel(move)
  const color = move.kind === 'call' || move.kind === 'check' ? preflopColors.call
    : move.kind === 'fold' ? preflopColors.fold
    : move.kind === 'all-in' ? preflopColors.allIn
    : move.kind === 'raise' ? preflopColors.raise : colorForAction(name)
  return { label: name, color, move, comboFrequencies: vector, frequencies: summarizePreflopCombos(vector) }
}

export function toGtoMove(move: HistoryMove) {
  return move.kind === 'raise' ? { kind: 'raise' as const, to: preflopChips(move.toBb) } : { kind: move.kind }
}

function validateGameMove(game: GtoGameState, move: HistoryMove) {
  const resolved = toGtoMove(move)
  if (!gtoLegalMoves(game, resolved.kind === 'raise' ? [resolved.to] : [])
    .some(item => gtoMoveKey(item) === gtoMoveKey(resolved))) throw new Error(moveLabel(move) + ' is unavailable.')
  if (game.actor && (move.kind === 'call' || move.kind === 'all-in') && move.toBb !== undefined) {
    const player = gtoPlayer(game, game.actor)
    const stackTotal = player.stack + player.contributed
    const total = move.kind === 'call' ? Math.min(stackTotal, game.wager) : stackTotal
    if (total !== preflopChips(move.toBb)) throw new Error(moveLabel(move) + ' does not match the amount in this history.')
  }
  return resolved
}

// An incomplete configuration still has clockwise action, a 1 bb bring-in,
// known raise-to totals and irreversible folds. Stack-dependent checks use the full game.
function validatePartialDecision(decision: EditableDecision, config: PreflopConfig) {
  let pending: GtoPosition[] = [...preflopPositions]
  const folded = new Set<GtoPosition>()
  const invested = new Map<GtoPosition, number | null>(preflopPositions.map(position => [
    position, position === 'BB' ? 1 : position === 'SB'
      ? config.smallBlind !== null && config.bigBlind !== null ? config.smallBlind / config.bigBlind : null
      : 0,
  ]))
  let wager: number | null = 1
  let minRaise = 1
  let jammed = false
  const maximum = config.stackBb === null ? null : config.stackBb - (config.anteBb ?? 0)
  function checkMove(actor: GtoPosition, move: HistoryMove) {
    const paid = invested.get(actor)!
    if (paid !== null && wager !== null && (move.kind === 'check' ? paid < wager - frequencyTolerance
      : (move.kind === 'call' || move.kind === 'fold') && paid >= wager - frequencyTolerance))
      throw new Error(moveLabel(move) + ' is unavailable at this wager.')
    if (move.kind === 'raise' && (jammed || (wager !== null && move.toBb + frequencyTolerance < wager + minRaise)))
      throw new Error(moveLabel(move) + ' is below the minimum or follows an all-in.')
    if (move.kind === 'all-in' && (jammed || (wager !== null && move.toBb !== undefined && move.toBb <= wager)))
      throw new Error('Use Call for an all-in call.')
    if (maximum !== null && 'toBb' in move && move.toBb !== undefined && move.toBb > maximum + frequencyTolerance)
      throw new Error('The action exceeds the starting stack.')
    if (maximum !== null && config.anteBb !== null && move.kind === 'all-in' && move.toBb !== undefined &&
      Math.abs(move.toBb - maximum) > frequencyTolerance) throw new Error('The all-in total must match the stack after the ante.')
    if (move.kind === 'call' && move.toBb !== undefined && wager !== null && Math.abs(move.toBb - wager) > frequencyTolerance)
      throw new Error('Call total does not match the wager.')
  }
  for (const { actor, move } of decision.history ?? []) {
    if (pending[0] !== actor) throw new Error('History expected ' + (pending[0] ?? 'no further action') + ', found ' + actor + '.')
    checkMove(actor, move)
    pending.shift()
    if (move.kind === 'fold') folded.add(actor)
    if (move.kind === 'call') invested.set(actor, move.toBb ?? wager)
    if (move.kind === 'all-in' || move.kind === 'raise') {
      const to = move.toBb ?? null
      if (to !== null && wager !== null) minRaise = Math.max(minRaise, to - wager)
      invested.set(actor, to)
      wager = to
      jammed = move.kind === 'all-in'
      const index = preflopPositions.indexOf(actor)
      pending = [...preflopPositions.slice(index + 1), ...preflopPositions.slice(0, index)].filter(pos => !folded.has(pos))
    }
    if (folded.size === preflopPositions.length - 1) pending = []
  }
  if (pending[0] !== decision.actor)
    throw new Error('History leads to ' + (pending[0] ?? 'the end of preflop') + ', not ' + decision.actor + '.')
  for (const action of decision.actions) if (action.move.kind !== 'source') checkMove(decision.actor, action.move)
}

export function validateDecision(decision: EditableDecision, config: PreflopConfig) {
  if (!isPreflopId(decision.id) || !decision.label.trim() || decision.label.length > 160 || !isPreflopPosition(decision.actor) || !isPreflopBasis(decision.basis))
    throw new Error('A decision needs an ID, a label of at most 160 characters, a seat, and a frequency basis.')
  if (!decision.actions.length) throw new Error('Add at least one action.')
  const keys = new Set<string>()
  const labels = new Set<string>()
  const totals = new Float64Array(preflopCombos.length)
  for (const { move, label, comboFrequencies } of decision.actions) {
    const normalized = readStrategyMove(move)
    const key = normalized.kind === 'source' ? 'source:' + label : gtoMoveKey(toGtoMove(normalized))
    if (keys.has(key) || labels.has(label)) throw new Error('Duplicate action ' + label + '.')
    keys.add(key)
    labels.add(label)
    if (!label.trim() || label.length > 160) throw new Error('Use action labels of at most 160 characters.')
    if (decision.basis !== 'unknown' && move.kind === 'source') throw new Error('A combined source label needs the unspecified frequency basis.')
    if (comboFrequencies.length !== totals.length) throw new Error('Each action needs 1,326 combo values.')
    for (let i = 0; i < totals.length; i++) {
      const frequency = comboFrequencies[i]
      if (!Number.isFinite(frequency) || frequency < 0 || frequency > 1) throw new Error('Invalid frequency for ' + exactComboText(i) + '.')
      totals[i] += frequency
    }
  }
  const firstOverlap = totals.findIndex(total => total > 1 + frequencyTolerance)
  if (firstOverlap >= 0 && decision.basis !== 'unknown') throw new Error('Action totals exceed 100% for ' + exactComboText(firstOverlap) + '.')
  if (decision.history === null) return
  const gameConfig = presetGameConfig(config, 'custom')
  if (!gameConfig) {
    validatePartialDecision(decision, config)
    return
  }
  let game = startGtoGame(gameConfig)
  for (const { actor, move } of decision.history) {
    if (actor !== game.actor || game.phase !== 'betting')
      throw new Error('History expected ' + (game.actor ?? 'no further action') + ', found ' + actor + '.')
    game = playGtoMove(game, validateGameMove(game, move))
  }
  if (game.actor !== decision.actor || game.phase !== 'betting')
    throw new Error('History leads to ' + (game.actor ?? 'the end of preflop') + ', not ' + decision.actor + '.')
  for (const action of decision.actions) if (action.move.kind !== 'source') validateGameMove(game, action.move)
}

export function validatePreset(document: PresetDocument) {
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const decision of document.decisions) {
    try {
      const key = decisionKey(decision)
      if (ids.has(decision.id) || keys.has(key)) throw new Error('Duplicate decision ID or betting history.')
      validateDecision(decision, document.metadata.config)
      ids.add(decision.id)
      keys.add(key)
    } catch (error) {
      throw new Error(decision.label + ' — ' + (error instanceof Error ? error.message : 'Invalid decision.'))
    }
  }
}
