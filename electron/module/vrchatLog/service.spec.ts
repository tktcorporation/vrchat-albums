import { Effect, Exit } from 'effect';
import { describe, expect, it } from 'vitest';

import { VRChatLogLineSchema } from './model';
import { extractPlayerJoinInfoFromLog } from './parsers/playerActionParser';

describe('extractPlayerJoinInfoFromLog', () => {
  it('should extract player join info with player ID', () => {
    const logLine = VRChatLogLineSchema.parse(
      '2025.01.07 23:25:34 Log        -  [Behaviour] OnPlayerJoined プレイヤーA (usr_8862b082-dbc8-4b6d-8803-e834f833b498)',
    );
    const value = Effect.runSync(extractPlayerJoinInfoFromLog(logLine));
    expect(value.logType).toBe('playerJoin');
    expect(value.playerName).toBe('プレイヤーA');
    expect(value.playerId).toBe('usr_8862b082-dbc8-4b6d-8803-e834f833b498');
    expect(value.joinDate).toBeInstanceOf(Date);
  });

  it('should extract player join info without player ID', () => {
    const logLine = VRChatLogLineSchema.parse(
      '2025.01.07 23:25:34 Log        -  [Behaviour] OnPlayerJoined プレイヤーB',
    );
    const value = Effect.runSync(extractPlayerJoinInfoFromLog(logLine));
    expect(value.logType).toBe('playerJoin');
    expect(value.playerName).toBe('プレイヤーB');
    expect(value.playerId).toBe(null);
    expect(value.joinDate).toBeInstanceOf(Date);
  });

  it('should return error for invalid log format', () => {
    const logLine = VRChatLogLineSchema.parse(
      '2025.01.07 23:25:34 Log        -  Invalid log format',
    );
    const exit = Effect.runSyncExit(extractPlayerJoinInfoFromLog(logLine));
    expect(Exit.isFailure(exit)).toBe(true);
  });
});
