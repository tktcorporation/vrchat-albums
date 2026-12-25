import * as nodeFs from 'node:fs';

import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import type { InitProgressRun } from '../initProgress/emitter';
// import type { VRChatWorldJoinLog } from '../vrchatLog/service';
import * as vrchatLogService from '../vrchatLog/service';
import { VRChatPhotoDirPathSchema } from '../vrchatPhoto/valueObjects';
import * as vrchatPhotoService from '../vrchatPhoto/vrchatPhoto.service';
import type { VRChatPlayerJoinLogModel } from '../VRChatPlayerJoinLogModel/playerJoinInfoLog.model';
import * as playerJoinLogService from '../VRChatPlayerJoinLogModel/playerJoinLog.service';
import type { VRChatPlayerLeaveLogModel } from '../VRChatPlayerLeaveLogModel/playerLeaveLog.model';
import * as playerLeaveLogService from '../VRChatPlayerLeaveLogModel/playerLeaveLog.service';
import * as worldJoinLogService from '../vrchatWorldJoinLog/service';
import type { VRChatWorldJoinLogModel } from '../vrchatWorldJoinLog/VRChatWorldJoinLogModel/s_model';
import { loadLogInfoIndexFromVRChatLog } from './service';

// 必要最小限のモックを設定
vi.mock('../vrchatLog/service', () => ({
  importLogLinesFromPhotoPaths: vi.fn().mockResolvedValue(undefined),
  loadStoredLogInfos: vi.fn().mockImplementation(() =>
    Effect.succeed({
      data: [],
      errors: [],
      totalProcessed: 0,
      successCount: 0,
      errorCount: 0,
    }),
  ),
}));

vi.mock('../vrchatWorldJoinLog/service', () => ({
  findLatestWorldJoinLog: vi.fn().mockReturnValue(Effect.succeed(null)),
  createVRChatWorldJoinLogModel: vi.fn().mockReturnValue(Effect.succeed([])),
}));

vi.mock('../VRChatPlayerJoinLogModel/playerJoinLog.service', () => ({
  findLatestPlayerJoinLog: vi.fn().mockReturnValue(Effect.succeed(null)),
  createVRChatPlayerJoinLogModel: vi.fn().mockReturnValue(Effect.succeed([])),
}));

vi.mock('../VRChatPlayerLeaveLogModel/playerLeaveLog.service', () => ({
  findLatestPlayerLeaveLog: vi.fn().mockResolvedValue(null),
}));

vi.mock('../vrchatPhoto/vrchatPhoto.service', () => ({
  getVRChatPhotoDirPath: vi.fn().mockResolvedValue({ value: '/mock/photos' }),
  createVRChatPhotoPathIndex: vi
    .fn()
    .mockResolvedValue({ createdModels: [], worldJoinPhotoPaths: [] }),
}));

vi.mock('../vrchatPhotoMetadata/service', () => ({
  extractAndSaveMetadataBatch: vi.fn().mockReturnValue(Effect.succeed(0)),
}));

// getDBQueue のモック: DB Queue のトランザクション管理をスタブ化
// transaction() は同期の callback にトランザクションの代わりの値を渡して実行し、Effect でラップして返す。
// 登録するログが無いテストだけなので、callback がトランザクションを使うことは無い
vi.mock('../../lib/dbQueue', () => ({
  getDBQueue: vi.fn().mockReturnValue({
    transaction: vi
      .fn()
      .mockImplementation((callback: (tx: unknown) => unknown) => {
        return Effect.try({
          try: () => callback({}),
          catch: (e) => ({ type: 'TASK_TIMEOUT' as const, message: String(e) }),
        });
      }),
  }),
}));

// node:fsのモック
vi.mock('node:fs', () => ({
  existsSync: vi.fn().mockReturnValue(false),
  promises: {
    mkdir: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    unlink: vi.fn().mockResolvedValue(undefined),
    rmdir: vi.fn().mockResolvedValue(undefined),
  },
  statSync: vi.fn().mockReturnValue({ size: 100 }),
}));

