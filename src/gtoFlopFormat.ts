import { deck } from './cards.ts'
import { preflopComboIndex, preflopCombos } from './preflop.ts'

export const flopFormatVersion = 1
export const probabilityScale = 65535
export const maxFlopFileBytes = 50_000_000
const maxDecodedBytes = 256 * 1024 * 1024
const comboCount = preflopCombos.length
export type Pair<T> = [T, T]
export type FlopMatch = {
  library: string; revision: number; sourceHash: string; configuration: string
  path: string; positions: Pair<string>; pot: number; stack: number; unitsPerBb: number
  ranges: Pair<Float64Array>
}
export type FlopAction = { kind: 'check' | 'fold' | 'call' | 'bet' | 'raise'; label: string; total: number; paid: number; next: number | 'fold' | 'turn' | 'runout' }
export type FlopNode = { player: 0 | 1; pot: number; committed: Pair<number>; actions: FlopAction[] }
export type FlopRow = [number, number[], (number | null)[]]
export type FlopCapture = {
  board: number[]; pot: number; stack: number; ranges: Pair<[number, number][]>
  nodes: (FlopNode & { rows: FlopRow[] })[]
}
export type FlopDiagnostics = {
  iteration: number; elapsedMs: number; exploitability: number; lower: number; upper: number
  evaluation: 'full-flop' | 'fixed-sampled-flop'; target: number; backend: string
}
type FlopHeader = Omit<FlopMatch, 'ranges'> & {
  board: number[]; nodes: FlopNode[]; rangeCounts: Pair<number>; solverConfig: Record<string, unknown>
  solverVersion: string; solverFingerprint: string; diagnostics: FlopDiagnostics
}
export type CompactFlop = {
  header: FlopHeader; match: FlopMatch; ids: Pair<number[]>
  policies: { probability: Uint16Array; ev: Float32Array }[]
}

const fail = (message: string): never => { throw new Error(message) }
const integer = (value: number, min = 0) => Number.isSafeInteger(value) && value >= min
const finite = (value: number) => typeof value === 'number' && Number.isFinite(value)
const hashPattern = /^[a-f0-9]{64}$/
const positionNames = ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB']
const ascii = new TextEncoder()

export const flopBoardKey = (board: readonly number[]) => [...board].sort((a, b) => a - b).join('-')
export const flopMatchKey = (match: Omit<FlopMatch, 'ranges'>) =>
  JSON.stringify([match.library, match.revision, match.sourceHash, match.configuration, match.path, match.positions, match.pot, match.stack, match.unitsPerBb])

export async function flopSha256(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('')
}

function orderedJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderedJson)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, orderedJson((value as Record<string, unknown>)[key])]))
  return value
}

async function solverFingerprint(header: FlopHeader, ranges: Pair<Float64Array>) {
  return flopSha256(ascii.encode(JSON.stringify(orderedJson({
    matchup: flopMatchKey(header), board: flopBoardKey(header.board), version: header.solverVersion,
    solver: header.solverConfig, ranges: ranges.map(range => [...range]), nodes: header.nodes,
  }))))
}

export function quantizeFlopProbabilities(mix: readonly number[]) {
  const sum = mix.reduce((total, p) => total + p, 0)
  if (!mix.length || mix.length > probabilityScale || mix.some(p => !finite(p) || p < 0 || p > 1 + 1e-12) ||
    Math.abs(sum - 1) > 1e-8) fail('Invalid action probabilities.')
  const ideal = mix.map(p => p * probabilityScale / sum)
  const units = ideal.map(p => p > 0 ? Math.max(1, Math.floor(p)) : 0)
  let remaining = probabilityScale - units.reduce((total, p) => total + p, 0)
  const direction = Math.sign(remaining)
  const order = ideal.map((value, i) => ({ i, error: direction * (value - units[i]) })).sort((a, b) => b.error - a.error)
  while (remaining !== 0) {
    for (const { i } of order) {
      if (!remaining) break
      if (mix[i] > 0 && (direction > 0 || units[i] > 1)) {
        units[i] += direction
        remaining -= direction
      }
    }
  }
  return units
}

