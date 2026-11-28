import { gtoMatchup } from './gtoGame.ts'
import type { GtoNode, GtoStudy } from './gtoPreflop.ts'
import { flopSha256, type FlopMatch, type Pair } from './gtoFlopFormat.ts'

export async function buildFlopMatch(study: GtoStudy, preflop: GtoNode): Promise<FlopMatch | null> {
  const matchup = gtoMatchup(preflop.game)
  if (!matchup?.headsUp || !matchup.effectiveStack || (study.config.rake?.percent ?? 0) > 0) return null
  const players = matchup.players
  const incoming = players.map(player => preflop.incomingRanges[player.position])
  if (!incoming.every(range => range && range.provenance !== 'overlapping-export' && range.weights.some(Boolean))) return null
  return {
    library: study.kind === 'builtin' ? study.libraryKey : 'custom-' + study.source.presetId,
    revision: study.kind === 'builtin' ? 1 : study.source.revision,
    sourceHash: study.source.fingerprint,
    configuration: study.kind === 'builtin'
      ? await flopSha256(new TextEncoder().encode(JSON.stringify(study.config))) : study.source.configurationFingerprint,
    path: preflop.id, positions: players.map(player => player.position) as Pair<string>, pot: preflop.game.pot,
    stack: matchup.effectiveStack, unitsPerBb: study.config.unitsPerBb,
    ranges: incoming.map(range => range!.weights) as Pair<Float64Array>,
  }
}
export type FlopLaunch = { match: FlopMatch; board: number[] }