describe('loadLogInfoIndexFromVRChatLog', () => {
  beforeEach(() => {
    // 各テストの前にモックの状態をリセット
    vi.clearAllMocks(); // 既存のモックもクリア
    registerHost(createTestHost({ paths: { userData: '/mock/user/data' } }));

    vi.mocked(worldJoinLogService.findLatestWorldJoinLog).mockReturnValue(
      Effect.succeed(null),
    );
    vi.mocked(playerJoinLogService.findLatestPlayerJoinLog).mockReturnValue(
      Effect.succeed(null),
    );
    vi.mocked(playerLeaveLogService.findLatestPlayerLeaveLog).mockResolvedValue(
      null,
    );
    // 写真関連のモックも設定（必要に応じて）
    vi.mocked(vrchatPhotoService.getVRChatPhotoDirPath).mockResolvedValue(
      VRChatPhotoDirPathSchema.parse('/mock/photos'),
    );
    vi.mocked(vrchatLogService.importLogLinesFromPhotoPaths).mockResolvedValue(
      undefined,
    );
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockResolvedValue({
      createdModels: [],
      worldJoinPhotoPaths: [],
    });
    // node:fs の existsSync をデフォルトで false に
    vi.mocked(nodeFs.existsSync).mockReturnValue(false);
  });

  const readStart = () =>
    vi.mocked(vrchatLogService.loadStoredLogInfos).mock.calls[0][0].since;

  it('excludeOldLogLoad が true で DB が空なら、保存したログを 1 年前から読む', async () => {
    const now = new Date('2024-02-15');
    vi.setSystemTime(now);
    try {
      await Effect.runPromise(
        loadLogInfoIndexFromVRChatLog({ excludeOldLogLoad: true }),
      );
      expect(readStart()).toEqual(datefns.subYears(now, 1));
    } finally {
      vi.useRealTimers();
    }
  });

  it('excludeOldLogLoad が false なら、保存したログをすべて読む', async () => {
    await Effect.runPromise(
      loadLogInfoIndexFromVRChatLog({ excludeOldLogLoad: false }),
    );
    expect(readStart()).toBeUndefined();
  });

  it('写真インデックス作成が返したパスを写真ファイル名からのログ取り込みへ渡す', async () => {
    const worldJoinPhotoPaths = [
      '/mock/photos/2024-01/VRChat_2024-01-01_12-00-00.000_wrld_00000000-0000-0000-0000-000000000000.png',
    ];
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockResolvedValue({
      createdModels: [],
      worldJoinPhotoPaths,
    });

    await Effect.runPromise(
      loadLogInfoIndexFromVRChatLog({ excludeOldLogLoad: true }),
    );

    expect(vrchatLogService.importLogLinesFromPhotoPaths).toHaveBeenCalledWith({
      photoPaths: worldJoinPhotoPaths,
    });
    // 写真インデックス作成の後に取り込む
    const indexOrder = vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex)
      .mock.invocationCallOrder[0];
    const importOrder = vi.mocked(vrchatLogService.importLogLinesFromPhotoPaths)
      .mock.invocationCallOrder[0];
    expect(indexOrder).toBeLessThan(importOrder);
  });

  it('写真インデックス作成が失敗したら写真ファイル名からのログ取り込みは行わない', async () => {
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockRejectedValue(
      new Error('unexpected'),
    );

    await expect(
      Effect.runPromise(
        loadLogInfoIndexFromVRChatLog({ excludeOldLogLoad: true }),
      ),
    ).rejects.toThrow('unexpected');
    expect(
      vrchatLogService.importLogLinesFromPhotoPaths,
    ).not.toHaveBeenCalled();
  });

  it('excludeOldLogLoad が true なら、DB にある最新の記録の日時から後の、保存したログを読む', async () => {
    const latestPlayerJoinDate = new Date('2024-02-12');
    vi.mocked(worldJoinLogService.findLatestWorldJoinLog).mockReturnValue(
      Effect.succeed({
        joinDateTime: new Date('2024-02-10'),
      } as VRChatWorldJoinLogModel),
    );
    vi.mocked(playerJoinLogService.findLatestPlayerJoinLog).mockReturnValue(
      Effect.succeed({
        joinDateTime: latestPlayerJoinDate,
      } as VRChatPlayerJoinLogModel),
    );
    vi.mocked(playerLeaveLogService.findLatestPlayerLeaveLog).mockResolvedValue(
      { leaveDateTime: new Date('2024-02-08') } as VRChatPlayerLeaveLogModel,
    );

    await Effect.runPromise(
      loadLogInfoIndexFromVRChatLog({ excludeOldLogLoad: true }),
    );

    expect(readStart()).toEqual(latestPlayerJoinDate);
  });
});

