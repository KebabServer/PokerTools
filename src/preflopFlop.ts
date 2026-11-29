import { mapSuitCard, suitPermutations } from './cards.ts'
import { flopReportGroups, type FlopReportGroup } from './flopReportCatalog.ts'
import { preflopCombos, preflopPositions, type PreflopAction, type PreflopPreset } from './preflop.ts'
import type { FlopReport } from './flopReport.ts'

type Position = typeof preflopPositions[number]
type Pot = 'srp' | '3bet' | '4bet'
export const generalFlopRangePreset = 'GTOw 500nl 2.5 General'
const sourceRounding = .00501

export function flopStudySpot(spotId: string) {
  const [kind, first, second] = spotId.split('/')
  if (!['2Bet', '3Bet', '4Bet'].includes(kind)) return null
  const pot: Pot = kind === '2Bet' ? 'srp' : kind === '3Bet' ? '3bet' : '4bet'
  const opener = preflopPositions.find(position => position === first)
  const responder = pot === 'srp' ? 'BB' : preflopPositions.find(position => position === second)
  if (!opener || !responder || preflopPositions.indexOf(opener) >= preflopPositions.indexOf(responder)) return null
  const openerIp = opener !== 'SB' && (responder === 'SB' || responder === 'BB')
  const aggressorIp = pot === '3bet' ? !openerIp : openerIp
  const groupId: FlopReportGroup = pot === 'srp' ? 'srp' : `${pot}-${aggressorIp ? 'ip' : 'oop'}`
  const group = flopReportGroups.find(item => item.id === groupId)!
  const matchupId = [opener, responder].map(position => position === 'BTN' ? 'bu' : position.toLowerCase()).join('-')
  const matchup = group.matchups.find(item => item.id === matchupId)
  const positions: [Position, Position] = openerIp ? [responder, opener] : [opener, responder]
  return { pot, groupId, matchup, opener, responder, positions,
    label: opener + ' vs ' + responder + ' · ' + (pot === 'srp' ? 'Single-raised pot' : pot === '3bet' ? '3-bet pot' : '4-bet pot') }
}

export type FlopStudySpot = NonNullable<ReturnType<typeof flopStudySpot>>
export type FlopRanges = { weights: [Float64Array, Float64Array]; line: string }
export type FlopRangeResult = { ranges: FlopRanges } | { reason: string }

function rowAt(preset: PreflopPreset, spotId: string, actor: Position, invested: readonly number[]) {
  const context = preset.contexts.get(spotId)
  const reportedActor = context?.actor === 'HJ' ? 'MP' : context?.actor
  return reportedActor === actor && context?.investedBb?.every((value, i) => value === invested[i])
    ? preset.ranges.get(spotId) ?? [] : []
}

function sumWeights(actions: readonly PreflopAction[]) {
  const weights = new Float64Array(preflopCombos.length)
  for (const action of actions) action.comboFrequencies.forEach((frequency, id) => { weights[id] += frequency })
  return weights
}

function readSize(label: string, pattern: RegExp) {
  const amount = Number(pattern.exec(label)?.[1])
  return Number.isFinite(amount) && amount > 0 ? amount : null
}

const directRaise = /^(?:Raise |R)(\d+(?:\.\d+)?)bb$/
const plannedRaise = /^R(\d+(?:\.\d+)?)bb\/(?:AI|C|F)$/
const plannedReraise = /^R\/R(\d+(?:\.\d+)?)bb$/

