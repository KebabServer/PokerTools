import { useLayoutEffect, useRef } from 'react'
import { readStudyFile } from './studyFiles.ts'
import { createSolverStorage, type SavedSolution } from './turnRiverLab/storage.ts'
import solverPage from './turnRiverLab/solver.html?raw'
import type { FlopLaunch } from './gtoFlopMatch.ts'
import { decodeCompactFlop, encodeCompactFlop, flopBoardKey, flopSha256, gzipFlop, verifiedFlop, type FlopCapture, type FlopDiagnostics } from './gtoFlopFormat.ts'
import { cachedFlop, createFlopCache } from './gtoFlopCache.ts'
import { downloadFlop } from './gtoFlopResolve.ts'

const assetBase = new URL(import.meta.env.BASE_URL + 'turn-river-lab/', window.location.origin).href
const documentSource = solverPage.replaceAll('LAB_ASSET_BASE', assetBase)
const bridgeScope = 'poker-tools-turn-river-lab'

function solutionId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 80
}

function savedSolution(value: unknown): value is SavedSolution {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<SavedSolution>
  return solutionId(row.id) && typeof row.label === 'string' && row.label.length <= 256
    && !!row.data && typeof row.data === 'object'
}

export default function TurnRiverLab({ userId, flopLaunch }: { userId: string; flopLaunch: FlopLaunch | null }) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const launchRef = useRef(flopLaunch)
  const launchSequence = useRef(0)
  function sendLaunch() {
    if (launchRef.current) frameRef.current?.contentWindow?.postMessage({
      scope: bridgeScope, type: 'gto-flop-launch', launch: launchRef.current, sequence: launchSequence.current,
    }, '*')
  }

  useLayoutEffect(() => {
    launchRef.current = flopLaunch
    launchSequence.current++
    sendLaunch()
  }, [flopLaunch])

  useLayoutEffect(() => {
    const controller = new AbortController()
    const storage = createSolverStorage(userId)
    async function request(action: unknown, value: unknown) {
      switch (action) {
        case 'flop-library':
          return readStudyFile('turn-river-lab/flop-library.tsv', controller.signal)
            .catch(() => { throw new Error('Couldn’t load the flop library.') })
        case 'list-solutions':
          return storage.list()
        case 'load-solution':
          if (solutionId(value)) return storage.load(value)
          break
        case 'save-solution':
          if (savedSolution(value)) return storage.save(value)
          break
        case 'delete-solution':
          if (solutionId(value)) return storage.remove(value)
          break
        case 'save-gto-flop': {
          const launch = launchRef.current
          const payload = value as { capture?: FlopCapture; config?: Record<string, unknown>; diagnostics?: FlopDiagnostics; sequence?: number } | null
          if (!launch || payload?.sequence !== launchSequence.current || !payload.capture || !payload.config || !payload.diagnostics ||
            flopBoardKey(launch.board) !== flopBoardKey(payload.capture.board))
            throw new Error('Load this matchup and board from the GTO Library again.')
          const bytes = await encodeCompactFlop(launch.match, payload.capture, payload.config, payload.diagnostics, 'TurnRiverLab PTF1')
          const [compressed, solution] = await Promise.all([gzipFlop(bytes), decodeCompactFlop(bytes)])
          const sha = await flopSha256(compressed)
          if (controller.signal.aborted || payload.sequence !== launchSequence.current)
            throw new Error('The linked flop changed before the file was ready.')
          const file = new Blob([compressed], { type: 'application/gzip' })
          downloadFlop(file, flopBoardKey(launch.board))
          try {
            if (!await createFlopCache(userId).save(cachedFlop(solution, file, sha, 'local', verifiedFlop(solution.header))))
              throw new Error('Cache limit exceeded.')
            window.dispatchEvent(new Event('gto-flop-files'))
            return 'Flop saved in this browser and downloaded. Open GTO Library to browse it.'
          } catch {
            return 'Flop downloaded. Increase the GTO Library cache limit to import it in this browser.'
          }
        }
      }
      throw new Error('Invalid solver request.')
    }

    function receive(event: MessageEvent) {
      const frame = frameRef.current
      const message = event.data
      if (!frame || event.source !== frame.contentWindow || event.origin !== 'null' || message?.scope !== bridgeScope) return
      const port = event.ports[0]
      if (!port) return
      void request(message.action, message.value)
        .then(value => port.postMessage({ ok: true, value }))
        .catch(error => port.postMessage({ ok: false, error: error instanceof Error ? error.message : 'Solver request failed.' }))
        .finally(() => port.close())
    }

    window.addEventListener('message', receive)
    return () => {
      controller.abort()
      window.removeEventListener('message', receive)
    }
  }, [userId])

  return <iframe ref={frameRef} className="turn-river-lab-frame" title="TurnRiverLab solver"
    srcDoc={documentSource} referrerPolicy="no-referrer"
    onLoad={sendLaunch}
    sandbox="allow-scripts allow-downloads allow-popups allow-popups-to-escape-sandbox"
    allow="clipboard-write *" />
}