// getFrequentPlayerNames のテストは実際のデータベース接続が必要なため、
// 統合テストとして logInfoCointroller.integration.test.ts にある。

// describe('getFrequentPlayerNames', () => {
//   beforeEach(async () => {
//     // データベースをクリア
//     const { VRChatPlayerJoinLogModel } = await import('../VRChatPlayerJoinLogModel/playerJoinInfoLog.model');
//     await VRChatPlayerJoinLogModel.destroy({ where: {} });
//   });
//
//   it('プレイヤー参加ログから頻度順に上位プレイヤー名を取得する', async () => {
//     // テストデータの準備
//     const { VRChatPlayerJoinLogModel } = await import('../VRChatPlayerJoinLogModel/playerJoinInfoLog.model');
//     await VRChatPlayerJoinLogModel.bulkCreate([
//       {
//         playerName: 'Player1',
//         joinDateTime: new Date('2024-01-01'),
//         playerId: 'id1',
//       },
//       {
//         playerName: 'Player1',
//         joinDateTime: new Date('2024-01-02'),
//         playerId: 'id1',
//       },
//       {
//         playerName: 'Player1',
//         joinDateTime: new Date('2024-01-03'),
//         playerId: 'id1',
//       },
//       {
//         playerName: 'Player2',
//         joinDateTime: new Date('2024-01-01'),
//         playerId: 'id2',
//       },
//       {
//         playerName: 'Player2',
//         joinDateTime: new Date('2024-01-02'),
//         playerId: 'id2',
//       },
//       {
//         playerName: 'Player3',
//         joinDateTime: new Date('2024-01-01'),
//         playerId: 'id3',
//       },
//     ]);
//
//     // getFrequentPlayerNames をインポートしてテスト
//     const { getFrequentPlayerNames } = await import('./service');
//     const result = await getFrequentPlayerNames(3);
//
//     // 頻度順（Player1: 3回, Player2: 2回, Player3: 1回）で返されることを確認
//     expect(result).toEqual(['Player1', 'Player2', 'Player3']);
//   });
//
//   it('limitパラメータが機能することを確認', async () => {
//     // 5人のプレイヤーデータを作成
//     const { VRChatPlayerJoinLogModel } = await import('../VRChatPlayerJoinLogModel/playerJoinInfoLog.model');
//     await VRChatPlayerJoinLogModel.bulkCreate([
//       { playerName: 'Player1', joinDateTime: new Date('2024-01-01'), playerId: 'id1' },
//       { playerName: 'Player1', joinDateTime: new Date('2024-01-02'), playerId: 'id1' },
//       { playerName: 'Player1', joinDateTime: new Date('2024-01-03'), playerId: 'id1' },
//       { playerName: 'Player1', joinDateTime: new Date('2024-01-04'), playerId: 'id1' },
//       { playerName: 'Player1', joinDateTime: new Date('2024-01-05'), playerId: 'id1' },
//
//       { playerName: 'Player2', joinDateTime: new Date('2024-01-01'), playerId: 'id2' },
//       { playerName: 'Player2', joinDateTime: new Date('2024-01-02'), playerId: 'id2' },
//       { playerName: 'Player2', joinDateTime: new Date('2024-01-03'), playerId: 'id2' },
//       { playerName: 'Player2', joinDateTime: new Date('2024-01-04'), playerId: 'id2' },
//
//       { playerName: 'Player3', joinDateTime: new Date('2024-01-01'), playerId: 'id3' },
//       { playerName: 'Player3', joinDateTime: new Date('2024-01-02'), playerId: 'id3' },
//       { playerName: 'Player3', joinDateTime: new Date('2024-01-03'), playerId: 'id3' },
//
//       { playerName: 'Player4', joinDateTime: new Date('2024-01-01'), playerId: 'id4' },
//       { playerName: 'Player4', joinDateTime: new Date('2024-01-02'), playerId: 'id4' },
//
//       { playerName: 'Player5', joinDateTime: new Date('2024-01-01'), playerId: 'id5' },
//     ]);
//
//     const { getFrequentPlayerNames } = await import('./service');
//
//     // 上位2名のみ取得
//     const result = await getFrequentPlayerNames(2);
//
//     expect(result).toHaveLength(2);
//     expect(result).toEqual(['Player1', 'Player2']);
//   });
//
//   it('プレイヤーログが存在しない場合は空配列を返す', async () => {
//     const { getFrequentPlayerNames } = await import('./service');
//     const result = await getFrequentPlayerNames(5);
//
//     expect(result).toEqual([]);
//   });
//
//   it('同じ頻度のプレイヤーがいる場合でも正しく処理される', async () => {
//     // 同じ頻度のプレイヤーデータを作成
//     const { VRChatPlayerJoinLogModel } = await import('../VRChatPlayerJoinLogModel/playerJoinInfoLog.model');
//     await VRChatPlayerJoinLogModel.bulkCreate([
//       { playerName: 'PlayerA', joinDateTime: new Date('2024-01-01'), playerId: 'idA' },
//       { playerName: 'PlayerA', joinDateTime: new Date('2024-01-02'), playerId: 'idA' },
//
//       { playerName: 'PlayerB', joinDateTime: new Date('2024-01-01'), playerId: 'idB' },
//       { playerName: 'PlayerB', joinDateTime: new Date('2024-01-02'), playerId: 'idB' },
//
//       { playerName: 'PlayerC', joinDateTime: new Date('2024-01-01'), playerId: 'idC' },
//     ]);
//
//     const { getFrequentPlayerNames } = await import('./service');
//     const result = await getFrequentPlayerNames(3);
//
//     expect(result).toHaveLength(3);
//     expect(result).toContain('PlayerA');
//     expect(result).toContain('PlayerB');
//     expect(result).toContain('PlayerC');
//     // PlayerAとPlayerBは同じ頻度なので順序は不定だが、両方含まれている
//     expect(result.slice(0, 2)).toEqual(expect.arrayContaining(['PlayerA', 'PlayerB']));
//     expect(result[2]).toBe('PlayerC');
//   });
// });

