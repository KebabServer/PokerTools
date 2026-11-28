import assert from 'node:assert/strict'
import { test } from 'node:test'
import { core } from '../scripts/solver/harness.mjs'
import { readCards } from '../src/cards.ts'
import { preflopComboIndex } from '../src/preflop.ts'
import { currentCachedFlops, flopCacheOverflow } from '../src/gtoFlopCache.ts'
import {
  decodeCompactFlop, encodeCompactFlop, exactFlopSuitMap, flopMarginal, flopReach, gzipFlop,
  mapFlopCombo, matchFlopSolution, probabilityScale, quantizeFlopProbabilities, readFlopFile, verifiedFlop,
} from '../src/gtoFlopFormat.ts'

const id = text => preflopComboIndex(...readCards(text))
const weights = combos => {
  const range = new Float64Array(1326)
  for (const [text, weight] of combos) range[id(text)] = weight
  return range
}
const match = {
  library: 'test-archive', revision: 1, sourceHash: 'a'.repeat(64), configuration: 'b'.repeat(64),
  path: 'preflop/BTN-raise-250/BB-call', positions: ['BB', 'BTN'], pot: 500, stack: 600, unitsPerBb: 100,
  ranges: [
    weights([['AhKd', 0.75], ['AcQc', 0.2], ['5d5s', 0.7], ['AsKs', 0.9]]),
    weights([['Ts9s', 1], ['Ah7d', 0.5], ['5h5c', 0.2], ['KsJs', 0.8]]),
  ],
}
const board = readCards('As8h2d')
const solverConfig = {
  board: board.map(card => card ^ 3), pot: match.pot, stack: match.stack, maxRaises: 1, allIn: true,
  flopSizes0: [25, 75], flopSizes1: [75], sizes0: [], sizes1: [], turnSizes0: [], turnSizes1: [],
  flopTurnSamples: 49, flopRiverSamples: 48, equilibrium: 'gto', gtoAlgorithm: 'dcfr',
  flopChanceMode: 'fixed', useSuitIsomorphism: true, storageLayout: 'compact', maxNodes: 1_000_000,
}
const archive = (capture, config, diagnostics) => encodeCompactFlop(match, capture, config, diagnostics, 'TurnRiverLab PTF1')
let fixture
function solveFixture() {
  if (fixture) return fixture
  const [weights0, weights1] = match.ranges.map(range => Float64Array.from(core.ALL_COMBOS, ([a, b]) => range[preflopComboIndex(a ^ 3, b ^ 3)]))
  const game = core.makeGame({ ...solverConfig, weights0, weights1 })
  const solver = new core.CFRSolver(game)
  for (let i = 0; i < 3; i++) solver.step()
  const report = solver.report()
  const capture = core.makeFlopExport(game)
  const diagnostics = { iteration: report.iteration, elapsedMs: report.elapsedMs, lower: report.oopEvBounds.lower,
    upper: report.oopEvBounds.upper, exploitability: report.exploitability, evaluation: report.evaluationGame, target: 2.5, backend: report.backend }
  return fixture = { game, report, capture, diagnostics }
}

test('quantization reproduces totals, zero actions and even very rare positive actions', () => {
  for (const mix of [[1], [0, 1], [.333, .666, .001], [1 - 2e-12, 1e-12, 1e-12], [1e-12, 1 - 1e-12, 0]]) {
    const p = quantizeFlopProbabilities(mix)
    assert.equal(p.reduce((sum, n) => sum + n, 0), probabilityScale)
    assert.deepEqual(p.map(Boolean), mix.map(Boolean))
    p.forEach((n, i) => assert.ok(Math.abs(n / probabilityScale - mix[i]) <= mix.length / probabilityScale))
  }
  assert.throws(() => quantizeFlopProbabilities([0.2, 0.5]), /probabilities/)
  assert.throws(() => quantizeFlopProbabilities([1.1, -0.1]), /probabilities/)
})