function validateHeader(header: FlopHeader) {
  if (!header || !/^[a-z0-9-]+$/.test(header.library) || !integer(header.revision, 1) ||
    !hashPattern.test(header.sourceHash) || !hashPattern.test(header.configuration) || typeof header.path !== 'string' ||
    !header.path.startsWith('preflop/') || !Array.isArray(header.positions) || header.positions.length !== 2 ||
    header.positions.some(p => !positionNames.includes(p)) || header.positions[0] === header.positions[1] ||
    !integer(header.pot, 1) || !integer(header.stack, 1) || !integer(header.unitsPerBb, 1) ||
    !Array.isArray(header.board) || header.board.length !== 3 || new Set(header.board).size !== 3 || header.board.some(card => !deck.includes(card)))
    fail('Invalid flop matchup.')
  if (!Array.isArray(header.rangeCounts) || header.rangeCounts.length !== 2 ||
    header.rangeCounts.some(count => !integer(count, 1) || count > comboCount))
    fail('Invalid incoming range dimensions.')
  const d = header.diagnostics
  const config = header.solverConfig
  if (!d || !integer(d.iteration, 1) || !finite(d.elapsedMs) || d.elapsedMs < 0 ||
    !finite(d.exploitability) || d.exploitability < 0 || !finite(d.target) || d.target < 0 ||
    !finite(d.lower) || !finite(d.upper) || d.lower > d.upper + 1e-8 ||
    Math.abs(d.upper - d.lower - 2 * d.exploitability) > Math.max(1e-8, header.pot * 1e-10) ||
    !['full-flop', 'fixed-sampled-flop'].includes(d.evaluation) || typeof d.backend !== 'string' ||
    !config || typeof config !== 'object' || Array.isArray(config) ||
    config.pot !== header.pot || config.stack !== header.stack || !Array.isArray(config.board) ||
    config.board.some(card => !deck.includes(card)) || flopBoardKey(config.board.map(card => Number(card) ^ 3)) !== flopBoardKey(header.board) ||
    typeof header.solverVersion !== 'string' || !hashPattern.test(header.solverFingerprint))
    fail('Invalid solver configuration or diagnostics.')
  if (d.evaluation === 'full-flop' && config.flopChanceMode !== 'dynamic' &&
    (Number(config.flopTurnSamples ?? 49) < 49 || Number(config.flopRiverSamples ?? 48) < 48))
    fail('Full-runout metadata does not match the configured chance tree.')
  const nodes = header.nodes
  if (!Array.isArray(nodes) || !nodes.length) fail('Missing flop decision tree.')
  const parents = new Uint8Array(nodes.length)
  for (const [index, node] of nodes.entries()) {
    if (!node || ![0, 1].includes(node.player) || !Array.isArray(node.committed) || node.committed.length !== 2 ||
      node.committed.some(n => !integer(n) || n > header.stack) || node.pot !== header.pot + node.committed[0] + node.committed[1] ||
      !Array.isArray(node.actions) || !node.actions.length || node.actions.length > probabilityScale)
      fail('Invalid flop decision.')
    if (index === 0 && (node.player !== 0 || node.pot !== header.pot || parents[index])) fail('Invalid flop root.')
    if (index > 0 && parents[index] !== 1) fail('The flop tree contains an orphaned decision.')
    const previous = node.committed[node.player]
    const opponent = node.committed[1 - node.player]
    const owes = opponent > previous
    const actionKeys = new Set<string>()
    for (const action of node.actions) {
      if (!action || !['check', 'fold', 'call', 'bet', 'raise'].includes(action.kind) ||
        typeof action.label !== 'string' || !action.label || !integer(action.total) || action.total > header.stack ||
        !integer(action.paid) || action.paid !== action.total - previous || actionKeys.has(action.kind + ':' + action.total) ||
        (action.kind === 'check' && (owes || action.paid !== 0)) ||
        (action.kind === 'fold' && (!owes || action.paid !== 0)) ||
        (action.kind === 'call' && (!owes || action.total !== opponent)) ||
        (action.kind === 'raise' && (!owes || action.total <= opponent)) ||
        (action.kind === 'bet' && (owes || action.paid === 0)))
        fail('Invalid flop action or sizing.')
      actionKeys.add(action.kind + ':' + action.total)
      const next = action.next
      if (typeof next === 'number') {
        const child = nodes[next]
        if (!integer(next, index + 1) || !child || parents[next] || action.kind === 'fold' || action.kind === 'call' ||
          child.player === node.player || !child.committed || child.committed[node.player] !== action.total || child.committed[1 - node.player] !== opponent)
          fail('Invalid flop action link.')
        parents[next] = 1
      } else if ((next === 'fold' && action.kind !== 'fold') ||
        (next === 'turn' && !['check', 'call'].includes(action.kind)) ||
        (next === 'runout' && (action.kind !== 'call' || action.total !== header.stack)) ||
        !['fold', 'turn', 'runout'].includes(next)) fail('Invalid flop terminal edge.')
    }
  }
}

