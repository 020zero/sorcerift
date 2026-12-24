<div align="center">

[![SORCERIFT](docs/media/banner.webp)](https://sorcerift.sorceriftgame.workers.dev/)

**A real-time multiplayer wizard arena that runs in the browser, on phones and desktops.**

[![CI](https://github.com/020zero/sorcerift/actions/workflows/ci.yml/badge.svg)](https://github.com/020zero/sorcerift/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![Phaser](https://img.shields.io/badge/Phaser-3.90-8b5cf6)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Durable%20Objects-f38020?logo=cloudflare&logoColor=white)

### [▶ Play SORCERIFT](https://sorcerift.sorceriftgame.workers.dev/)

No install and no account. Share a room code to play with friends.

</div>

![Four Wizards fighting in the Gothic Citadel](docs/media/gameplay.webp)

## The game

Pick a Mage, learn its signature spell, and fight across layered arenas with breakable cover.

- **Online free-for-all** for two to six players, by quick match or private room code
- **Survival** against waves of enemies, with a different boss in each arena
- **Training** with targets, movement lessons and all four Mages
- **Touch, mouse and keyboard** controls, with sticks that appear where your thumbs land

| Mage          | Basic attack                                    | Signature spell                                              |
| ------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| **Wanderer**  | Arcane Bolt: fast, long range                   | **Phase Shift**: teleport a short distance                   |
| **Fire**      | Fireball: slow, with splash damage              | **Meteor Fall**: mark an area, then drop a meteor on it      |
| **Lightning** | Lightning Bolt: the fastest attack in the game  | **Storm Chain**: lightning that jumps between nearby targets |
| **Wizard**    | Piercing Comet: passes through the first target | **Mystic Prison**: a field that slows and damages            |

| Mystic Prison                                               | On a phone                                              |
| ----------------------------------------------------------- | ------------------------------------------------------- |
| ![The Mystic Prison spell field](docs/media/signature.webp) | ![Touch controls during a match](docs/media/phone.webp) |

## How it works

The server owns the match. Browsers send only their inputs, and draw a prediction while they wait.

```mermaid
flowchart TB
  subgraph Browser
    UI[React menus and HUD] --> Client[Connection]
    Client --> Scene[Phaser scene<br/>prediction and interpolation]
  end
  subgraph Cloudflare
    Worker[Worker<br/>routing, origin checks] --> Directory[(RoomDirectory<br/>codes, quick match)]
    Worker --> Room[(ArenaRoom<br/>one per match)]
  end
  Client -- "create or join" --> Worker
  Client <-- "inputs 30 per second<br/>snapshots 15 per second" --> Room
  Room -.-> Sim{{Shared TypeScript simulation}}
  Scene -.-> Sim
```

**One simulation, three places.** The same TypeScript runs the online match on the server, offline
Survival in the browser, and the movement prediction in between. A physics or balance change cannot
drift between them. See [`simulation.ts`](src/online/simulation.ts) and
[`movement.ts`](src/online/movement.ts).

**Movement feels instant.** The client moves you immediately, then replays unconfirmed inputs over
each server update and eases out any difference. Other players are interpolated between snapshots.
See [`presentation.ts`](src/online/presentation.ts).

**The server trusts nothing.** Clients cannot send a position, damage or a hit. Every message is
checked for size, rate and exact shape. See [`protocol.ts`](src/online/protocol.ts).

**Matches survive bad networks.** Players have 30 seconds to reconnect to their Mage, silent
connections are replaced, and rooms are saved so they can recover from a server restart. See
[`server/index.ts`](server/index.ts).

There is more in the [architecture guide](docs/ARCHITECTURE.md).

## Run it locally

You need Node.js 22.6 or later.

```sh
git clone https://github.com/020zero/sorcerift.git
cd sorcerift
npm ci
npm run assets:placeholder
npm run dev
```

Some of the game's art is licensed for use in the game but not for redistribution, so it is not in
this repository. `assets:placeholder` creates stand-ins so everything runs. The
[live game](https://sorcerift.sorceriftgame.workers.dev/) has the full art.

For multiplayer, build the game and start the local Worker, then open http://127.0.0.1:8787 in two
windows:

```sh
npm run build
npm run online:dev
```

<details>
<summary>Restoring the original art</summary>

If you have an authorised copy of the art, this checks each file against its SHA-256 hash and copies
it in:

```sh
npm run assets:local -- "/path/to/your/authorized/sorcerift-checkout"
```

The list of files is in [local-assets.json](local-assets.json), and sources are in
[ASSETS.md](ASSETS.md).

</details>

## Quality

```sh
npm run check
```

This runs the formatter check, both type checks, the linter and the unit tests. The same checks and a
production build run on every pull request and every push to `main`. The unit tests cover the
simulation, netcode, server rooms, enemy AI and combat rules. Playwright scripts in [`tests/`](tests) drive the real game in a browser.

## Project layout

| Path            | What is there                                                        |
| --------------- | -------------------------------------------------------------------- |
| `src/game/`     | Combat, arenas, movement rules and Phaser rendering                  |
| `src/online/`   | Shared match simulation, protocol, prediction and the online screens |
| `src/survival/` | Waves, enemy AI, navigation and bosses                               |
| `src/audio/`    | Adaptive music, ambience and sound effects                           |
| `server/`       | Cloudflare Worker and Durable Objects                                |
| `tests/`        | Unit tests and browser scripts                                       |
| `tools/`        | Asset preparation, checks and media capture                          |

## Credits

Art by [LuizMelo](https://luizmelo.itch.io/), [Ansimuz](https://ansimuz.itch.io/),
[CraftPix](https://craftpix.net/) and [Mira Forge](https://miraforge.itch.io/). Third-party assets
and dependencies keep their own licences: see [ASSETS.md](ASSETS.md) and
[ONLINE-TOOLING-LICENSES.md](ONLINE-TOOLING-LICENSES.md).
