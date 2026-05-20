import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Hoisted mocks (available inside vi.mock factory) ───────────────────────
const {
  mockDelete,
  mockAdd,
  mockVectorSearch,
  mockTable,
  mockTableNames,
  mockOpenTable,
  mockCreateTable,
  mockDropTable,
  mockConnection,
  mockConnect,
} = vi.hoisted(() => {
  const mockDelete = vi.fn()
  const mockAdd = vi.fn()
  const mockVectorSearch = vi.fn()

  const mockTable = {
    delete: mockDelete,
    add: mockAdd,
    vectorSearch: mockVectorSearch,
  }

  const mockTableNames = vi.fn<() => Promise<string[]>>()
  const mockOpenTable = vi.fn()
  const mockCreateTable = vi.fn()
  const mockDropTable = vi.fn()

  const mockConnection = {
    tableNames: mockTableNames,
    openTable: mockOpenTable,
    createTable: mockCreateTable,
    dropTable: mockDropTable,
  }

  const mockConnect = vi.fn().mockResolvedValue(mockConnection)

  return {
    mockDelete,
    mockAdd,
    mockVectorSearch,
    mockTable,
    mockTableNames,
    mockOpenTable,
    mockCreateTable,
    mockDropTable,
    mockConnection,
    mockConnect,
  }
})

vi.mock('@lancedb/lancedb', () => ({
  connect: mockConnect,
}))

import { LanceDBVectorStore } from './LanceDBVectorStore.js'

// ── Helpers ────────────────────────────────────────────────────────────────
function makeRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'rec-1',
    vector: [0.1, 0.2, 0.3],
    text: 'hello world',
    sourceId: 'src-1',
    workspaceId: 'ws-abc',
    ...overrides,
  }
}

