import { Effect } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createInitProgressRunStub } from '../initProgress/__tests__/initProgressRunStub';
import type { InitProgressRun } from '../initProgress/emitter';
import * as vrchatLogService from '../vrchatLog/service';
import type { VRChatPhotoPathModel } from '../vrchatPhoto/model/vrchatPhotoPath.model';
import * as vrchatPhotoService from '../vrchatPhoto/vrchatPhoto.service';
import { MetadataDbError } from '../vrchatPhotoMetadata/errors';
import * as metadataService from '../vrchatPhotoMetadata/service';
import { withLogSyncLock } from './lock';
import { LOG_SYNC_MODE, type LogSyncMode } from './mode';
import { registerPhotos } from './registerPhotos';

vi.mock('../vrchatLog/service', () => ({
  registerWorldJoinsFromPhotoPaths: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../vrchatPhoto/vrchatPhoto.service', () => ({
  createVRChatPhotoPathIndex: vi.fn(),
}));

vi.mock('../vrchatPhotoMetadata/service', () => ({
  extractAndSaveMetadataBatch: vi.fn().mockReturnValue(Effect.succeed(0)),
}));

const register = (mode: LogSyncMode, progress: InitProgressRun) =>
  withLogSyncLock((lock) => registerPhotos(lock, mode, progress));

describe('registerPhotos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockResolvedValue({
      createdModels: [],
      worldJoinPhotoPaths: [],
    });
  });

  it('差分の同期では変わったフォルダだけ、全件の同期ではすべてのフォルダを調べる', async () => {
    const scan = vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex);

    await Effect.runPromise(
      register(LOG_SYNC_MODE.INCREMENTAL, createInitProgressRunStub()),
    );
    await Effect.runPromise(
      register(LOG_SYNC_MODE.FULL, createInitProgressRunStub()),
    );

    expect(scan.mock.calls.map(([isIncremental]) => isIncremental)).toEqual([
      true,
      false,
    ]);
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
      register(LOG_SYNC_MODE.INCREMENTAL, createInitProgressRunStub()),
    );

    expect(
      vrchatLogService.registerWorldJoinsFromPhotoPaths,
    ).toHaveBeenCalledWith({
      photoPaths: worldJoinPhotoPaths,
    });
    // 写真インデックス作成の後に取り込む
    const indexOrder = vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex)
      .mock.invocationCallOrder[0];
    const importOrder = vi.mocked(
      vrchatLogService.registerWorldJoinsFromPhotoPaths,
    ).mock.invocationCallOrder[0];
    expect(indexOrder).toBeLessThan(importOrder);
  });

  it('新しい写真の埋め込み情報を登録する。失敗しても、続きの取り込みまで進む', async () => {
    const photo = { photoPath: '/mock/photos/new.png' } as VRChatPhotoPathModel;
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockResolvedValue({
      createdModels: [photo],
      worldJoinPhotoPaths: [],
    });
    vi.mocked(metadataService.extractAndSaveMetadataBatch).mockReturnValueOnce(
      Effect.fail(new MetadataDbError({ message: 'disk full' })),
    );

    const created = await Effect.runPromise(
      register(LOG_SYNC_MODE.INCREMENTAL, createInitProgressRunStub()),
    );

    expect(metadataService.extractAndSaveMetadataBatch).toHaveBeenCalledWith(
      [photo.photoPath],
      expect.anything(),
    );
    expect(
      vrchatLogService.registerWorldJoinsFromPhotoPaths,
    ).toHaveBeenCalledTimes(1);
    expect(created).toEqual([photo]);
  });

  it('写真インデックス作成が失敗したら写真ファイル名からのログ取り込みは行わない', async () => {
    vi.mocked(vrchatPhotoService.createVRChatPhotoPathIndex).mockRejectedValue(
      new Error('unexpected'),
    );

    await expect(
      Effect.runPromise(
        register(LOG_SYNC_MODE.INCREMENTAL, createInitProgressRunStub()),
      ),
    ).rejects.toThrow('unexpected');
    expect(
      vrchatLogService.registerWorldJoinsFromPhotoPaths,
    ).not.toHaveBeenCalled();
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
    const run = createInitProgressRunStub('startup');

    await Effect.runPromise(register(LOG_SYNC_MODE.INCREMENTAL, run));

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
    const run = createInitProgressRunStub('startup');

    await Effect.runPromise(register(LOG_SYNC_MODE.INCREMENTAL, run));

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
    const run = createInitProgressRunStub('startup');

    await Effect.runPromise(register(LOG_SYNC_MODE.INCREMENTAL, run));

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
