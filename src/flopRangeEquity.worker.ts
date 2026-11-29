import { calculateFlopRangeEquity, type FlopEquityInput, type FlopEquityResult } from './flopRangeEquity.ts'

export type FlopEquityMessage = { type: 'progress'; progress: number }
  | { type: 'result'; result: FlopEquityResult }
  | { type: 'error'; message: string }

self.onmessage = ({ data }: MessageEvent<FlopEquityInput>) => {
  const send = (message: FlopEquityMessage) => self.postMessage(message)
  try {
    const result = calculateFlopRangeEquity(data, progress => send({ type: 'progress', progress }))
    send({ type: 'result', result })
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
