# Architecture

SORCERIFT has three modes that share one rule set. This guide covers how they fit together, and why.

## The shared simulation

`MatchSimulation` in [`src/online/simulation.ts`](../src/online/simulation.ts) is plain TypeScript
with no browser, Phaser or Cloudflare imports. It advances a match by one fixed tick: movement,
collisions, projectiles, signature spells, breakable props, health packs and respawns.

| Where         | What it does with the simulation                                          |
| ------------- | ------------------------------------------------------------------------- |
| `ArenaRoom`   | Runs it 30 times a second as the authority for an online match            |
| `SurvivalRun` | Runs it in the browser, with AI-controlled fighters and no network        |
| `OnlineScene` | Reuses its movement solver to predict the local player                    |
| Unit tests    | Run it directly in Node, so a whole match can be tested without a browser |

Survival plugs into the same renderer as online play. `SurvivalConnection` has the same shape as
`OnlineConnection`, but reads from a local simulation instead of a socket.

Balance numbers live in one place, `src/game/combatProfiles.ts`.

## Online play

### Rooms

The Worker in [`server/index.ts`](../server/index.ts) checks origins and routes requests to two kinds
of Durable Object:

- **`RoomDirectory`** is a single object. It creates room codes, finds quick matches, and limits how
  many rooms can be open.
- **`ArenaRoom`** is one object per room. It owns the sockets, the lobby and the match.

Each player gets a random token when they join. The room stores only its hash, and the token is what
lets a player reconnect to the same Mage.

### One frame of input

1. The browser sends movement, aim, buttons and a sequence number, 30 times a second.
2. The room keeps the latest input for each player and applies it on the next tick.
3. Every second tick, the room sends a snapshot with the last sequence number it applied.
4. The browser drops confirmed inputs, replays the rest on top of the snapshot, and eases out any
   remaining difference. A gap of 96 pixels or more snaps instead.

Other players are drawn 100 ms in the past, between two known snapshots. The client never guesses
where an opponent or a spell will be next, so it cannot show a hit the server did not confirm.

### Bad networks

- If the send queue backs up, old movement is dropped and only the newest input is kept. Jumps are
  sent as counters, so a dropped message cannot lose one.
- A player who disconnects has 30 seconds to return. Their Mage stays in the match and can be hit.
- The server answers every heartbeat. If a connection is silent for 12.5 seconds, the client replaces
  it.
- The room saves the match every five seconds. After a restart it restores the match and gives
  disconnected players the usual time to return.

### Trust

The protocol has no message for position, health or damage. `parseMessage` rejects anything with
unknown fields, values out of range, or more than 2 KB of text. The room closes connections that send
too many messages, or several invalid ones.

## Survival

`EnemyBrain` thinks about ten times a second, on a slightly different schedule for each enemy.
Enemies move using the same inputs as a player, so they obey the same physics.

Routes between platforms are calculated ahead of time by
[`tools/build-survival-nav.mjs`](../tools/build-survival-nav.mjs) and saved with take-off points and
second-jump timing. A test compares a hash of the arena layout with the one the routes were built
from, so routes cannot go stale unnoticed.

## Rendering and audio

React draws menus and the HUD. Phaser draws the world. The arena stonework and crystals are generated
in code, which keeps downloads small. If the browser loses its graphics context, Training and
Survival pause until it returns. An online match carries on, and your inputs stop until the picture is
back.

Music and ambience are loaded when needed and crossfaded. Survival adds a second music layer as a
fight gets harder.

## Testing

- **Unit tests** (`npm test`) run on Node's built-in test runner, directly on the TypeScript source.
- **Server tests** load the real Worker classes with small stand-ins for the Cloudflare runtime, to
  cover restarts, hibernation, rematches and failed room creation.
- **Browser scripts** (`tests/*-browser.mjs`) use Playwright to play the built game.
- **Media capture** (`npm run media`) stages a real four-player match for the README images.
