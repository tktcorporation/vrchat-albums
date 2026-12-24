import * as nodeFs from 'node:fs';
import * as path from 'node:path';

import { Effect } from 'effect';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { getDB } from '../../lib/db/client';
import {
  vrchatPlayerJoinLogs,
  vrchatPlayerLeaveLogs,
  vrchatWorldJoinLogs,
} from '../../lib/db/schema';
import { eventEmitter } from '../../trpc';
import {
  createLogSyncTestEnv,
  logLine,
} from '../logSync/__tests__/logSyncTestEnv';
import { LOG_SYNC_MODE, syncLogs } from '../logSync/service';
import { insertVRChatPlayerJoinLogs } from '../VRChatPlayerJoinLogModel/playerJoinInfoLog.model';
import { VRChatPlayerNameSchema } from './model';
import { vrchatLogRouter } from './vrchatLogController';

const APP_QUIT =
  '2025.05.02 12:00:00 Log        -  VRCApplication: HandleApplicationQuit';

/** 取り込む前からある記録 */
const CURRENT_LINES = [
  ...logLine.worldJoin('2025.05.02 10:00:00', 1),
  logLine.playerJoin('2025.05.02 10:00:05', 1),
  logLine.playerLeave('2025.05.02 11:00:00', 1),
  APP_QUIT,
];
/** 別の PC から取り込む、今より古い 2 か月分の記録 */
const OLD_MONTHS = {
  '2019-05': [
    ...logLine.worldJoin('2019.05.01 20:00:00', 50),
    logLine.playerJoin('2019.05.01 20:00:01', 51),
  ],
  '2019-06': [
    ...logLine.worldJoin('2019.06.01 20:00:00', 60),
    logLine.playerLeave('2019.06.01 21:00:00', 61),
  ],
};
const OLD_LINES = Object.values(OLD_MONTHS).flat();

