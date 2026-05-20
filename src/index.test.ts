import { describe, it, expect, vi } from 'vitest'

vi.mock('@lancedb/lancedb', () => ({
  connect: vi.fn().mockResolvedValue({}),
}))

import { createLanceDBVectors, LanceDBVectorStore } from './index.js'

describe('createLanceDBVectors', () => {
  it('returns a VectorStore instance', () => {
    const store = createLanceDBVectors('/tmp/test-lance')

    expect(store).toBeInstanceOf(LanceDBVectorStore)
    expect(typeof store.upsert).toBe('function')
    expect(typeof store.search).toBe('function')
    expect(typeof store.deleteBySource).toBe('function')
    expect(typeof store.deleteByWorkspace).toBe('function')
  })
})