export function verifiedFlop(header: Pick<FlopHeader, 'diagnostics' | 'solverConfig' | 'pot'>) {
  const { diagnostics: d, solverConfig: config } = header
  return d.evaluation === 'full-flop' && d.iteration >= 20 && d.exploitability <= d.target &&
    d.exploitability <= header.pot * 0.005 && config.equilibrium === 'gto' &&
    !((config.nodeLocks as unknown[] | undefined)?.length) &&
    !Object.values(config.frequencyIncrements ?? {}).some(row => Array.isArray(row) && row.some(Boolean))
}

function legalIds(range: Float64Array, board: readonly number[]) {
  return [...range.keys()].filter(id => range[id] > 0 && preflopCombos[id].every(card => !board.includes(card)))
}

function validateRanges(ranges: Pair<Float64Array>) {
  if (!Array.isArray(ranges) || ranges.length !== 2 ||
    ranges.some(range => !(range instanceof Float64Array) || range.length !== comboCount ||
      range.some(weight => !finite(weight) || weight < 0 || weight > 1) || !range.some(Boolean)))
    fail('Invalid incoming combo weights.')
}

export async function encodeCompactFlop(match: FlopMatch, capture: FlopCapture, solverConfig: Record<string, unknown>,
  diagnostics: FlopDiagnostics, solverVersion: string) {
  validateRanges(match.ranges)
  const { ranges, ...identity } = match
  const ids = ranges.map(range => legalIds(range, capture.board)) as Pair<number[]>
  if (capture.pot !== match.pot || capture.stack !== match.stack || !Array.isArray(capture.ranges) ||
    ids.some((list, player) => list.length !== capture.ranges[player]?.length || list.some((id, i) => {
      const [actualId, weight] = capture.ranges[player][i] ?? []
      return id !== actualId || !finite(weight) || Math.abs(weight - ranges[player][id]) > ranges[player][id] * 1e-12
    }))) fail('The solver ranges, pot or stack differ from the selected preflop history.')
  const header: FlopHeader = {
    ...identity, board: [...capture.board], nodes: capture.nodes.map(({ rows: _, ...node }) => node),
    rangeCounts: ranges.map(range => range.reduce((sum, weight) => sum + Number(weight > 0), 0)) as Pair<number>,
    solverConfig, solverVersion, diagnostics, solverFingerprint: '',
  }
  header.solverFingerprint = await solverFingerprint(header, ranges)
  validateHeader(header)
  const encoded = ascii.encode(JSON.stringify(header))
  const bytes = 8 + encoded.length + 10 * (header.rangeCounts[0] + header.rangeCounts[1]) +
    header.nodes.reduce((sum, node) => sum + ids[node.player].length * (6 * node.actions.length - 2), 0)
  if (bytes > maxDecodedBytes) fail('The compact flop exceeds the supported decoded size.')
  const data = new Uint8Array(bytes)
  data.set(ascii.encode('PTF1'))
  const view = new DataView(data.buffer)
  view.setUint32(4, encoded.length, true)
  data.set(encoded, 8)
  let offset = 8 + encoded.length
  for (const range of ranges) range.forEach((weight, id) => {
    if (!weight) return
    view.setUint16(offset, id, true)
    view.setFloat64(offset + 2, weight, true)
    offset += 10
  })
  for (const [index, node] of header.nodes.entries()) {
    const rows = capture.nodes[index].rows
    const list = ids[node.player], actions = node.actions.length
    if (!Array.isArray(rows) || rows.length !== list.length) fail('Missing flop combination rows.')
    for (const [i, [id, mix, evs]] of rows.entries()) {
      if (id !== list[i] || mix.length !== actions || evs.length !== actions) fail('Flop rows are out of order or incomplete.')
      const units = quantizeFlopProbabilities(mix)
      for (let action = 0; action < actions - 1; action++, offset += 2) view.setUint16(offset, units[action], true)
      for (const ev of evs) {
        if (ev !== null && (!finite(ev) || !finite(Math.fround(ev)))) fail('Action EV is out of range.')
        view.setFloat32(offset, ev === null ? NaN : ev, true)
        offset += 4
      }
    }
  }
  return data
}

