import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deck, evaluate, readCards } from '../src/cards.ts'
import { calculateFlopRangeEquity } from '../src/flopRangeEquity.ts'
import { parseFlopReport } from '../src/flopReport.ts'
import { parsePreflopPresets, preflopComboIndex, preflopCombos, preflopSpotGroups } from '../src/preflop.ts'
import { alternativeFlopRanges, findFlopReportBoard, flopStudySpot, generalFlopRangePreset, preflopFlopRanges } from '../src/preflopFlop.ts'
import { readStudySnapshot } from './studySnapshot.js'

test('maps every RFI, 3-bet and 4-bet button to exactly one report and the correct OOP/IP order', () => {
  const expected = {
    srp: ['utg-bb', 'mp-bb', 'co-bb', 'bu-bb', 'sb-bb'],
    '3bet-ip': ['utg-mp', 'utg-co', 'utg-bu', 'mp-co', 'mp-bu', 'co-bu', 'sb-bb'],
    '3bet-oop': ['utg-bb', 'mp-bb', 'co-bb', 'bu-bb', 'utg-sb', 'mp-sb', 'co-sb', 'bu-sb'],
    '4bet-ip': ['utg-bb', 'mp-bb', 'co-bb', 'bu-bb', 'utg-sb', 'mp-sb', 'co-sb', 'bu-sb'],
    '4bet-oop': ['utg-mp', 'utg-co', 'utg-bu', 'mp-co', 'mp-bu', 'co-bu', 'sb-bb'],
  }
  const spots = preflopSpotGroups.flatMap(group => group.spots).map(spot => flopStudySpot(spot.id))
  assert.equal(spots.length, 35)
  for (const [groupId, matchups] of Object.entries(expected)) {
    const matching = spots.filter(spot => spot.groupId === groupId)
    assert.deepEqual(matching.map(spot => spot.matchup.id).sort(), matchups.sort())
    for (const spot of matching) {
      if (spot.pot === '4bet') assert.equal(spot.matchup.preflopSizesBb.length, 3)
      const openerIp = groupId === '4bet-ip' || groupId === '3bet-oop' || (groupId === 'srp' && spot.opener !== 'SB')
      assert.deepEqual(spot.positions, openerIp ? [spot.responder, spot.opener] : [spot.opener, spot.responder])
    }
  }
})

test('offers only complete alternative ranges and identifies all gaps in the built-in study data', () => {
  const presets = parsePreflopPresets(readStudySnapshot('preflop-ranges.tsv'))
  const simple = presets.find(preset => preset.name.endsWith('Simple'))
  const unavailable = []
  for (const { id } of preflopSpotGroups.flatMap(group => group.spots)) {
    const spot = flopStudySpot(id)
    const direct = preflopFlopRanges(simple, spot)
    if ('ranges' in direct) continue
    const alternate = alternativeFlopRanges(presets, simple, spot)
    if (!alternate) { unavailable.push(id); continue }
    assert.equal(alternate.preset, id === '2Bet/SB/SB' ? 'Upswing Solver Old' : generalFlopRangePreset)
    assert.ok(alternate.ranges.weights.every(range => range.some(Boolean)))
  }
  assert.deepEqual(unavailable, ['3Bet/SB/BB', '4Bet/SB/BB'])
  const coVsButton = flopStudySpot('4Bet/CO/BTN')
  assert.deepEqual(coVsButton.matchup.preflopSizesBb, [2.3, 7.5, 21])
  assert.match(alternativeFlopRanges(presets, simple, coVsButton).ranges.line, /CO raises to 20 bb/)
})

