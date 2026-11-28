import { flopBoardKey, flopMatchKey, type CompactFlop } from './gtoFlopFormat.ts'

export const defaultFlopCacheBytes = 50_000_000
export type CachedFlop = {
  key: string; matchKey: string; sha: string; board: number[]; verified: boolean
  touched: number; file: Blob; source: 'local' | 'cloud'
}

export function currentCachedFlops<T extends Pick<CachedFlop, 'source' | 'sha'>>(entries: T[], catalogDigests: ReadonlySet<string> | null) {
  return catalogDigests === null ? entries : entries.filter(entry => entry.source === 'local' || catalogDigests.has(entry.sha))
}

export function flopCacheOverflow(entries: Pick<CachedFlop, 'key' | 'touched' | 'file'>[], limit: number) {
  let bytes = entries.reduce((total, entry) => total + entry.file.size, 0)
  const evicted: string[] = []
  for (const entry of [...entries].sort((a, b) => a.touched - b.touched || a.key.localeCompare(b.key))) {
    if (bytes <= limit) break
    bytes -= entry.file.size
    evicted.push(entry.key)
  }
  return { bytes, evicted }
}

export function cachedFlop(solution: CompactFlop, file: Blob, sha: string, source: CachedFlop['source'], verified: boolean): CachedFlop {
  const matchKey = flopMatchKey(solution.match)
  return { key: JSON.stringify([matchKey, flopBoardKey(solution.header.board), source]),
    matchKey, sha, board: solution.header.board, verified, touched: Date.now(), file, source }
}

export function createFlopCache(userId: string) {
  async function transact<T>(mode: IDBTransactionMode, run: (files: IDBObjectStore, settings: IDBObjectStore, result: (value: T) => void) => void) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('PokerTools-gto-flops:' + userId, 1)
      open.onupgradeneeded = () => {
        open.result.createObjectStore('files', { keyPath: 'key' }).createIndex('matchKey', 'matchKey')
        open.result.createObjectStore('settings')
      }
      open.onerror = () => reject(open.error)
      open.onsuccess = () => resolve(open.result)
    })
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(['files', 'settings'], mode)
        let value: T
        tx.oncomplete = () => resolve(value)
        tx.onabort = () => reject(tx.error ?? new Error('The flop cache transaction was interrupted.'))
        run(tx.objectStore('files'), tx.objectStore('settings'), result => { value = result })
      })
    } finally { db.close() }
  }

  return {
    list: (key: string) => transact<CachedFlop[]>('readonly', (files, _, set) => {
      const request = files.index('matchKey').getAll(key)
      request.onsuccess = () => set(request.result)
    }),
    status: () => transact<{ bytes: number; limit: number; count: number }>('readonly', (files, settings, set) => {
      const limit = settings.get('limit')
      const all = files.getAll()
      all.onsuccess = () => set({
        bytes: (all.result as CachedFlop[]).reduce((sum, item) => sum + item.file.size, 0),
        limit: limit.result ?? defaultFlopCacheBytes, count: all.result.length,
      })
    }),
    save: (entry: CachedFlop) => transact<boolean>('readwrite', (files, settings, set) => {
      const limit = settings.get('limit')
      limit.onsuccess = () => {
        if (entry.file.size > (limit.result ?? defaultFlopCacheBytes)) { set(false); return }
        files.put(entry)
        const all = files.getAll()
        all.onsuccess = () => {
          const { evicted } = flopCacheOverflow(all.result, limit.result ?? defaultFlopCacheBytes)
          evicted.forEach(key => files.delete(key))
          set(!evicted.includes(entry.key))
        }
      }
    }),
    remove: (key: string) => transact<void>('readwrite', files => { files.delete(key) }),
    clear: () => transact<void>('readwrite', files => { files.clear() }),
    setLimit: (limit: number) => transact<void>('readwrite', (files, settings) => {
      if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Enter a nonnegative cache limit.')
      settings.put(limit, 'limit')
      const all = files.getAll()
      all.onsuccess = () => flopCacheOverflow(all.result, limit).evicted.forEach(key => files.delete(key))
    }),
  }
}
export type FlopCache = ReturnType<typeof createFlopCache>
