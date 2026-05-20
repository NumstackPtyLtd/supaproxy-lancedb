# @supaproxy/lancedb
LanceDB vector store adapter for SupaProxy. Embedded vector search with per-workspace isolation.

## Install
```sh
pnpm add @supaproxy/lancedb
```

## Usage
```ts
import { createLanceDBVectors } from '@supaproxy/lancedb'
const vectorStore = createLanceDBVectors('/path/to/db')
```