// ── Tests ──────────────────────────────────────────────────────────────────
describe('LanceDBVectorStore', () => {
  let store: LanceDBVectorStore

  beforeEach(() => {
    vi.clearAllMocks()
    store = new LanceDBVectorStore('/tmp/test-lance')
    mockOpenTable.mockResolvedValue(mockTable)
    mockCreateTable.mockResolvedValue(mockTable)
  })

  // ── tableName sanitisation ─────────────────────────────────────────────
  describe('tableName sanitisation', () => {
    it('replaces non-alphanumeric characters with underscores', async () => {
      mockTableNames.mockResolvedValue([])
      mockCreateTable.mockResolvedValue(mockTable)

      await store.upsert('my-workspace.v2!', [makeRecord({ workspaceId: 'my-workspace.v2!' })])

      expect(mockCreateTable).toHaveBeenCalledWith(
        'ws_my_workspace_v2_',
        expect.any(Array),
      )
    })

    it('keeps alphanumeric characters and underscores intact', async () => {
      mockTableNames.mockResolvedValue([])
      mockCreateTable.mockResolvedValue(mockTable)

      await store.upsert('simple_ws_123', [makeRecord({ workspaceId: 'simple_ws_123' })])

      expect(mockCreateTable).toHaveBeenCalledWith(
        'ws_simple_ws_123',
        expect.any(Array),
      )
    })
  })

  // ── upsert ─────────────────────────────────────────────────────────────
  describe('upsert', () => {
    it('is a no-op for empty records', async () => {
      await store.upsert('ws-abc', [])

      expect(mockConnect).not.toHaveBeenCalled()
      expect(mockTableNames).not.toHaveBeenCalled()
    })

    it('creates a new table when one does not exist', async () => {
      mockTableNames.mockResolvedValue([])

      const record = makeRecord()
      await store.upsert('ws-abc', [record])

      expect(mockCreateTable).toHaveBeenCalledWith('ws_ws_abc', [
        {
          id: 'rec-1',
          vector: [0.1, 0.2, 0.3],
          text: 'hello world',
          source_id: 'src-1',
          workspace_id: 'ws-abc',
          metadata_json: '{}',
        },
      ])
    })

    it('adds to an existing table after deduplicating by source', async () => {
      mockTableNames.mockResolvedValue(['ws_ws_abc'])
      mockDelete.mockResolvedValue(undefined)
      mockAdd.mockResolvedValue(undefined)

      const records = [
        makeRecord({ id: 'r1', sourceId: 'src-A' }),
        makeRecord({ id: 'r2', sourceId: 'src-A' }),
        makeRecord({ id: 'r3', sourceId: 'src-B' }),
      ]

      await store.upsert('ws-abc', records)

      // Should deduplicate source IDs — delete called once per unique sourceId
      expect(mockDelete).toHaveBeenCalledTimes(2)
      expect(mockDelete).toHaveBeenCalledWith("source_id = 'src-A'")
      expect(mockDelete).toHaveBeenCalledWith("source_id = 'src-B'")

      // All rows added in one call
      expect(mockAdd).toHaveBeenCalledTimes(1)
      expect(mockAdd).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ id: 'r1' }),
          expect.objectContaining({ id: 'r2' }),
          expect.objectContaining({ id: 'r3' }),
        ]),
      )
    })

    it('serialises metadata to JSON', async () => {
      mockTableNames.mockResolvedValue([])

      const record = makeRecord({ metadata: { lang: 'en' } })
      await store.upsert('ws-abc', [record])

      expect(mockCreateTable).toHaveBeenCalledWith(
        'ws_ws_abc',
        expect.arrayContaining([
          expect.objectContaining({ metadata_json: '{"lang":"en"}' }),
        ]),
      )
    })
  })

  // ── search ─────────────────────────────────────────────────────────────
  describe('search', () => {
    it('returns empty array when the table does not exist', async () => {
      mockTableNames.mockResolvedValue([])

      const results = await store.search('ws-abc', [0.1], 10)

      expect(results).toEqual([])
      expect(mockOpenTable).not.toHaveBeenCalled()
    })

    it('maps results with score = 1/(1+distance)', async () => {
      mockTableNames.mockResolvedValue(['ws_ws_abc'])

      const limitFn = vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([
        { id: 'r1', text: 'hello', source_id: 'src-1', metadata_json: '{"k":"v"}', _distance: 1 },
      ]) })
      mockVectorSearch.mockReturnValue({ limit: limitFn })

      const results = await store.search('ws-abc', [0.1, 0.2], 5)

      expect(mockVectorSearch).toHaveBeenCalledWith([0.1, 0.2])
      expect(limitFn).toHaveBeenCalledWith(5)
      expect(results).toEqual([
        { id: 'r1', text: 'hello', sourceId: 'src-1', score: 0.5, metadata: { k: 'v' } },
      ])
    })

    it('returns score 0 when _distance is null', async () => {
      mockTableNames.mockResolvedValue(['ws_ws_abc'])

      const limitFn = vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([
        { id: 'r1', text: 'hello', source_id: 'src-1', metadata_json: null, _distance: null },
      ]) })
      mockVectorSearch.mockReturnValue({ limit: limitFn })

      const results = await store.search('ws-abc', [0.1], 5)

      expect(results).toEqual([
        { id: 'r1', text: 'hello', sourceId: 'src-1', score: 0, metadata: undefined },
      ])
    })

    it('skips records with invalid metadata JSON', async () => {
      mockTableNames.mockResolvedValue(['ws_ws_abc'])

      const limitFn = vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([
        { id: 'r1', text: 'good', source_id: 'src-1', metadata_json: '{"ok":true}', _distance: 0 },
        { id: 'r2', text: 'bad', source_id: 'src-2', metadata_json: '{broken', _distance: 0 },
        { id: 'r3', text: 'also-good', source_id: 'src-3', metadata_json: null, _distance: 0 },
      ]) })
      mockVectorSearch.mockReturnValue({ limit: limitFn })

      const results = await store.search('ws-abc', [0.1], 10)

      expect(results).toHaveLength(2)
      expect(results.map(r => r.id)).toEqual(['r1', 'r3'])
    })
  })

  // ── deleteBySource ─────────────────────────────────────────────────────
  describe('deleteBySource', () => {
    it('is a no-op when the table does not exist', async () => {
      mockTableNames.mockResolvedValue([])

      await store.deleteBySource('ws-abc', 'src-1')

      expect(mockOpenTable).not.toHaveBeenCalled()
      expect(mockDelete).not.toHaveBeenCalled()
    })

    it('deletes by source_id filter', async () => {
      mockTableNames.mockResolvedValue(['ws_ws_abc'])
      mockDelete.mockResolvedValue(undefined)

      await store.deleteBySource('ws-abc', 'src-42')

      expect(mockOpenTable).toHaveBeenCalledWith('ws_ws_abc')
      expect(mockDelete).toHaveBeenCalledWith("source_id = 'src-42'")
    })
  })

  // ── deleteByWorkspace ──────────────────────────────────────────────────
  describe('deleteByWorkspace', () => {
    it('is a no-op when the table does not exist', async () => {
      mockTableNames.mockResolvedValue([])

      await store.deleteByWorkspace('ws-abc')

      expect(mockDropTable).not.toHaveBeenCalled()
    })

    it('drops the table when it exists', async () => {
      mockTableNames.mockResolvedValue(['ws_ws_abc'])
      mockDropTable.mockResolvedValue(undefined)

      await store.deleteByWorkspace('ws-abc')

      expect(mockDropTable).toHaveBeenCalledWith('ws_ws_abc')
    })
  })
})
