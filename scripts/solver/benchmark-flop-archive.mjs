import { readFileSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { core, compile } from './harness.mjs'
import { readCards } from '../../src/cards.ts'
import { buildFlopMatch } from '../../src/gtoFlopMatch.ts'
import { createGtoRoot, followGtoBranch, makeGtoStudy, simpleGtoPresetName } from '../../src/gtoPreflop.ts'
import { parsePreflopPresets, preflopComboIndex } from '../../src/preflop.ts'
import { decodeCompactFlop, encodeCompactFlop, flopReach, flopSha256, gzipFlop, probabilityScale } from '../../src/gtoFlopFormat.ts'

const [filename, boardText = 'AsTh2d', iterations = '20', turn = '3', river = '4', later = 'single-size', output] = process.argv.slice(2)
if (!filename) throw new Error('Usage: node scripts/solver/benchmark-flop-archive.mjs preflop-ranges.tsv [flop] [iterations] [turn samples] [river samples] [single-size|checks] [archive-output-file]')
const raw = readFileSync(filename, 'utf8')
const study = makeGtoStudy(parsePreflopPresets(raw).find(p => p.name === simpleGtoPresetName), await flopSha256(new TextEncoder().encode(raw)))
let preflop = createGtoRoot(study)
for (const action of ['fold', 'fold', 'fold', 'raise', 'fold', 'call']) {
  const branch = preflop.branches.find(branch => branch.move.kind === action && (action !== 'raise' || branch.move.to === 250))
  preflop = followGtoBranch(preflop, branch.childId, study)
}
const match = await buildFlopMatch(study, preflop)
const laterSizes = later === 'checks' ? [] : [75]
const config = {
  board: readCards(boardText).map(card => card ^ 3), pot: match.pot, stack: match.stack,
  flopEntryMode: 'ip-aggressor', sizes0: laterSizes, sizes1: laterSizes, turnSizes0: laterSizes, turnSizes1: laterSizes,
  flopSizes0: [33, 75], flopSizes1: [33, 75], flopDonkSizes0: [],
  maxRaises: 0, allIn: false, flopChanceMode: 'fixed', flopTurnSamples: Number(turn),
  flopRiverSamples: Number(river), flopSamplingSeed: 19, useSuitIsomorphism: true, gtoAlgorithm: 'dcfr',
  equilibrium: 'gto', maxNodes: 1_000_000, memoryLimitBytes: 3 * 1024 ** 3,
}
const [weights0, weights1] = match.ranges.map(range => Float64Array.from(core.ALL_COMBOS, ([a, b]) => range[preflopComboIndex(a ^ 3, b ^ 3)]))
const start = performance.now()
const game = core.makeGame({ ...config, weights0, weights1 })
game.compiled = compile(game, config.memoryLimitBytes, 'simd')
const solver = new core.CFRSolver(game)
for (let i = 0; i < Number(iterations); i++) solver.step()
const summary = solver.summary()
const diagnostics = { iteration: summary.iteration, elapsedMs: summary.elapsedMs, lower: summary.oopEvBounds.lower,
  upper: summary.oopEvBounds.upper, exploitability: summary.exploitability, evaluation: summary.evaluationGame, target: match.pot * .005,
  backend: summary.backend }
const solved = performance.now()
console.error('Solved', diagnostics.evaluation, diagnostics.iteration, 'iterations in', Math.round(solved - start), 'ms')
const report = output ? null : solver.report()
// Sum the original report's JSON length without building a single enormous string.
const original = report ? Buffer.byteLength(JSON.stringify({ ...report, nodes: [] })) +
  report.nodes.reduce((bytes, node) => bytes + Buffer.byteLength(JSON.stringify(node)) - 4, 0) +
  (report.nodes.length ? 5 * report.nodes.length - 1 : 0) : null
const reported = performance.now()
const capture = core.makeFlopExport(game)
const extracted = performance.now()
const json = Buffer.byteLength(JSON.stringify(capture))
const beforeEncode = performance.now()
const bytes = await encodeCompactFlop(match, capture, config, diagnostics, 'TurnRiverLab PTF1')
const encoded = performance.now()
const compressed = await gzipFlop(bytes)
const zipped = performance.now()
if (output) writeFileSync(output, compressed)
const decoded = await decodeCompactFlop(bytes)
const end = performance.now()
let maxProbability = 0, maxEv = 0, maxReach = 0, maxVsOriginalReport = 0
function compare(i, solverId, trail) {
  const node = capture.nodes[i], policy = decoded.policies[i], n = node.actions.length
  const original = report && new Map(report.nodes[solverId].hands.map(([id, , , mix, ev]) => {
    const [a, b] = core.ALL_COMBOS[id]
    return [preflopComboIndex(a ^ 3, b ^ 3), { mix, ev }]
  }))
  node.rows.forEach(([id, mix, ev], row) => mix.forEach((p, a) => {
    maxProbability = Math.max(maxProbability, Math.abs(p - policy.probability[row * n + a] / probabilityScale))
    if (ev[a] !== null) maxEv = Math.max(maxEv, Math.abs(ev[a] - policy.ev[row * n + a]))
    if (original) {
      maxVsOriginalReport = Math.max(maxVsOriginalReport, Math.abs(p - original.get(id).mix[a]))
      if (ev[a] !== null) maxVsOriginalReport = Math.max(maxVsOriginalReport, Math.abs(ev[a] - original.get(id).ev[a]))
    }
  }))
  const reach = flopReach(decoded, trail)
  decoded.ids.forEach((ids, p) => ids.forEach((id, row) => {
    let raw = match.ranges[p][id]
    for (const [from, action] of trail) if (capture.nodes[from].player === p) raw *= capture.nodes[from].rows[row][1][action]
    maxReach = Math.max(maxReach, Math.abs(raw - reach[p][row]))
  }))
  node.actions.forEach((edge, a) => {
    if (typeof edge.next === 'number') compare(edge.next, game.nodes[solverId].actions[a].child, [...trail, [i, a]])
  })
}
compare(0, game.root, [])
console.log(JSON.stringify({
  board: boardText, diagnostics, records: game.nodes.length, flopDecisions: capture.nodes.length,
  legalCombos: decoded.ids.map(list => list.length),
  bytes: { original, json, binary: bytes.length, gzip: compressed.length },
  ms: { solve: solved - start, completeReportAndJson: reported - solved, extract: extracted - reported,
    encode: encoded - beforeEncode, gzip: zipped - encoded, decode: end - zipped },
  maxProbability, maxEv, maxReach, maxVsOriginalReport: report ? maxVsOriginalReport : null, peakRssKiB: process.resourceUsage().maxRSS,
}, null, 2))
