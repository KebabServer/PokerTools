import { deck, evaluate } from './cards.ts'
import { preflopCombos, preflopCombosByHand, preflopHands } from './preflop.ts'

type Pair<T> = [T, T]
export type FlopEquityInput = { board: number[]; weights: Pair<Float64Array> }
type EquityCombo = { id: number; equity: number }
export type HandEquity = { hand: string; equity: number; combos: EquityCombo[] }
export type FlopEquitySide = { equity: number; hands: HandEquity[] }
export type FlopEquityResult = { players: Pair<FlopEquitySide> }
type Hand = { id: number; a: number; b: number; weight: Pair<number>; score: number }
type Mass = { total: Pair<number>; byCard: Pair<Float64Array> }

const newMass = (): Mass => ({ total: [0, 0], byCard: [new Float64Array(52), new Float64Array(52)] })

function resetMass(mass: Mass) {
  mass.total.fill(0)
  mass.byCard[0].fill(0)
  mass.byCard[1].fill(0)
}

function addHand(mass: Mass, { a, b, weight }: Hand) {
  for (const player of [0, 1]) {
    mass.total[player] += weight[player]
    mass.byCard[player][a] += weight[player]
    mass.byCard[player][b] += weight[player]
  }
}

function compatibleMass(mass: Mass, player: number, { a, b }: Hand, intersection: number) {
  return Math.max(0, mass.total[player] - mass.byCard[player][a] - mass.byCard[player][b] + intersection)
}

export function calculateFlopRangeEquity({ board, weights }: FlopEquityInput, report = (_progress: number) => {}) : FlopEquityResult {
  if (board.length !== 3 || new Set(board).size !== 3 || board.some(card => !deck.includes(card)))
    throw new Error('Choose three different flop cards.')
  if (weights.length !== 2 || weights.some(range => range.length !== preflopCombos.length ||
    range.some(weight => !Number.isFinite(weight) || weight < 0))) throw new Error('Invalid weighted ranges.')

  const unblocked = preflopCombos.flatMap(([a, b], id): Hand[] => (
    !board.includes(a) && !board.includes(b) && (weights[0][id] > 0 || weights[1][id] > 0)
      ? [{ id, a, b, weight: [weights[0][id], weights[1][id]], score: 0 }] : []
  ))
  const root = [unblocked.filter(hand => hand.weight[0] > 0), unblocked.filter(hand => hand.weight[1] > 0)]
  const hands = unblocked.filter(hand => {
    for (const player of [0, 1]) {
      if (hand.weight[player] && !root[1 - player].some(other =>
        other.a !== hand.a && other.a !== hand.b && other.b !== hand.a && other.b !== hand.b)) hand.weight[player] = 0
    }
    return hand.weight.some(Boolean)
  })
  if (!hands.length) throw new Error('No compatible private hands remain on this flop.')

  const values = [new Float64Array(preflopCombos.length), new Float64Array(preflopCombos.length)]
  const masses = [new Float64Array(preflopCombos.length), new Float64Array(preflopCombos.length)]
  const full = newMass(), weaker = newMass(), tied = newMass()
  const available = deck.filter(card => !board.includes(card))
  const runoutCount = available.length * (available.length - 1) / 2
  const seven = [...board, 0, 0, 0, 0]
  const active: Hand[] = []
  let completed = 0
  for (let i = 0; i < available.length - 1; i++) for (let j = i + 1; j < available.length; j++) {
    const turn = available[i], river = available[j]
    seven[3] = turn
    seven[4] = river
    active.length = 0
    resetMass(full)
    resetMass(weaker)
    for (const hand of hands) {
      if (hand.a === turn || hand.b === turn || hand.a === river || hand.b === river) continue
      seven[5] = hand.a
      seven[6] = hand.b
      hand.score = evaluate(seven)
      active.push(hand)
      addHand(full, hand)
    }
    active.sort((a, b) => a.score - b.score)
    // Walk equal-rank groups in score order. Card totals subtract opponents
    // holding either of our cards, then add the doubly-subtracted same combo.
    for (let start = 0; start < active.length;) {
      let end = start
      resetMass(tied)
      while (end < active.length && active[end].score === active[start].score) addHand(tied, active[end++])
      for (let k = start; k < end; k++) {
        const hand = active[k]
        for (const player of [0, 1]) {
          if (!hand.weight[player]) continue
          const other = 1 - player
          const mass = compatibleMass(full, other, hand, hand.weight[other])
          const win = compatibleMass(weaker, other, hand, 0)
          const tie = compatibleMass(tied, other, hand, hand.weight[other])
          masses[player][hand.id] += mass
          values[player][hand.id] += Math.min(mass, win + tie / 2)
        }
      }
      while (start < end) addHand(weaker, active[start++])
    }
    if (++completed % 64 === 0 || completed === runoutCount) report(completed / runoutCount)
  }

  function results(player: number): FlopEquitySide {
    let rangeValue = 0, rangeMass = 0
    const classes = preflopCombosByHand.flatMap((ids, index) => {
      let totalValue = 0, totalMass = 0
      const combos = ids.flatMap(id => {
        const mass = masses[player][id]
        if (mass <= 0 || !weights[player][id]) return []
        totalMass += mass * weights[player][id]
        totalValue += values[player][id] * weights[player][id]
        return [{ id, equity: values[player][id] / mass }]
      })
      if (!totalMass) return []
      rangeValue += totalValue
      rangeMass += totalMass
      return [{ hand: preflopHands[index], equity: totalValue / totalMass, combos }]
    })
    if (!rangeMass) throw new Error('No compatible private hands remain on this flop.')
    return { equity: rangeValue / rangeMass, hands: classes.sort((a, b) => a.equity - b.equity) }
  }
  return { players: [results(0), results(1)] }
}
