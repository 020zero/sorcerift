// Online transport/session rules. Combat balance comes only from game/combatProfiles.
export const NET = Object.freeze({
  version: 1,
  tickHz: 30,
  snapshotHz: 15,
  inputHz: 30,
  maxPlayers: 6,
  minPlayers: 2,
  matchMs: 180000,
  countdownMs: 3000,
  reconnectMs: 30000,
  inputTimeoutMs: 250,
  heartbeatMs: 5000,
  disconnectMs: 15000,
  lobbyMs: 300000,
  resultMs: 60000,
  maxMessageBytes: 2048,
  maxMessagesPerSecond: 60,
});