export function preflopFlopRanges(preset: PreflopPreset, spot: FlopStudySpot): FlopRangeResult {
  const { opener, responder, pot, positions } = spot
  const openerIndex = preflopPositions.indexOf(opener)
  const responderIndex = preflopPositions.indexOf(responder)
  const plans = preset.name === generalFlopRangePreset
  const blinds = [0, 0, 0, 0, .5, 1]
  const responseId = `3Bet/${opener}/${responder}`
  const reactionId = `4Bet/${opener}/${responder}`
  const facingOpen = preset.contexts.get(responseId)?.investedBb?.[openerIndex]
  const open = rowAt(preset, `2Bet/${opener}/${opener}`, opener, blinds)
    .find(action => readSize(action.label, directRaise) === facingOpen)
  if (!open || !facingOpen) return { reason: 'This preset has no opening range matching the recorded response size.' }
  const opened = blinds.slice()
  opened[openerIndex] = facingOpen
  const response = rowAt(preset, responseId, responder, opened)
  const finish = (openWeights: Float64Array, responseWeights: Float64Array, line: string): FlopRangeResult => {
    if (!openWeights.some(Boolean) || !responseWeights.some(Boolean)) return { reason: 'A required action has an empty combo range.' }
    return { ranges: { line, weights: positions[0] === opener ? [openWeights, responseWeights] : [responseWeights, openWeights] } }
  }
  const line = `${opener} opens to ${facingOpen} bb`
  if (pot === 'srp') {
    const call = response.find(action => action.label === 'Call')
    return call ? finish(open.comboFrequencies, call.comboFrequencies, line + ` · ${responder} calls`)
      : { reason: 'This preset has no matching call range for the single-raised pot.' }
  }

  const facingThreeBet = preset.contexts.get(reactionId)?.investedBb?.[responderIndex]
  const raiseSizes = new Set(response.map(action =>
    readSize(action.label, directRaise) ?? (plans ? readSize(action.label, plannedRaise) : null)).filter(size => size !== null))
  if (!facingThreeBet || !raiseSizes.has(facingThreeBet)) return { reason: 'This preset does not record both ranges for the same 3-bet size.' }
  const threeBets = response.filter(action => readSize(action.label, directRaise) === facingThreeBet ||
    (plans && (readSize(action.label, plannedRaise) === facingThreeBet ||
      (raiseSizes.size === 1 && readSize(action.label, plannedReraise) !== null))))
  const threeBetWeights = sumWeights(threeBets)
  if (threeBetWeights.some(weight => weight > 1 + sourceRounding))
    return { reason: 'The exported 3-bet ranges overlap.' }

  const reraised = opened.slice()
  reraised[responderIndex] = facingThreeBet
  const reaction = rowAt(preset, reactionId, opener, reraised)
  // General exports explicit absolute plans. Check the continuing plans against
  // the opening weights: an inconsistent fold vector cannot reach the flop.
  // For simpler exports, the full partition verifies the absolute weight basis.
  const continuation = plans ? reaction.filter(action => !action.label.endsWith('/F')) : reaction
  if (!continuation.length || sumWeights(continuation).some((weight, i) => {
    const opening = open.comboFrequencies[i]
    return (weight > 0 && opening === 0) ||
      (plans ? weight - opening > sourceRounding : Math.abs(weight - opening) > sourceRounding)
  })) return { reason: 'The opener’s response cannot be matched to the exported opening range.' }

  const threeBetLine = line + ` · ${responder} raises to ${facingThreeBet} bb`
  if (pot === '3bet') {
    const call = reaction.find(action => action.label === 'Call' || (plans && action.label === `R${facingOpen}bb/C`))
    return call ? finish(call.comboFrequencies, threeBetWeights, threeBetLine + ` · ${opener} calls`)
      : { reason: 'The opener’s exact call range is missing.' }
  }

  const fourBets = reaction.flatMap(action => {
    const size = readSize(action.label, directRaise) ?? (plans ? readSize(action.label, plannedReraise) : null)
    return size === null ? [] : [{ action, size }]
  })
  const call = plans ? response.find(action => action.label === `R${facingThreeBet}bb/C`) : undefined
  if (fourBets.length !== 1 || !call) return { reason: 'This preset lacks a single recorded 4-bet size and the 3-bettor’s exact call range.' }
  const [fourBet] = fourBets
  return finish(fourBet.action.comboFrequencies, call.comboFrequencies,
    threeBetLine + ` · ${opener} raises to ${fourBet.size} bb · ${responder} calls`)
}

export function alternativeFlopRanges(presets: readonly PreflopPreset[], selected: PreflopPreset, spot: FlopStudySpot) {
  for (const preset of presets) {
    if (preset === selected) continue
    const result = preflopFlopRanges(preset, spot)
    if ('ranges' in result) return { preset: preset.name, ranges: result.ranges }
  }
  return null
}

const boardKey = (cards: readonly number[]) => [...cards].sort((a, b) => a - b).join(':')

export function findFlopReportBoard(report: FlopReport, board: readonly number[]) {
  const rows = report.groups.flatMap(group => group.boards)
  const key = boardKey(board)
  const exact = rows.find(row => boardKey(row.cards) === key)
  if (exact) return { row: exact, suitMapped: false }

  // Published reports use representative suit patterns. A single permutation
  // must map the whole board, so different two-tone rank patterns stay distinct.
  const equivalents = new Set(suitPermutations.map(permutation => boardKey(board.map(card => mapSuitCard(card, permutation)))))
  const row = rows.find(item => equivalents.has(boardKey(item.cards)))
  return row ? { row, suitMapped: true } : null
}
