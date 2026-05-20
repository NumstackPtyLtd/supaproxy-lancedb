import type { VectorStore } from '@supaproxy/core/ports/vector-store'
import { LanceDBVectorStore } from './LanceDBVectorStore.js'

export function createLanceDBVectors(dbPath: string): VectorStore {
  return new LanceDBVectorStore(dbPath)
}

export { LanceDBVectorStore } from './LanceDBVectorStore.js'
