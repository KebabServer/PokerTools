import { cachedFlop, currentCachedFlops, type CachedFlop, type FlopCache } from './gtoFlopCache.ts'
import { exactFlopSuitMap, flopBoardKey, flopFormatVersion, flopMatchKey, flopSha256, matchFlopSolution, readFlopFile,
  verifiedFlop, type CompactFlop, type FlopMatch } from './gtoFlopFormat.ts'
import { retrieveCloudFlop, type CloudFlop } from './gtoCatalog.ts'

export type ViewedFlop = { solution: CompactFlop; map: number[]; file: Blob; cloud?: CloudFlop; local?: CachedFlop }

export async function resolveFlop(cache: FlopCache, match: FlopMatch, board: readonly number[], catalog: CloudFlop[] | null, signal: AbortSignal, preferCloud = false): Promise<ViewedFlop | null> {
  const key = flopBoardKey(board)
  const cached = await cache.list(flopMatchKey(match)).catch(() => [] as CachedFlop[])
  const visible = currentCachedFlops(cached, catalog ? new Set(catalog.map(row => row.strategy_sha256)) : null)
  for (const entry of cached) if (!visible.includes(entry)) void cache.remove(entry.key).catch(() => {})
  const eligible = (from: number[], verified: boolean) => verified && !!exactFlopSuitMap(match, from, board)
  const cloud = catalog ?? []
  const exactLocal = visible.find(item => item.source === 'local' && flopBoardKey(item.board) === key)
  const exactCloud = cloud.find(item => flopBoardKey(item.board) === key)
  const cachedExact = visible.find(item => flopBoardKey(item.board) === key)
  const relatedLocal = visible.find(item => item.source === 'local' && eligible(item.board, item.verified))
  const relatedCloud = cloud.find(item => eligible(item.board, item.quality === 'verified'))
  const relatedCache = visible.find(item => eligible(item.board, item.verified))
  const ref = preferCloud && exactCloud ? exactCloud
    : exactLocal ? undefined : exactCloud ?? (cachedExact || relatedLocal ? undefined : relatedCloud)
  const entry = ref ? visible.find(item => item.sha === ref.strategy_sha256) : exactLocal ?? cachedExact ?? relatedLocal ?? relatedCache
  if (!ref && !entry) return null
  if (ref && ref.format_version !== flopFormatVersion) throw new Error('This catalog entry uses an incompatible format.')
  const file = entry?.file ?? await retrieveCloudFlop(ref!, signal)
  const sha = await flopSha256(new Uint8Array(await file.arrayBuffer()))
  if (sha !== (ref?.strategy_sha256 ?? entry!.sha) || (ref?.asset_bytes != null && file.size !== ref.asset_bytes)) {
    if (entry) await cache.remove(entry.key).catch(() => {})
    throw new Error('The flop file checksum or size does not match.')
  }
  const solution = await readFlopFile(file)
  const quality = solution.header.diagnostics.evaluation === 'fixed-sampled-flop' ? 'sampled'
    : verifiedFlop(solution.header) ? 'verified' : 'exact-unverified'
  if (ref && (flopBoardKey(ref.board) !== flopBoardKey(solution.header.board) || ref.solver_sha256 !== solution.header.solverFingerprint ||
    ref.quality !== quality)) throw new Error('The flop file differs from its catalog metadata.')
  const map = matchFlopSolution(solution, match, board)
  if (signal.aborted) throw new DOMException('Flop selection changed.', 'AbortError')
  const updated = entry ? { ...entry, touched: Date.now() } : cachedFlop(solution, file, sha, 'cloud', verifiedFlop(solution.header))
  await cache.save(updated).catch(() => {})
  return { solution, map, file, cloud: ref, local: entry }
}

export function downloadFlop(file: Blob, board: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = board + '.ptf.gz'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