test('flop-only export matches the full solver report and portable import preserves legal combo order, EVs and reach', async () => {
  const { game, report, capture, diagnostics } = solveFixture()
  const bytes = await archive(capture, solverConfig, diagnostics)
  const decoded = await readFlopFile(new Blob([await gzipFlop(bytes)]))
  const { header } = decoded
  assert.equal(header.diagnostics.evaluation, 'full-flop')
  assert.equal(verifiedFlop(header), false)
  assert.deepEqual(decoded.match.ranges, match.ranges)
  assert.deepEqual(matchFlopSolution(decoded, match, board.slice().reverse()), [0, 1, 2, 3])
  assert.ok(!decoded.ids[0].includes(id('AsKs')))
  assert.ok(decoded.ids[0].includes(id('AhKd')))
  const links = []
  function visit(index, solverId, trail) {
    const node = header.nodes[index], n = node.actions.length
    const record = report.nodes[solverId]
    assert.equal(node.player, record.player)
    assert.equal(node.pot, game.nodes[solverId].pot)
    const original = new Map(record.hands.map(([id, , , mix, evs]) => {
      const [a, b] = core.ALL_COMBOS[id]
      return [preflopComboIndex(a ^ 3, b ^ 3), [mix, evs]]
    }))
    const { probability, ev } = decoded.policies[index]
    assert.equal(decoded.ids[node.player].length, original.size)
    decoded.ids[node.player].forEach((combo, row) => {
      const [mix, evs] = original.get(combo)
      for (let a = 0; a < n; a++) {
        assert.ok(Math.abs(probability[row * n + a] / probabilityScale - mix[a]) <= n / probabilityScale)
        assert.equal(Boolean(probability[row * n + a]), Boolean(mix[a]))
        if (evs[a] === null) assert.ok(Number.isNaN(ev[row * n + a]))
        else assert.ok(Math.abs(ev[row * n + a] - evs[a]) < 0.00005)
      }
    })
    const reach = flopReach(decoded, trail)
    reach.forEach((range, p) => range.forEach((weight, row) => {
      let expected = match.ranges[p][decoded.ids[p][row]], bound = 0
      for (const [from, a] of trail) if (capture.nodes[from].player === p) {
        expected *= capture.nodes[from].rows[row][1][a]
        bound += capture.nodes[from].actions.length / probabilityScale
      }
      assert.ok(Math.abs(weight - expected) <= bound + 1e-14)
    }))
    const marginal = flopMarginal(decoded, index, reach)
    const total = marginal.reduce((sum, n) => sum + n, 0)
    if (total) node.actions.forEach((_, a) => {
      const wide = marginal.reduce((sum, w, i) => sum + w * probability[i * n + a] / probabilityScale, 0) / total
      if (!trail.length) assert.ok(Math.abs(wide - record.actions[a]) <= n / probabilityScale)
    })
    node.actions.forEach((action, a) => {
      assert.equal(action.total, game.nodes[solverId].actions[a].total)
      if (typeof action.next === 'number') visit(action.next, game.nodes[solverId].actions[a].child, [...trail, [index, a]])
      else links.push(action.next)
    })
  }
  visit(0, game.root, [])
  assert.deepEqual(new Set(links), new Set(['fold', 'runout', 'turn']))
  await assert.rejects(decodeCompactFlop(bytes.slice(0, -1)), /payload length/)
  await assert.rejects(decodeCompactFlop(new Uint8Array(30)), /Unsupported/)
  assert.throws(() => matchFlopSolution(decoded, { ...match, revision: 2 }, board), /different preflop/)
  assert.throws(() => matchFlopSolution(decoded, match, readCards('Ah8s2d')), /incompatible/)
  await assert.rejects(archive({ ...capture, stack: 700 }, solverConfig, diagnostics), /ranges, pot or stack/)
  const altered = structuredClone(capture)
  altered.nodes[0].actions[0].next = 0
  await assert.rejects(archive(altered, solverConfig, diagnostics), /action link/)
})

test('suit lookup preserves exact combo ranks and each player’s weighted range', () => {
  const source = readCards('As8h2d'), target = readCards('Ah8s2d')
  const symmetric = { ...match, ranges: [new Float64Array(1326).fill(.6), new Float64Array(1326).fill(.43)] }
  const map = exactFlopSuitMap(symmetric, source, target)
  assert.deepEqual(map, [0, 1, 3, 2])
  assert.equal(mapFlopCombo(id('Ts9s'), map), id('Th9h'))
  assert.equal(exactFlopSuitMap(match, source, target), undefined)
  assert.equal(exactFlopSuitMap(symmetric, source, readCards('Ah8h2d')), undefined)
  const diagnostics = { iteration: 40, evaluation: 'full-flop', target: 2, exploitability: 1 }
  assert.ok(verifiedFlop({ diagnostics, solverConfig, pot: match.pot }))
  assert.ok(!verifiedFlop({ diagnostics: { ...diagnostics, evaluation: 'fixed-sampled-flop' }, solverConfig, pot: match.pot }))
  assert.ok(!verifiedFlop({ diagnostics, solverConfig: { ...solverConfig, nodeLocks: [{}] }, pot: match.pot }))
})

test('cache capacity evicts older revisions first and an empty limit removes everything', () => {
  const entry = (key, touched, size) => ({ key, touched, file: new Blob([new Uint8Array(size)]) })
  const files = [entry('revision-1', 10, 200), entry('revision-2', 50, 500)]
  assert.deepEqual(flopCacheOverflow(files, 500), { bytes: 500, evicted: ['revision-1'] })
  assert.deepEqual(flopCacheOverflow(files, 0), { bytes: 0, evicted: ['revision-1', 'revision-2'] })
})

test('a cloud replacement invalidates its cached digest and leaves an offline backup accessible', () => {
  const entries = [{ source: 'cloud', sha: 'old' }, { source: 'cloud', sha: 'current' }, { source: 'local', sha: 'old' }]
  assert.deepEqual(currentCachedFlops(entries, null), entries)
  assert.deepEqual(currentCachedFlops(entries, new Set(['current'])), entries.slice(1))
  assert.deepEqual(currentCachedFlops(entries, new Set()), entries.slice(-1))
})