export async function decodeCompactFlop(data: Uint8Array<ArrayBuffer>): Promise<CompactFlop> {
  const decode = new TextDecoder('utf-8', { fatal: true })
  if (data.length < 8 || data.length > maxDecodedBytes || decode.decode(data.subarray(0, 4)) !== 'PTF1')
    fail('Unsupported compact flop format.')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let offset = 8 + view.getUint32(4, true)
  if (offset > data.length) fail('Truncated flop header.')
  const header: FlopHeader = JSON.parse(decode.decode(data.subarray(8, offset)))
  validateHeader(header)
  const ranges: Pair<Float64Array> = [new Float64Array(comboCount), new Float64Array(comboCount)]
  for (const [p, count] of header.rangeCounts.entries()) {
    let previous = -1
    for (let i = 0; i < count; i++, offset += 10) {
      if (offset + 10 > data.length) fail('Truncated combo weights.')
      const id = view.getUint16(offset, true), weight = view.getFloat64(offset + 2, true)
      if (id <= previous || id >= comboCount || !finite(weight) || weight <= 0 || weight > 1) fail('Invalid combo weights.')
      ranges[p][id] = weight
      previous = id
    }
  }
  const ids = ranges.map(range => legalIds(range, header.board)) as Pair<number[]>
  if (ids.some(list => !list.length)) fail('A player has no legal private hands.')
  const expected = offset + header.nodes.reduce((sum, node) => sum + ids[node.player].length * (6 * node.actions.length - 2), 0)
  if (expected !== data.length) fail('Flop payload length does not match its tree.')
  const policies = header.nodes.map(node => {
    const actions = node.actions.length, rows = ids[node.player].length
    const probability = new Uint16Array(rows * actions), ev = new Float32Array(rows * actions)
    for (let i = 0; i < rows; i++) {
      let remaining = probabilityScale
      for (let a = 0; a < actions - 1; a++, offset += 2) {
        const units = view.getUint16(offset, true)
        remaining -= units
        if (remaining < 0) fail('Invalid quantized probability row.')
        probability[i * actions + a] = units
      }
      probability[(i + 1) * actions - 1] = remaining
      for (let a = 0; a < actions; a++, offset += 4) {
        const value = view.getFloat32(offset, true)
        if (!Number.isNaN(value) && !finite(value)) fail('Invalid action EV.')
        ev[i * actions + a] = value
      }
    }
    return { probability, ev }
  })
  if (header.solverFingerprint !== await solverFingerprint(header, ranges)) fail('The solver configuration fingerprint does not match.')
  return { header, match: { ...header, ranges }, ids, policies }
}

