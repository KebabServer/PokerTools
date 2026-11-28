import { supabase } from './library.ts'

export async function studyFingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export type GtoFlopReference = {
  format_version: number
  strategy_path: string
  strategy_sha256: string
  action_ev_path: string | null
  action_ev_sha256: string | null
}

export const gtoBucket = 'gto-strategy-files'
export type CloudFlop = GtoFlopReference & {
  board: number[]; asset_bytes: number | null; quality: 'verified' | 'exact-unverified' | 'sampled' | null
  solver_sha256: string | null
}

export async function listCloudFlops(match: import('./gtoFlopFormat.ts').FlopMatch, signal: AbortSignal): Promise<CloudFlop[]> {
  if (match.library.startsWith('custom-')) return []
  if (!supabase) throw new Error('The strategy catalog is unavailable.')
  const { data: version, error: versionError } = await supabase.from('gto_strategy_versions')
    .select('revision').eq('library_key', match.library).eq('revision', match.revision).eq('source_sha256', match.sourceHash)
    .abortSignal(signal).maybeSingle()
  if (versionError) throw new Error(versionError.message)
  if (!version) return []
  const { data: scope, error: scopeError } = await supabase.from('gto_postflop_matchups')
    .select('config_sha256').eq('library_key', match.library)
    .eq('revision', match.revision).eq('matchup_key', match.path).eq('config_sha256', match.configuration)
    .eq('oop_position', match.positions[0])
    .eq('ip_position', match.positions[1]).eq('pot', match.pot).eq('effective_stack', match.stack)
    .abortSignal(signal).maybeSingle()
  if (scopeError) throw new Error(scopeError.message)
  if (!scope) return []
  const rows: CloudFlop[] = []
  for (let start = 0;; start += 500) {
    const { data, error } = await supabase.from('gto_flop_solutions')
      .select('card0,card1,card2,format_version,strategy_path,strategy_sha256,action_ev_path,action_ev_sha256,quality,asset_bytes,solver_sha256')
      .eq('library_key', match.library).eq('revision', match.revision).eq('matchup_key', match.path)
      .not('asset_bytes', 'is', null).order('card0').order('card1').order('card2').range(start, start + 499).abortSignal(signal)
    if (error) throw new Error(error.message)
    rows.push(...data.map(({ card0, card1, card2, ...row }) => ({ ...row, board: [card0, card1, card2] })))
    if (data.length < 500) return rows
  }
}

async function gtoCommand<T>(mode: string, p: object = {}) {
  if (!supabase) throw new Error('The strategy catalog is unavailable.')
  const { data, error } = await supabase.rpc('gto_asset_command', { p_mode: mode, p })
  if (error) throw new Error(error.message)
  return data as T
}

export const gtoStorageUsage = () => gtoCommand<{
  publisher: boolean; used: number; projectBytes: number; reserved: number; budget: number; projectHeadroom: number
}>('status')

export async function retrieveCloudFlop(ref: CloudFlop, signal?: AbortSignal) {
  if (!supabase) throw new Error('The strategy catalog is unavailable.')
  const { data, error } = await supabase.storage.from(gtoBucket).download(ref.strategy_path, {}, { signal })
  if (error) throw new Error(error.message)
  return data
}

export async function publishFlop(match: import('./gtoFlopFormat.ts').FlopMatch, solution: import('./gtoFlopFormat.ts').CompactFlop,
  file: Blob, sha: string, prior: string | null) {
  const { verifiedFlop, flopSha256 } = await import('./gtoFlopFormat.ts')
  const { header } = solution
  const quality = header.diagnostics.evaluation === 'fixed-sampled-flop' ? 'sampled' : verifiedFlop(header) ? 'verified' : 'exact-unverified'
  const { duplicate, path } = await gtoCommand<{ duplicate?: boolean; path?: string }>('begin', {
    library: match.library, revision: match.revision, matchup: match.path, config: match.configuration, source: match.sourceHash,
    pot: match.pot, stack: match.stack, oop: match.positions[0], ip: match.positions[1],
    cards: [...header.board].sort((a, b) => a - b), solverSha: header.solverFingerprint, quality, bytes: file.size, sha, prior,
  })
  if (duplicate) return 'Already published.'
  if (!path || !supabase) throw new Error('The server did not reserve an upload.')
  const { error } = await supabase.storage.from(gtoBucket).upload(path, file, { upsert: false, contentType: 'application/gzip' })
  // A retry can encounter a complete upload whose response was lost.
  const uploaded = await retrieveCloudFlop({ strategy_path: path } as CloudFlop).catch(() => {
    throw new Error(error?.message ?? 'The uploaded object could not be checked. Retry to resume this upload.')
  })
  if (uploaded.size !== file.size || await flopSha256(new Uint8Array(await uploaded.arrayBuffer())) !== sha) {
    await retireCloudFlop(path).catch(() => undefined)
    throw new Error('The uploaded bytes did not match this solution.')
  }
  const { retired } = await gtoCommand<{ retired: string | null }>('finish', { path })
  if (retired) {
    try { await clearRetiredFlops() } catch { return 'Published. The replaced file is queued for cleanup.' }
  }
  return 'Published to the private GTO Library.'
}

export async function retireCloudFlop(path: string) {
  await gtoCommand('retire', { path })
  await clearRetiredFlops()
}

export async function clearRetiredFlops() {
  const paths = await gtoCommand<string[]>('cleanup')
  if (!supabase || !paths.length) return
  const { error } = await supabase.storage.from(gtoBucket).remove(paths)
  if (error) throw new Error(error.message)
  for (const path of paths) await gtoCommand('forget', { path })
}