describe('loadLogInfoIndexFromVRChatLog の photo_index 進捗', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(nodeFs.existsSync).mockReturnValue(false);
  });

  it('フォルダ一覧の探索・フォルダの走査・新規写真の登録の順に割り当て、進捗を戻さない', async () => {
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockImplementation(
      async (_isIncremental, onProgress) => {
        const list = (dirsListed: number, listed: number, total: number) => {
          onProgress?.({
            phase: 'list',
            dirsListed,
            dirCount: 1,
            topLevelListed: listed,
            topLevelTotal: total,
          });
        };
        list(0, 0, 2);
        list(0, 1, 2);
        list(0, 2, 2);
        list(1, 0, 0);
        onProgress?.({ phase: 'scan', foldersScanned: 0, totalFolders: 2 });
        onProgress?.({ phase: 'scan', foldersScanned: 1, totalFolders: 2 });
        onProgress?.({ phase: 'scan', foldersScanned: 2, totalFolders: 2 });
        onProgress?.({ phase: 'register', handled: 0, total: 4 });
        onProgress?.({
          phase: 'register',
          handled: 2,
          total: 4,
          currentMonth: '2024-08',
        });
        onProgress?.({ phase: 'register', handled: 4, total: 4 });
        return { createdModels: [], worldJoinPhotoPaths: [] };
      },
    );
    const run: InitProgressRun = {
      runId: 1,
      kind: 'startup',
      stage: vi.fn(),
      setLaunch: vi.fn(),
      dbUpdated: vi.fn(),
      flushStats: vi.fn(() => Promise.resolve()),
      end: vi.fn(),
    };

    await Effect.runPromise(
      loadLogInfoIndexFromVRChatLog({ excludeOldLogLoad: true, progress: run }),
    );

    const photoIndexCalls = vi
      .mocked(run.stage)
      .mock.calls.filter(([stage]) => stage === 'photo_index')
      .map(([, progress, details]) => ({ progress, details }));
    // 探索 0→10、走査 10→30、登録 30→100。探索の最後（ディレクトリ完了）は割合が変わらないので送らない
    expect(photoIndexCalls).toEqual([
      { progress: 0, details: undefined },
      { progress: 0, details: undefined },
      { progress: 5, details: undefined },
      { progress: 10, details: undefined },
      { progress: 10, details: { current: 0, total: 2, unit: 'folders' } },
      { progress: 20, details: { current: 1, total: 2, unit: 'folders' } },
      { progress: 30, details: { current: 2, total: 2, unit: 'folders' } },
      { progress: 30, details: { current: 0, total: 4, unit: 'photos' } },
      {
        progress: 65,
        details: {
          current: 2,
          total: 4,
          unit: 'photos',
          currentItem: '2024-08',
        },
      },
      { progress: 100, details: { current: 4, total: 4, unit: 'photos' } },
      { progress: 100, details: undefined },
    ]);
    // 写真による月別グラフの更新は、登録の進捗のたびにだけ求める
    expect(
      vi
        .mocked(run.dbUpdated)
        .mock.calls.filter(([change]) => !change.logsChanged),
    ).toHaveLength(3);
  });

  it('探索と走査は送る割合が変わったときだけ送り、走査の最後のフォルダは必ず送る', async () => {
    const totalFolders = 1000;
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockImplementation(
      async (_isIncremental, onProgress) => {
        for (let listed = 0; listed <= 500; listed++) {
          onProgress?.({
            phase: 'list',
            dirsListed: 0,
            dirCount: 1,
            topLevelListed: listed,
            topLevelTotal: 500,
          });
        }
        for (let scanned = 0; scanned <= totalFolders; scanned++) {
          onProgress?.({
            phase: 'scan',
            foldersScanned: scanned,
            totalFolders,
          });
        }
        return { createdModels: [], worldJoinPhotoPaths: [] };
      },
    );
    const run: InitProgressRun = {
      runId: 1,
      kind: 'startup',
      stage: vi.fn(),
      setLaunch: vi.fn(),
      dbUpdated: vi.fn(),
      flushStats: vi.fn(() => Promise.resolve()),
      end: vi.fn(),
    };

    await Effect.runPromise(
      loadLogInfoIndexFromVRChatLog({ excludeOldLogLoad: true, progress: run }),
    );

    const calls = vi
      .mocked(run.stage)
      .mock.calls.filter(([stage]) => stage === 'photo_index');
    const listCalls = calls.filter(
      ([, progress, details]) => details === undefined && progress <= 10,
    );
    const scanCalls = calls.filter(
      ([, , details]) => details?.unit === 'folders',
    );
    // 探索は 0〜10%（とステージ開始の 0%）、走査は 10〜30% の整数値ごとに 1 回まで。
    // 走査の最後は割合が同じでも件数を「1,000 / 1,000」にするため 1 回多く送る
    expect(listCalls.length).toBeLessThanOrEqual(1 + 11);
    expect(scanCalls.length).toBeLessThanOrEqual(21 + 1);
    expect(scanCalls.at(-1)).toEqual([
      'photo_index',
      30,
      { current: totalFolders, total: totalFolders, unit: 'folders' },
    ]);
  });

  it('走査するフォルダが無ければ件数を付けずに走査分まで進める', async () => {
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockImplementation(
      async (_isIncremental, onProgress) => {
        onProgress?.({ phase: 'scan', foldersScanned: 0, totalFolders: 0 });
        return { createdModels: [], worldJoinPhotoPaths: [] };
      },
    );
    const run: InitProgressRun = {
      runId: 1,
      kind: 'startup',
      stage: vi.fn(),
      setLaunch: vi.fn(),
      dbUpdated: vi.fn(),
      flushStats: vi.fn(() => Promise.resolve()),
      end: vi.fn(),
    };

    await Effect.runPromise(
      loadLogInfoIndexFromVRChatLog({ excludeOldLogLoad: true, progress: run }),
    );

    expect(
      vi
        .mocked(run.stage)
        .mock.calls.filter(([stage]) => stage === 'photo_index'),
    ).toEqual([
      ['photo_index', 0],
      ['photo_index', 30, undefined],
      ['photo_index', 100],
    ]);
  });
});