export async function gzipFlop(bytes: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  const result = new Uint8Array(await new Response(stream).arrayBuffer())
  if (result.length > maxFlopFileBytes) fail('The file exceeds the Free plan upload limit.')
  return result
}

export async function readFlopFile(file: Blob) {
  if (!file.size || file.size > maxFlopFileBytes) fail('The flop file exceeds the supported file size.')
  const data = new Uint8Array(await file.arrayBuffer())
  if (data[0] !== 31 || data[1] !== 139) return decodeCompactFlop(data)
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const pieces: Uint8Array<ArrayBuffer>[] = []
  let total = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxDecodedBytes) fail('The decompressed flop exceeds the supported size.')
      pieces.push(value)
    }
  } finally { await reader.cancel() }
  const decoded = new Uint8Array(total)
  let offset = 0
  for (const part of pieces) { decoded.set(part, offset); offset += part.length }
  return decodeCompactFlop(decoded)
}

const permutations: number[][] = []
for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let c = 0; c < 4; c++) for (let d = 0; d < 4; d++)
  if (new Set([a, b, c, d]).size === 4) permutations.push([a, b, c, d])
export const mapSuitCard = (card: number, permutation: readonly number[]) => (card & ~3) + permutation[card & 3]
export const mapFlopCombo = (id: number, permutation: readonly number[]) =>
  preflopComboIndex(...preflopCombos[id].map(card => mapSuitCard(card, permutation)) as Pair<number>)

export function exactFlopSuitMap(match: FlopMatch, from: readonly number[], to: readonly number[]) {
  const key = flopBoardKey(to)
  if (flopBoardKey(from) === key) return permutations[0]
  return permutations.find(permutation =>
    flopBoardKey(from.map(card => mapSuitCard(card, permutation))) === key &&
    match.ranges.every(range => range.every((weight, id) => weight === range[mapFlopCombo(id, permutation)])))
}

export function matchFlopSolution(solution: CompactFlop, match: FlopMatch, board: readonly number[]) {
  if (flopMatchKey(solution.match) !== flopMatchKey(match) ||
    solution.match.ranges.some((range, p) => range.some((weight, id) => weight !== match.ranges[p][id])))
    fail('The saved solution uses a different preflop history, range or revision.')
  if (flopBoardKey(solution.header.board) === flopBoardKey(board)) return permutations[0]
  if (verifiedFlop(solution.header)) {
    const map = exactFlopSuitMap(match, solution.header.board, board)
    if (map) return map
  }
  return fail('The saved solution is incompatible with this flop.')
}

export function flopReach(solution: CompactFlop, trail: readonly [number, number][]) {
  const reach = solution.ids.map((ids, player) => Float64Array.from(ids, id => solution.match.ranges[player][id])) as Pair<Float64Array>
  for (const [nodeId, action] of trail) {
    const node = solution.header.nodes[nodeId], { probability } = solution.policies[nodeId]
    for (let i = 0; i < reach[node.player].length; i++)
      reach[node.player][i] *= probability[i * node.actions.length + action] / probabilityScale
  }
  return reach
}

export function flopMarginal(solution: CompactFlop, nodeId: number, reach: Pair<Float64Array>) {
  const {player} = solution.header.nodes[nodeId], opponent = 1 - player
  const cards = new Float64Array(52), byCombo = new Float64Array(comboCount)
  let total = 0
  solution.ids[opponent].forEach((id, i) => {
    const [a, b] = preflopCombos[id], weight = reach[opponent][i]
    total += weight
    cards[a] += weight
    cards[b] += weight
    byCombo[id] = weight
  })
  return Float64Array.from(solution.ids[player], (id, i) => {
    const [a, b] = preflopCombos[id]
    return reach[player][i] * Math.max(0, total - cards[a] - cards[b] + byCombo[id])
  })
}
