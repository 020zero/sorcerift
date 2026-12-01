# SORCERIFT

SORCERIFT is a mobile-first wizard arena with four Mages, three arenas, solo Training and Survival, and online free-for-all matches for up to six players.

[Play SORCERIFT](https://sorcerift.sorceriftgame.workers.dev/)

The frontend uses React, Vite and Phaser. Online rooms and matches use WebSockets and Cloudflare Durable Objects.

## Run locally

Use Node.js 22.6 or later. Restore the local art before launching or running the asset integrity tests.

    npm ci
    npm run assets:local -- "/path/to/your/authorized/sorcerift-checkout"
    npm run dev

The asset command copies only the prepared files named in [local-assets.json](local-assets.json) and checks their SHA-256 hashes. You can also use the asset links and recipes in [ASSETS.md](ASSETS.md) and the runtime manifests to prepare the files locally. The repository includes code, redistributable assets and project media. It excludes raw or derived art where public source redistribution is restricted or unclear, along with arena previews containing that art. [CraftPix terms](https://craftpix.net/file-licenses/) · [Mira Forge terms](https://miraforge.itch.io/free-pixel-magic-circles)

For local multiplayer, build the game and start the local Worker. Open the same address in two browser windows, then create a room and join it using the room code.

    npm run build
    npm run online:dev

Local Worker: http://127.0.0.1:8787

## Checks

    npm test
    npm run typecheck
    npm run typecheck:server
    npm run lint
    npm run build

Third-party assets and dependencies retain their own terms. See [asset provenance](ASSETS.md) and [online tooling notices](ONLINE-TOOLING-LICENSES.md).
