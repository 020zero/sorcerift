# Online tooling licences

No new visual/audio assets were imported. Existing artwork provenance and licences remain in `ASSETS.md`.

New direct development/test packages, verified from the installed pinned package metadata:

| Package                     | Version      | SPDX licence      |
| --------------------------- | ------------ | ----------------- |
| `wrangler`                  | 4.166.0      | MIT OR Apache-2.0 |
| `@cloudflare/workers-types` | 5.20261121.1 | MIT OR Apache-2.0 |
| `ws`                        | 8.23.0       | MIT               |
| `@types/ws`                 | 8.18.1       | MIT               |

`package-lock.json` pins their transitive development dependencies. Wrangler/Miniflare use their required esbuild-wasm 0.28.2 overrides; the existing Vite override remains 0.24.2. Game runtime dependencies remain Phaser 3.90, React 19 and React DOM 19. These tools are free software; that does not imply unlimited free hosting. No `node_modules`, local Durable Object data, credentials, tool cache or account files are included in the delivery archive.