test('uses the exported action weights at the right size and rejects missing 4-bet callers and mismatched starts', () => {
  const presets = parsePreflopPresets(readStudySnapshot('preflop-ranges.tsv'))
  const simple = presets.find(preset => preset.name.endsWith('Simple'))
  const general = presets.find(preset => preset.name === generalFlopRangePreset)
  const find = (preset, id, label) => preset.ranges.get(id).find(action => action.label === label).comboFrequencies
  assert.deepEqual(preflopFlopRanges(simple, flopStudySpot('2Bet/UTG/UTG')).ranges.weights, [
    find(simple, '3Bet/UTG/BB', 'Call'), find(simple, '2Bet/UTG/UTG', 'Raise 2.5bb'),
  ])
  assert.deepEqual(preflopFlopRanges(simple, flopStudySpot('3Bet/BTN/BB')).ranges.weights, [
    find(simple, '3Bet/BTN/BB', 'Raise 13bb'), find(simple, '4Bet/BTN/BB', 'Call'),
  ])
  assert.match(preflopFlopRanges(simple, flopStudySpot('4Bet/BTN/BB')).reason, /call range/)
  assert.deepEqual(preflopFlopRanges(general, flopStudySpot('4Bet/BTN/BB')).ranges.weights, [
    find(general, '3Bet/BTN/BB', 'R13bb/C'), find(general, '4Bet/BTN/BB', 'R/R27bb'),
  ])
  assert.deepEqual(preflopFlopRanges(general, flopStudySpot('4Bet/BTN/SB')).ranges.weights, [
    find(general, '3Bet/BTN/SB', 'R12bb/C'), find(general, '4Bet/BTN/SB', 'R/R26bb'),
  ])
  assert.match(preflopFlopRanges(simple, flopStudySpot('3Bet/SB/BB')).reason, /matching the recorded response size/)
})

test('matches exact boards first and never substitutes a different two-tone rank pattern', () => {
  const report = parseFlopReport('flop,ip_ev,oop_ev,Check,B33\nAsKs2d,3,2,.8,.2\nAcKc2h,4,1,.1,.9')
  assert.equal(findFlopReportBoard(report, readCards('2hAcKc')).row.code, 'AcKc2h')
  assert.deepEqual(findFlopReportBoard(report, readCards('AdKd2s')), {
    row: report.groups.flatMap(group => group.boards).find(row => row.code === 'AcKc2h'), suitMapped: true,
  })
  assert.equal(findFlopReportBoard(report, readCards('AdKs2d')), null)
})

test('weighted per-combo and class equity matches an independent exhaustive reference', () => {
  const board = readCards('As Kh 2c')
  const inputs = [
    [['AhQh', 1], ['AdQd', .25], ['AsAc', .8], ['JdTd', .5]],
    [['2h2s', .75], ['QhJh', .35], ['QdJd', .6], ['AhQh', .25], ['JdTd', .15]],
  ]
  const weights = inputs.map(hands => {
    const vector = new Float64Array(1326)
    for (const [name, weight] of hands) vector[preflopComboIndex(...readCards(name))] = weight
    return vector
  })
  const actual = calculateFlopRangeEquity({ board, weights })
  const accumulated = inputs.map(hands => new Map(hands.map(([name]) => [preflopComboIndex(...readCards(name)), [0, 0]])))
  for (const [first, firstWeight] of inputs[0]) for (const [second, secondWeight] of inputs[1]) {
    const hands = [readCards(first), readCards(second)]
    const used = new Set([...board, ...hands.flat()])
    if (used.size !== 7) continue
    const available = deck.filter(card => !used.has(card))
    const pairWeight = firstWeight * secondWeight
    const totals = hands.map((cards, p) => accumulated[p].get(preflopComboIndex(...cards)))
    for (let i = 0; i < available.length - 1; i++) for (let j = i + 1; j < available.length; j++) {
      const river = [...board, available[i], available[j]]
      const [a, b] = hands.map(cards => evaluate([...cards, ...river]))
      const equity = a === b ? .5 : Number(a > b)
      totals[0][0] += equity * pairWeight
      totals[1][0] += (1 - equity) * pairWeight
      totals[0][1] += pairWeight
      totals[1][1] += pairWeight
    }
  }
  actual.players.forEach((side, player) => {
    for (const hand of side.hands) {
      const pairs = hand.combos.map(combo => {
        const pair = accumulated[player].get(combo.id)
        assert.ok(Math.abs(combo.equity - pair[0] / pair[1]) < 1e-10)
        assert.ok(preflopCombos[combo.id].every(card => !board.includes(card)))
        return pair
      })
      assert.ok(Math.abs(hand.equity - pairs.reduce((sum, p) => sum + p[0], 0) / pairs.reduce((sum, p) => sum + p[1], 0)) < 1e-10)
    }
    const pairs = [...accumulated[player].values()]
    assert.ok(Math.abs(side.equity - pairs.reduce((sum, p) => sum + p[0], 0) / pairs.reduce((sum, p) => sum + p[1], 0)) < 1e-10)
  })
  assert.ok(Math.abs(actual.players[0].equity + actual.players[1].equity - 1) < 1e-10)
  const overlap = new Float64Array(1326)
  overlap[preflopComboIndex(...readCards('JsTs'))] = 1
  assert.throws(() => calculateFlopRangeEquity({ board, weights: [overlap, overlap] }), /No compatible/)
})
