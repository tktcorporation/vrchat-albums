import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import * as datefns from 'date-fns';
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
import type { LogSyncLock } from '../logSync/lock';
import { LOG_SYNC_MODE } from '../logSync/mode';
import { syncLogs } from '../logSync/service';
import { insertVRChatPlayerJoinLogs } from '../VRChatPlayerJoinLogModel/playerJoinInfoLog.model';
import { VRChatPlayerNameSchema } from './model';
import { vrchatLogRouter } from './vrchatLogController';

/** テストは 1 件ずつ順に動き、書き込みが重ならないので、排他を取らずに代わりの値を渡す */
const lockStub = {} as LogSyncLock;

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

/** 履歴のファイルの一部を書き換える。undefined を渡した項目は消える */
const editMetadata = (file: string, changes: Record<string, unknown>) =>
  nodeFs.writeFileSync(
    file,
    JSON.stringify({
      ...(JSON.parse(nodeFs.readFileSync(file, 'utf8')) as object),
      ...changes,
    }),
  );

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
    vi.useRealTimers();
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
  const historyFolder = (name: string) =>
    path.join(env.dirs.userData, 'backups', name);
  const undoLatest = async () => {
    const [latest] = (await caller.getImportHistory()).filter(
      ({ status }) => status === 'completed',
    );
    await caller.undoImport({ importId: latest.id });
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

    await undoLatest();

    expect(env.readLogStoreLines()).toEqual([...CURRENT_LINES, ...laterLines]);
    expect(recordedNames()).toEqual({
      worlds: ['World 1', 'World 2'],
      joined: ['Player1', 'Player2'],
      left: ['Player1'],
    });
    expect(await caller.getImportHistory()).toMatchObject([
      { status: 'rolled_back', totalLogLines: OLD_LINES.length },
    ]);
  });

  it('取り込む前から DB にあった記録は、元に戻しても残る', async () => {
    // logStore の行を失い、DB にだけ残っている記録
    insertVRChatPlayerJoinLogs(lockStub, getDB(), [
      {
        logType: 'playerJoin',
        playerName: VRChatPlayerNameSchema.parse('Player51'),
        playerId: null,
        joinDate: new Date(2019, 4, 1, 20, 0, 1),
      },
    ]);
    await importMonths(OLD_MONTHS);

    await undoLatest();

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

    await expect(undoLatest()).rejects.toThrow(
      'ログを書き換えられませんでした',
    );
    expect(env.readLogStoreLines()).toEqual(
      expect.arrayContaining(CURRENT_LINES),
    );
    expect(await caller.getImportHistory()).toMatchObject([
      { status: 'completed' },
    ]);

    await undoLatest();
    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  it('取り込みの途中で失敗しても、もう一度取り込むことも、足した分だけを元に戻すこともできる', async () => {
    const open = nodeFs.promises.open;
    vi.spyOn(nodeFs.promises, 'open').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('logStore-2019-06.txt')) {
        throw new Error('ENOSPC');
      }
      return open(...args);
    });
    await expect(importMonths(OLD_MONTHS)).rejects.toThrow(
      '途中で止まりました',
    );
    vi.restoreAllMocks();
    expect(env.readLogStoreLines()).toEqual([
      ...OLD_MONTHS['2019-05'],
      ...CURRENT_LINES,
    ]);

    await importMonths(OLD_MONTHS);
    expect(env.readLogStoreLines()).toEqual([...OLD_LINES, ...CURRENT_LINES]);

    await undoLatest();
    await undoLatest();
    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  it('増えたものの一覧が壊れていれば、何も変えずに失敗する', async () => {
    const { metadata } = await importMonths(OLD_MONTHS);
    nodeFs.writeFileSync(
      path.join(
        env.dirs.userData,
        'backups',
        metadata.exportFolderPath,
        'import-journal.json',
      ),
      '{"version":1,"addedLines":',
    );
    const before = env.readLogStoreLines();

    await expect(undoLatest()).rejects.toThrow('中身が壊れています');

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

  it('VRChat のログを読めなければ、取り込まない', async () => {
    env.writeRawLog([
      ...CURRENT_LINES,
      ...logLine.worldJoin('2025.05.03 10:00:00', 2),
    ]);
    // ファイルとして開けないログ
    const unreadableLog = path.join(
      env.dirs.rawLogs,
      'output_log_2025-05-04_00-00-00.txt',
    );
    nodeFs.mkdirSync(unreadableLog);

    await expect(
      importMonths({ '2025-06': logLine.worldJoin('2025.06.01 10:00:00', 3) }),
    ).rejects.toThrow();

    nodeFs.rmdirSync(unreadableLog);
    expect(await caller.getImportHistory()).toEqual([]);
    await sync();
    expect(recordedNames().worlds).toEqual(['World 1', 'World 2']);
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

  it('続けて取り込んだときは、新しい方から順に元に戻せる', async () => {
    const first = await importMonths({ '2019-05': OLD_MONTHS['2019-05'] });
    await importMonths(OLD_MONTHS);
    expect(await caller.getImportHistory()).toMatchObject([
      { undoable: true, totalLogLines: OLD_MONTHS['2019-06'].length },
      { undoable: false, totalLogLines: OLD_MONTHS['2019-05'].length },
    ]);

    // 古い方の行は新しい取り込みにも入っているので、先には戻せない
    await expect(
      caller.undoImport({ importId: first.metadata.id }),
    ).rejects.toThrow('この取り込みは元に戻せません');
    expect(env.readLogStoreLines()).toEqual([...OLD_LINES, ...CURRENT_LINES]);

    await undoLatest();
    expect(env.readLogStoreLines()).toEqual([
      ...OLD_MONTHS['2019-05'],
      ...CURRENT_LINES,
    ]);
    await caller.undoImport({ importId: first.metadata.id });
    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
    expect(recordedNames()).toEqual(CURRENT_RECORDS);

    // 戻し終えた取り込みを、もう一度戻すことはできない
    await importMonths(OLD_MONTHS);
    await expect(
      caller.undoImport({ importId: first.metadata.id }),
    ).rejects.toThrow('この取り込みは元に戻せません');
    expect(env.readLogStoreLines()).toEqual([...OLD_LINES, ...CURRENT_LINES]);
  });

  it('時計が戻った後の取り込みも、いちばん新しい取り込みとして扱う', async () => {
    await importMonths({ '2019-05': OLD_MONTHS['2019-05'] });
    vi.setSystemTime(Date.now() - 24 * 60 * 60 * 1000);
    await importMonths(OLD_MONTHS);

    expect(await caller.getImportHistory()).toMatchObject([
      { undoable: true, totalLogLines: OLD_MONTHS['2019-06'].length },
      { undoable: false, totalLogLines: OLD_MONTHS['2019-05'].length },
    ]);
  });

  it.each([
    ['壊れている', (file: string) => nodeFs.writeFileSync(file, '{"id":')],
    [
      '読めない',
      (file: string) => {
        nodeFs.rmSync(file);
        nodeFs.mkdirSync(file);
      },
    ],
    [
      '日時を失っている',
      (file: string) => editMetadata(file, { backupTimestamp: undefined }),
    ],
    [
      '日時として読めない値になっている',
      (file: string) => editMetadata(file, { importTimestamp: '不明' }),
    ],
    [
      '取り込み元を失っている',
      (file: string) => editMetadata(file, { sourceFiles: undefined }),
    ],
  ])(
    'いちばん新しい取り込みの履歴が%sなら、古い取り込みも元に戻せないが、新しく取り込める',
    async (_, breakFile) => {
      await importMonths({ '2019-05': OLD_MONTHS['2019-05'] });
      const { metadata } = await importMonths(OLD_MONTHS);
      breakFile(
        path.join(
          env.dirs.userData,
          'backups',
          metadata.exportFolderPath,
          'backup-metadata.json',
        ),
      );

      expect(await caller.getImportHistory()).toMatchObject([
        { undoable: false },
      ]);
      await importMonths({
        '2025-06': logLine.worldJoin('2025.06.01 10:00:00', 3),
      });
      expect(recordedNames().worlds).toContain('World 3');
    },
  );

  it.each([
    ['最初の部分を残して変えた', (name: string) => `${name}-old`],
    ['まったく別の名前にした', () => '去年の取り込み'],
  ])(
    '履歴のフォルダの名前を、%s取り込みがあれば、それより古い取り込みを先に戻さない',
    async (_, rename) => {
      await importMonths({ '2019-05': OLD_MONTHS['2019-05'] });
      const { metadata } = await importMonths(OLD_MONTHS);
      const folder = historyFolder(metadata.exportFolderPath);
      const renamed = historyFolder(rename(metadata.exportFolderPath));
      nodeFs.renameSync(folder, renamed);

      expect(await caller.getImportHistory()).toMatchObject([
        { id: metadata.id, undoable: false },
        { undoable: false },
      ]);

      nodeFs.renameSync(renamed, folder);
      await undoLatest();
      await undoLatest();
      expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
      expect(recordedNames()).toEqual(CURRENT_RECORDS);
    },
  );

  it.each([
    [
      '名前を変えて',
      (folder: string) => nodeFs.renameSync(folder, `${folder}-old`),
    ],
    ['消して', (folder: string) => nodeFs.rmSync(folder, { recursive: true })],
  ])(
    '戻し終えた取り込みの履歴のフォルダを%s、複製だけが残っても、もう一度戻せるようにはしない',
    async (_, removeOriginal) => {
      const { metadata } = await importMonths(OLD_MONTHS);
      const folder = historyFolder(metadata.exportFolderPath);
      nodeFs.cpSync(folder, `${folder} - コピー`, { recursive: true });
      nodeFs.cpSync(folder, `${folder} - コピー (2)`, { recursive: true });
      await undoLatest();

      removeOriginal(folder);

      expect(await caller.getImportHistory()).toMatchObject([
        { id: metadata.id, undoable: false },
      ]);
    },
  );

  it('履歴のフォルダの名前が入れ替わっていても、どれも戻せるようにはしない', async () => {
    await importMonths({ '2019-05': OLD_MONTHS['2019-05'] });
    const second = await importMonths(OLD_MONTHS);
    const third = await importMonths({
      '2025-06': logLine.worldJoin('2025.06.01 10:00:00', 3),
    });
    const secondFolder = historyFolder(second.metadata.exportFolderPath);
    nodeFs.renameSync(secondFolder, historyFolder('去年の取り込み'));
    nodeFs.renameSync(
      historyFolder(third.metadata.exportFolderPath),
      secondFolder,
    );

    expect(await caller.getImportHistory()).toMatchObject([
      { undoable: false },
      { undoable: false },
      { undoable: false },
    ]);
  });

  it('PC の時計が戻っていても、壊れた履歴のフォルダを上書きしない', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 5, 2) });
    await importMonths({ '2019-05': OLD_MONTHS['2019-05'] });
    vi.setSystemTime(new Date(2025, 5, 1));
    const { metadata } = await importMonths(OLD_MONTHS);
    const folder = historyFolder(metadata.exportFolderPath);
    nodeFs.writeFileSync(path.join(folder, 'backup-metadata.json'), '');
    const journalPath = path.join(folder, 'import-journal.json');
    const journal = nodeFs.readFileSync(journalPath, 'utf8');

    await importMonths({
      '2025-06': logLine.worldJoin('2025.06.01 10:00:00', 3),
    });

    expect(recordedNames().worlds).toContain('World 3');
    expect(nodeFs.readFileSync(journalPath, 'utf8')).toBe(journal);
    expect(await caller.getImportHistory()).toMatchObject([
      { undoable: false },
      { undoable: false },
    ]);
  });

  it('権限が無くて中を見られない履歴があっても、新しく取り込めて、順番も入れ替わらない', async () => {
    const { metadata } = await importMonths(OLD_MONTHS);
    const denied = historyFolder(metadata.exportFolderPath);
    const deny =
      <Args extends unknown[], Result>(
        original: (...args: Args) => Promise<Result>,
      ) =>
      (...args: Args) =>
        String(args[0]).startsWith(denied)
          ? Promise.reject(
              Object.assign(new Error('EACCES'), { code: 'EACCES' }),
            )
          : original(...args);
    const { readFile, access } = nodeFs.promises;
    vi.useFakeTimers({
      toFake: ['Date'],
      now: datefns.subDays(metadata.backupTimestamp, 1),
    });
    vi.spyOn(nodeFs.promises, 'readFile').mockImplementation(
      deny(readFile) as typeof readFile,
    );
    vi.spyOn(nodeFs.promises, 'access').mockImplementation(deny(access));

    await importMonths({
      '2025-06': logLine.worldJoin('2025.06.01 10:00:00', 3),
    });

    expect(recordedNames().worlds).toContain('World 3');
    expect(await caller.getImportHistory()).toMatchObject([
      { undoable: false },
    ]);

    // 時計が戻っていても、中を見られるようになった古い取り込みを、先には戻さない
    vi.restoreAllMocks();
    expect(await caller.getImportHistory()).toMatchObject([
      { undoable: true },
      { id: metadata.id, undoable: false },
    ]);
  });

  it('DB の記録を取り除けなければ、やり直し方を伝え、もう一度押すと続きから戻る', async () => {
    await importMonths(OLD_MONTHS);
    vi.spyOn(getDB(), 'transaction').mockImplementationOnce(() => {
      throw new Error('database is locked');
    });

    await expect(undoLatest()).rejects.toThrow(
      'もう一度「元に戻す」を押すと続きから戻します: ',
    );

    await undoLatest();
    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  it('履歴のフォルダが複製されていても、取り込みは 1 件として扱う', async () => {
    const { metadata } = await importMonths(OLD_MONTHS);
    const folder = path.join(
      env.dirs.userData,
      'backups',
      metadata.exportFolderPath,
    );
    nodeFs.cpSync(folder, `${folder} - コピー`, { recursive: true });

    await undoLatest();

    expect(await caller.getImportHistory()).toMatchObject([
      { status: 'rolled_back', undoable: false },
    ]);
  });

  it('VRChat のログにもある行は、元に戻しても残る', async () => {
    const rawLines = logLine.worldJoin('2025.05.03 10:00:00', 2);
    nodeFs.rmSync(env.dirs.rawLogs, { recursive: true });
    await importMonths({ ...OLD_MONTHS, '2025-05': rawLines });
    nodeFs.mkdirSync(env.dirs.rawLogs);
    const laterLines = logLine.worldJoin('2025.05.04 10:00:00', 3);
    env.writeRawLog([...rawLines, ...laterLines]);
    await sync();

    await undoLatest();

    expect(env.readLogStoreLines().toSorted()).toEqual(
      [...CURRENT_LINES, ...rawLines, ...laterLines].toSorted(),
    );
    expect(recordedNames().worlds).toEqual(['World 1', 'World 2', 'World 3']);
  });

  it('先の取り込みより古い日時のために同期が読まなかった VRChat のログの行は、VRChat がログを消した後に元に戻しても残る', async () => {
    await importMonths({
      '2025-05': logLine.worldJoin('2025.05.10 10:00:00', 9),
    });
    const rawLines = logLine.worldJoin('2025.05.03 10:00:00', 2);
    env.writeRawLog(rawLines);
    await importMonths({ ...OLD_MONTHS, '2025-05': rawLines });
    nodeFs.rmSync(env.dirs.rawLogs, { recursive: true });

    await undoLatest();
    nodeFs.mkdirSync(env.dirs.rawLogs);

    expect(env.readLogStoreLines()).toEqual(expect.arrayContaining(rawLines));
    expect(recordedNames().worlds).toEqual(['World 1', 'World 2', 'World 9']);
  });

  it('同じ出来事の行が違う形でも保存されていれば、元に戻しても DB に残る', async () => {
    const importedLines = [
      ...logLine.worldJoin('2025.05.03 10:00:00', 2),
      logLine.playerJoin('2025.05.03 10:00:05', 3),
    ];
    // VRChat が書く行は `Debug`、v0.34.0 以前の版が DB から書き出した行は `Log`
    const rawLines = importedLines.map((line) =>
      line
        .replace('Log        -', 'Debug      -')
        .replace('World 2', 'World 2 (raw)'),
    );
    await importMonths({ ...OLD_MONTHS, '2025-05': importedLines });
    env.writeRawLog(rawLines);
    await sync();
    nodeFs.rmSync(env.dirs.rawLogs, { recursive: true });

    await undoLatest();
    nodeFs.mkdirSync(env.dirs.rawLogs);

    expect(env.readLogStoreLines()).toEqual([...CURRENT_LINES, ...rawLines]);
    expect(recordedNames()).toEqual({
      worlds: ['World 1', 'World 2 (raw)'],
      joined: ['Player1', 'Player3'],
      left: ['Player1'],
    });
  });

  it('ワールドの名前の行が次の月に入っていても、保存済みの参加は DB に残る', async () => {
    const [idLine, nameLine] = logLine.worldJoin('2019.05.31 23:59:59', 52);
    const splitJoin = {
      '2019-05': [idLine],
      '2019-06': [
        nameLine.replace('2019.05.31 23:59:59', '2019.06.01 00:00:00'),
      ],
    };
    writeMonths(env.logStoreDir, splitJoin);
    await importMonths({
      '2019-05': [...OLD_MONTHS['2019-05'], ...splitJoin['2019-05']],
      '2019-06': splitJoin['2019-06'],
    });

    await undoLatest();

    expect(recordedNames().worlds).toEqual(['World 1', 'World 52']);
  });

  it('取り込みと関係の無い月のファイルが読めなくても、元に戻せる', async () => {
    await importMonths(OLD_MONTHS);
    const brokenMonth = path.join(env.logStoreDir, '2018-01');
    nodeFs.mkdirSync(path.join(brokenMonth, 'logStore-2018-01.txt'), {
      recursive: true,
    });

    await undoLatest();
    nodeFs.rmSync(brokenMonth, { recursive: true });

    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  it('前からあった、改行だけが違う行は、元に戻しても残る', async () => {
    const [stored] = OLD_MONTHS['2019-05'];
    await importMonths({ '2019-05': [stored] });
    // 改行の違いで別の行とみなす版で取り込むと、前からあった行の隣に、同じ行が足される
    nodeFs.writeFileSync(env.monthFile('2019-05'), `${stored}\r\n${stored}\n`);

    await undoLatest();

    expect(nodeFs.readFileSync(env.monthFile('2019-05'), 'utf8')).toBe(
      `${stored}\r\n`,
    );
  });

  it('改行の変換が重なったファイルを取り込んでも、保存済みの行を増やさず、元に戻しても失わない', async () => {
    const lines = OLD_MONTHS['2019-05'];
    env.writeMonth(
      '2019-05',
      lines.map((line) => `${line}\r`),
    );

    await importMonths({ '2019-05': lines.map((line) => `${line}\r\r`) });
    await undoLatest();

    expect(env.readLogStoreLines()).toEqual([...lines, ...CURRENT_LINES]);
  });

  // 読めないファイルに同じ出来事の行があるかもしれないので、欠けたまま DB から消さない
  it.each([
    ['月に分ける前のファイル', 'logStore.txt'],
    ['取り込んだ月', '2019-05/logStore-2019-05-20190501000000.txt'],
    ['次の月', '2019-07/logStore-2019-07.txt'],
  ])(
    '%sが読めなければ、何も変えずに失敗し、読めるようになれば元に戻せる',
    async (_, unreadableFile) => {
      await importMonths(OLD_MONTHS);
      const recordsBefore = recordedNames();
      const unreadablePath = path.join(env.logStoreDir, unreadableFile);
      nodeFs.mkdirSync(unreadablePath, { recursive: true });

      await expect(undoLatest()).rejects.toThrow(
        'ログを書き換えられませんでした',
      );
      nodeFs.rmdirSync(unreadablePath);

      expect(env.readLogStoreLines()).toEqual([...OLD_LINES, ...CURRENT_LINES]);
      expect(recordedNames()).toEqual(recordsBefore);
      await undoLatest();
      expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
      expect(recordedNames()).toEqual(CURRENT_RECORDS);
    },
  );

  it('VRChat のログを読み直せなければ失敗を伝え、もう一度押すと戻し終える', async () => {
    await importMonths(OLD_MONTHS);
    // ファイルとして読めないものを、VRChat のログの名前で置く
    const unreadableLog = path.join(
      env.dirs.rawLogs,
      'output_log_2025-05-05_00-00-00.txt',
    );
    nodeFs.mkdirSync(unreadableLog);
    await expect(undoLatest()).rejects.toThrow(
      'VRChatのログを読み直せませんでした',
    );
    nodeFs.rmdirSync(unreadableLog);

    await undoLatest();

    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  it('保存済みで DB に無かった記録は、取り込みで登録され、元に戻しても残る', async () => {
    writeMonths(env.logStoreDir, { '2019-05': OLD_MONTHS['2019-05'] });
    await importMonths(OLD_MONTHS);

    await undoLatest();

    expect(recordedNames()).toEqual({
      worlds: ['World 1', 'World 50'],
      joined: ['Player1', 'Player51'],
      left: ['Player1'],
    });
  });

  it('10MB を超えた月を分けて書いた古いファイルからも、増えた行だけを取り除く', async () => {
    const splitFile = path.join(
      env.logStoreDir,
      '2025-05',
      'logStore-2025-05-20250510000000.txt',
    );
    const splitContent = `${logLine.playerJoin('2025.05.09 10:00:00', 8)}\r\n\n途中で切れた`;
    nodeFs.writeFileSync(splitFile, splitContent);
    await importMonths({
      '2025-05': [
        ...CURRENT_LINES,
        logLine.playerJoin('2025.05.01 10:00:00', 7),
      ],
    });

    await undoLatest();

    expect(nodeFs.readFileSync(splitFile, 'utf8')).toBe(splitContent);
    expect(env.readLogStoreLines()).toEqual(
      expect.arrayContaining(CURRENT_LINES),
    );
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  describe('取り込む前に失敗すれば、何も変えない', () => {
    const expectUnchanged = async () => {
      vi.restoreAllMocks();
      expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
      expect(recordedNames()).toEqual(CURRENT_RECORDS);
      expect(await caller.getImportHistory()).toEqual([]);
    };

    it('取り込むファイルが無い', async () => {
      nodeFs.writeFileSync(path.join(env.dirs.downloads, 'memo.txt'), 'メモ');
      await expect(
        caller.importLogStoreFiles({ filePaths: [env.dirs.downloads] }),
      ).rejects.toThrow('logStoreファイルが見つかりませんでした');
      await expectUnchanged();
    });

    it('取り込むファイルを読めない', async () => {
      const readFile = nodeFs.promises.readFile;
      vi.spyOn(nodeFs.promises, 'readFile').mockImplementation(((
        ...args: Parameters<typeof readFile>
      ) =>
        String(args[0]).startsWith(env.dirs.downloads)
          ? Promise.reject(new Error('EACCES'))
          : readFile(...args)) as typeof readFile);
      await expect(importMonths(OLD_MONTHS)).rejects.toThrow(
        'ファイルにアクセスできません',
      );
      await expectUnchanged();
    });

    it('保存済みのログを読めない', async () => {
      // 同期の重複の判定で 1 回読んだ後の、増える行を調べる読み込みを失敗させる
      const readFile = nodeFs.promises.readFile;
      let logStoreReads = 0;
      vi.spyOn(nodeFs.promises, 'readFile').mockImplementation(((
        ...args: Parameters<typeof readFile>
      ) =>
        String(args[0]).startsWith(env.logStoreDir) && ++logStoreReads > 1
          ? Promise.reject(new Error('EBUSY'))
          : readFile(...args)) as typeof readFile);
      await expect(
        importMonths({ ...OLD_MONTHS, '2025-05': CURRENT_LINES }),
      ).rejects.toThrow('取り込む準備に失敗しました');
      await expectUnchanged();
    });

    it('増えるものの一覧を保存できない', async () => {
      vi.spyOn(nodeFs.promises, 'rename').mockRejectedValue(
        Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }),
      );
      await expect(importMonths(OLD_MONTHS)).rejects.toThrow(
        '取り込みの履歴を保存できませんでした',
      );
      await expectUnchanged();
    });
  });

  it('履歴だけを保存できずに終わった取り込みがあっても、次の取り込みは元に戻せる', async () => {
    const rename = nodeFs.promises.rename;
    vi.spyOn(nodeFs.promises, 'rename').mockImplementation(async (from, to) => {
      if (String(to).endsWith('backup-metadata.json')) {
        throw new Error('ENOSPC');
      }
      await rename(from, to);
    });
    await expect(importMonths(OLD_MONTHS)).rejects.toThrow(
      '取り込みの履歴を保存できませんでした',
    );
    vi.restoreAllMocks();
    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);

    await importMonths(OLD_MONTHS);
    await undoLatest();

    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);
  });

  it('書き出したフォルダを、別の PC に取り込める', async () => {
    const exported = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'exported-'));
    await caller.exportLogStoreData({ outputPath: exported });
    env.reset();

    await caller.importLogStoreFiles({ filePaths: [exported] });

    nodeFs.rmSync(exported, { recursive: true });
    expect(recordedNames()).toEqual(CURRENT_RECORDS);
  });

  it('v0.34.0 以前の版の履歴は、元に戻せないが、写しを取り込み元として読める', async () => {
    const folder = 'vrchat-albums-export_2025-05-02_13-00-00';
    const dir = path.join(env.dirs.userData, 'backups', folder);
    writeMonths(dir, OLD_MONTHS);
    nodeFs.writeFileSync(
      path.join(dir, 'backup-metadata.json'),
      JSON.stringify({
        id: 'backup_20250502_130000',
        backupTimestamp: new Date(2025, 4, 2, 13),
        exportFolderPath: folder,
        sourceFiles: ['/old'],
        status: 'completed',
        importTimestamp: new Date(2025, 4, 2, 13),
        totalLogLines: 4,
        exportedFiles: [],
      }),
    );

    expect(await caller.getImportHistory()).toMatchObject([
      { undoable: false },
    ]);
    await expect(undoLatest()).rejects.toThrow();
    expect(env.readLogStoreLines()).toEqual(CURRENT_LINES);

    await caller.importLogStoreFiles({ filePaths: [dir] });
    expect(env.readLogStoreLines()).toEqual([...OLD_LINES, ...CURRENT_LINES]);
  });
});