describe('ログの取り込みと、元に戻す処理', () => {
  let env: Awaited<ReturnType<typeof createLogSyncTestEnv>>;
  const caller = vrchatLogRouter().createCaller({ eventEmitter });

  beforeAll(async () => {
    env = await createLogSyncTestEnv();
  });
  beforeEach(async () => {
    env.reset();
    env.writeRawLog(CURRENT_LINES);
    await sync();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(() => {
    env.dispose();
  });

  const sync = () =>
    Effect.runPromise(syncLogs(LOG_SYNC_MODE.INCREMENTAL)).then(() => {});

  /** `baseDir` の下に、月ごとのファイルを置く */
  const writeMonths = (
    baseDir: string,
    months: Record<string, readonly string[]>,
  ) => {
    for (const [yearMonth, lines] of Object.entries(months)) {
      const dir = path.join(baseDir, yearMonth);
      nodeFs.mkdirSync(dir, { recursive: true });
      nodeFs.writeFileSync(
        path.join(dir, `logStore-${yearMonth}.txt`),
        lines.join('\n'),
      );
    }
    return baseDir;
  };
  const importMonths = (months: Record<string, readonly string[]>) =>
    caller.importLogStoreFiles({
      filePaths: [writeMonths(path.join(env.dirs.downloads, 'old'), months)],
    });
  const rollbackLatest = async () => {
    const [latest] = await caller.getImportBackupHistory();
    await caller.rollbackToBackup({ backupId: latest.id });
  };

  /** 記録に出る出来事 */
  const recordedNames = () => ({
    worlds: getDB()
      .select()
      .from(vrchatWorldJoinLogs)
      .all()
      .map((row) => row.worldName)
      .toSorted(),
    joined: getDB()
      .select()
      .from(vrchatPlayerJoinLogs)
      .all()
      .map((row) => row.playerName)
      .toSorted(),
    left: getDB()
      .select()
      .from(vrchatPlayerLeaveLogs)
      .all()
      .map((row) => row.playerName)
      .toSorted(),
  });
  const CURRENT_RECORDS = {
    worlds: ['World 1'],
    joined: ['Player1'],
    left: ['Player1'],
  };

  it('今より古い記録も、logStore と DB の両方に入る', async () => {
    const result = await importMonths(OLD_MONTHS);

    expect(result.importedData.totalLines).toBe(OLD_LINES.length);
    expect(env.readLogStoreLines()).toEqual([...OLD_LINES, ...CURRENT_LINES]);
    expect(recordedNames()).toEqual({
      worlds: ['World 1', 'World 50', 'World 60'],
      joined: ['Player1', 'Player51'],
      left: ['Player1', 'Player61'],
    });
  });

  it('元に戻すと、取り込みで増えた分だけが消える', async () => {
    await importMonths({ ...OLD_MONTHS, '2025-05': CURRENT_LINES });
    const laterLines = [
      ...logLine.worldJoin('2025.05.03 10:00:00', 2),
      logLine.playerJoin('2025.05.03 10:00:05', 2),
    ];
    env.writeRawLog([...CURRENT_LINES, ...laterLines]);
    await sync();

    await rollbackLatest();

    expect(env.readLogStoreLines()).toEqual([...CURRENT_LINES, ...laterLines]);
    expect(recordedNames()).toEqual({
      worlds: ['World 1', 'World 2'],
      joined: ['Player1', 'Player2'],
      left: ['Player1'],
    });
    expect(await caller.getImportBackupHistory()).toMatchObject([
      { status: 'rolled_back', totalLogLines: OLD_LINES.length },
    ]);
  });

  it('取り込む前から DB にあった記録は、元に戻しても残る', async () => {
    // logStore の行を失い、DB にだけ残っている記録
    insertVRChatPlayerJoinLogs(getDB(), [
      {
        logType: 'playerJoin',
        playerName: VRChatPlayerNameSchema.parse('Player51'),
        playerId: null,
        joinDate: new Date(2019, 4, 1, 20, 0, 1),
      },
    ]);
    await importMonths(OLD_MONTHS);

    await rollbackLatest();

    expect(recordedNames()).toEqual({
      ...CURRENT_RECORDS,
      joined: ['Player1', 'Player51'],
    });
  });

  it('元に戻す途中で失敗しても残す行を失わず、もう一度押すと続きから戻る', async () => {
    const mixedMonth = [
      logLine.playerJoin('2025.05.01 09:00:00', 70),
      ...OLD_MONTHS['2019-05'],
    ];
    await importMonths({ '2019-05': mixedMonth });
    const failure = Object.assign(new Error('disk'), { code: 'EIO' });
    const rename = nodeFs.promises.rename;
    let logStoreRenames = 0;
    vi.spyOn(nodeFs.promises, 'rename').mockImplementation(async (from, to) => {
      if (String(to).startsWith(env.logStoreDir) && ++logStoreRenames === 2) {
        throw failure;
      }
      await rename(from, to);
    });

    await expect(rollbackLatest()).rejects.toThrow('ログの書き換えに失敗');
    expect(env.readLogStoreLines()).toEqual(
      expect.arrayContaining(CURRENT_LINES),
    );
    expect(await caller.getImportBackupHistory()).toMatchObject([
      { status: 'completed' },
    ]);

    await rollbackLatest();
    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  it('取り込みの途中で失敗しても、足した分だけを元に戻せる', async () => {
    const blocker = path.join(env.logStoreDir, '2019-06');
    nodeFs.writeFileSync(blocker, '');
    await expect(importMonths(OLD_MONTHS)).rejects.toThrow();
    nodeFs.rmSync(blocker);
    expect(env.readLogStoreLines()).toEqual([
      ...OLD_MONTHS['2019-05'],
      ...CURRENT_LINES,
    ]);

    await rollbackLatest();

    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  it('増えたものの一覧が壊れていれば、何も変えずに失敗する', async () => {
    const { backup } = await importMonths(OLD_MONTHS);
    nodeFs.writeFileSync(
      path.join(
        env.dirs.userData,
        'backups',
        backup.exportFolderPath,
        'import-journal.json',
      ),
      '{"version":1,"addedLines":',
    );
    const before = env.readLogStoreLines();

    await expect(rollbackLatest()).rejects.toThrow(
      'バックアップを読み込めませんでした',
    );

    expect(env.readLogStoreLines()).toEqual(before);
  });

  it('まだ読んでいない VRChat のログより新しい記録を取り込んでも、VRChat のログを読み飛ばさない', async () => {
    const unread = logLine.worldJoin('2025.05.03 10:00:00', 2);
    env.writeRawLog([...CURRENT_LINES, ...unread]);

    await importMonths({
      '2025-06': logLine.worldJoin('2025.06.01 10:00:00', 3),
    });
    await sync();

    expect(recordedNames().worlds).toEqual(['World 1', 'World 2', 'World 3']);
  });

  it('VRChat のログのフォルダが無い PC でも取り込める', async () => {
    nodeFs.rmSync(env.dirs.rawLogs, { recursive: true });

    await importMonths(OLD_MONTHS);

    expect(recordedNames().worlds).toContain('World 50');
  });

  it('取り込みと裏の同期が重なっても、行も記録も壊れない', async () => {
    const newLines = Array.from({ length: 3000 }, (_, i) =>
      logLine.playerJoin(
        `2025.05.03 ${String(10 + Math.floor(i / 3600)).padStart(2, '0')}:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`,
        i,
      ),
    );
    env.writeRawLog([...CURRENT_LINES, ...newLines]);
    const imported = newLines.map((line) => line.replace(' Player', ' Friend'));

    await Promise.all([sync(), importMonths({ '2025-05': imported }), sync()]);

    expect(env.readLogStoreLines().toSorted()).toEqual(
      [...CURRENT_LINES, ...newLines, ...imported].toSorted(),
    );
    expect(recordedNames().joined).toHaveLength(1 + 2 * newLines.length);
  });

  it('logStore のファイルだけを、下の階層まで探して取り込む', async () => {
    const dir = path.join(env.dirs.downloads, 'nested');
    writeMonths(path.join(dir, 'a', 'b'), {
      '2019-05': OLD_MONTHS['2019-05'],
    });
    nodeFs.writeFileSync(path.join(dir, 'memo.txt'), 'メモ');

    const result = await caller.importLogStoreFiles({ filePaths: [dir] });

    expect(result.importedData.processedFiles).toHaveLength(1);
    expect(env.readLogStoreLines()).toEqual([
      ...OLD_MONTHS['2019-05'],
      ...CURRENT_LINES,
    ]);
  });

  describe('取り込み前の写しを持つバックアップ（v0.34.0 以前の版が作ったもの）', () => {
    const FOLDER = 'vrchat-albums-export_2025-05-02_13-00-00';
    const writeFullCopy = (months: Record<string, readonly string[]>) => {
      const dir = path.join(env.dirs.userData, 'backups', FOLDER);
      writeMonths(dir, months);
      nodeFs.mkdirSync(dir, { recursive: true });
      nodeFs.writeFileSync(
        path.join(dir, 'backup-metadata.json'),
        JSON.stringify({
          id: 'backup_20250502_130000',
          backupTimestamp: new Date(2025, 4, 2, 13),
          exportFolderPath: FOLDER,
          sourceFiles: ['/old'],
          status: 'completed',
          importTimestamp: new Date(2025, 4, 2, 13),
          totalLogLines: 4,
          exportedFiles: [],
        }),
      );
      return dir;
    };

    it('取り込みで増えた分だけを取り除き、写しに無いだけの行は残す', async () => {
      // 写しは DB から作られるので、アプリの終了の行と、DB に入り損ねた同じ秒の行が無い
      const unregistered = logLine.playerJoin('2025.05.02 10:00:05', 9);
      const instanceless =
        '2025.05.02 10:30:00 Log        -  [Behaviour] Joining wrld_00000009-0000-4000-8000-000000000000';
      const laterLines = logLine.worldJoin('2025.05.03 10:00:00', 2);
      const kept = [
        ...CURRENT_LINES,
        unregistered,
        instanceless,
        ...laterLines,
      ];
      const dir = writeFullCopy({
        '2025-05': CURRENT_LINES.filter((line) => line !== APP_QUIT),
      });
      writeMonths(env.logStoreDir, { ...OLD_MONTHS, '2025-05': kept });
      await Effect.runPromise(syncLogs(LOG_SYNC_MODE.FULL));

      await rollbackLatest();

      expect(env.readLogStoreLines()).toEqual(kept);
      expect(recordedNames()).toEqual({
        worlds: ['World 1', 'World 2'],
        joined: ['Player1', 'Player9'],
        left: ['Player1'],
      });
      // 取り除いた行は、バックアップのフォルダに残る
      const journal = nodeFs.readFileSync(
        path.join(dir, 'import-journal.json'),
        'utf8',
      );
      expect(OLD_LINES.filter((line) => !journal.includes(line))).toEqual([]);
    });

    it('写しが無ければ、今の記録を変えずに失敗する', async () => {
      writeFullCopy({});

      await expect(rollbackLatest()).rejects.toThrow(
        '取り込み前に戻すためのデータがありません',
      );

      expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
      expect(recordedNames()).toEqual(CURRENT_RECORDS);
    });
  });
});
