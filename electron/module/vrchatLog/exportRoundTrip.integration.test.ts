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

import { __resetTestRDBClient, getDB } from '../../lib/db/client';
import {
  vrchatPlayerJoinLogs,
  vrchatPlayerLeaveLogs,
  vrchatWorldJoinLogs,
} from '../../lib/db/schema';
import { eventEmitter } from '../../trpc';
import { createInitProgressRunStub } from '../initProgress/__tests__/initProgressRunStub';
import * as logRecords from '../logInfo/logRecords';
import {
  createLogSyncTestEnv,
  logLine,
} from '../logSync/__tests__/logSyncTestEnv';
import { runWithLogSyncLock, withLogSyncLock } from '../logSync/lock';
import { LOG_SYNC_MODE } from '../logSync/mode';
import { registerLogs } from '../logSync/registerLogs';
import { syncLogs } from '../logSync/service';
import { castToVRChatLogLine } from './model';
import { convertLogLinesToWorldAndPlayerJoinLogInfos } from './parsers';
import { vrchatLogRouter } from './vrchatLogController';

const LINES = [
  ...logLine.worldJoin('2025.04.30 23:59:58', 1, 'World: with "marks" (1)'),
  // 同じ秒に入った人たち。名前だけが違う行も、名前にかっこを含む行もある
  logLine.playerJoin('2025.04.30 23:59:59', 1),
  logLine.playerJoin('2025.04.30 23:59:59', 2),
  '2025.04.30 23:59:59 Log        -  [Behaviour] OnPlayerJoined 名前 (仮)',
  // 種別の欄は、VRChat の版によって違う
  '2025.05.01 00:00:00 Debug      -  [Behaviour] OnPlayerLeft Player2',
  logLine.playerLeave('2025.05.01 00:00:00', 1),
  // DB に入らない行
  '2025.05.01 00:10:00 Log        -  VRCApplication: HandleApplicationQuit',
  '2025.05.01 00:11:00 Log        -  [Behaviour] Joining wrld_broken',
];

describe('書き出しと、書き出したものの取り込み', () => {
  let env: Awaited<ReturnType<typeof createLogSyncTestEnv>>;
  let outputPath: string;
  const caller = vrchatLogRouter().createCaller({ eventEmitter });

  beforeAll(async () => {
    env = await createLogSyncTestEnv();
  });
  beforeEach(() => {
    env.reset();
    outputPath = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'log-export-'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    nodeFs.rmSync(outputPath, { recursive: true, force: true });
  });
  afterAll(() => {
    env.dispose();
  });

  const record = async (lines: readonly string[]) => {
    env.writeRawLog(lines);
    await Effect.runPromise(syncLogs(LOG_SYNC_MODE.INCREMENTAL));
  };
  const overwriteMonth = (yearMonth: string, lines: readonly string[]) => {
    const dir = path.join(env.logStoreDir, yearMonth);
    nodeFs.mkdirSync(dir, { recursive: true });
    nodeFs.writeFileSync(
      path.join(dir, `logStore-${yearMonth}.txt`),
      lines.join('\n'),
    );
  };
  const exportLogs = (period: { startDate?: Date; endDate?: Date } = {}) =>
    caller.exportLogStoreData({ ...period, outputPath });
  const readExported = (files: readonly string[]) =>
    files.flatMap((file) =>
      nodeFs.readFileSync(file, 'utf8').split('\n').filter(Boolean),
    );
  /** DB の出来事を、比べられる形で返す */
  const readRecords = () => ({
    worlds: getDB()
      .select()
      .from(vrchatWorldJoinLogs)
      .all()
      .map((row) =>
        [
          row.joinDateTime.toISOString(),
          row.worldId,
          row.worldInstanceId,
          row.worldName,
        ].join(' '),
      )
      .toSorted(),
    joined: getDB()
      .select()
      .from(vrchatPlayerJoinLogs)
      .all()
      .map(
        (row) =>
          `${row.joinDateTime.toISOString()} ${row.playerName} ${row.playerId}`,
      )
      .toSorted(),
    left: getDB()
      .select()
      .from(vrchatPlayerLeaveLogs)
      .all()
      .map(
        (row) =>
          `${row.leaveDateTime.toISOString()} ${row.playerName} ${row.playerId}`,
      )
      .toSorted(),
  });
  const deleteLogStore = () => {
    nodeFs.rmSync(env.logStoreDir, { recursive: true, force: true });
  };

  it('書き出して、空のアプリに取り込むと、ログも DB も元と同じになる', async () => {
    await record(LINES);
    const recordsBefore = readRecords();

    const { exportedFiles, totalLogLines } = await exportLogs();
    env.reset();
    await caller.importLogStoreFiles({
      filePaths: [path.dirname(path.dirname(exportedFiles[0]))],
    });

    expect(totalLogLines).toBe(LINES.length);
    expect(env.readLogStoreLines()).toEqual(LINES);
    expect(recordsBefore.joined).toHaveLength(3);
    expect(readRecords()).toEqual(recordsBefore);
  });

  it('書き出したものを同じアプリに取り込んでも、何も増えない', async () => {
    await record(LINES);
    const legacyLine = logLine.playerJoin('2019.05.01 20:00:01', 51);
    nodeFs.writeFileSync(
      path.join(env.logStoreDir, 'logStore.txt'),
      legacyLine,
    );

    const { exportedFiles } = await exportLogs();
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(env.readLogStoreLines()).toEqual([...LINES, legacyLine]);
  });

  it('古い版が分けて書いたファイルの行も、書き出しに入る', async () => {
    const legacyLines = logLine.worldJoin('2019.05.01 20:00:00', 50);
    const splitLine = logLine.playerJoin('2025.05.01 00:05:00', 51);
    await record(LINES);
    nodeFs.writeFileSync(
      path.join(env.logStoreDir, 'logStore.txt'),
      [...legacyLines, LINES[2]].join('\n'),
    );
    nodeFs.writeFileSync(
      path.join(
        env.logStoreDir,
        '2025-05',
        'logStore-2025-05-20250501120000.txt',
      ),
      `${splitLine}\n${LINES[7]}`,
    );

    const { exportedFiles } = await exportLogs();

    expect(readExported(exportedFiles).toSorted()).toEqual(
      [...legacyLines, ...LINES, splitLine].toSorted(),
    );
  });

  it('DB にだけ残っている出来事も、書き出しに入る', async () => {
    await record(LINES);
    const recordsBefore = readRecords();
    deleteLogStore();

    const { exportedFiles } = await exportLogs();
    env.reset();
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(readRecords()).toEqual(recordsBefore);
  });

  it('プレイヤー ID を持たない古い DB の行があっても、同じ出来事を 2 回書き出さない', async () => {
    await record(LINES);
    getDB().update(vrchatPlayerJoinLogs).set({ playerId: null }).run();

    const { totalLogLines } = await exportLogs();

    expect(totalLogLines).toBe(LINES.length);
  });

  it('期間の最初と最後の秒の行も入り、期間の外の行は入らない', async () => {
    await record(LINES);

    const { exportedFiles } = await exportLogs({
      startDate: new Date(2025, 3, 30, 23, 59, 59),
      endDate: new Date(2025, 4, 1, 0, 10, 0),
    });

    expect(readExported(exportedFiles)).toEqual(LINES.slice(2, 8));
  });

  it('DB にだけ残っている出来事も、期間の両端の秒まで入る', async () => {
    await record(LINES);
    deleteLogStore();

    const { totalLogLines } = await exportLogs({
      startDate: new Date(2025, 3, 30, 23, 59, 59),
      endDate: new Date(2025, 4, 1, 0, 0, 0),
    });

    expect(totalLogLines).toBe(5);
  });

  describe('ワールド参加の 2 行が、同じ月に正しい組でそろっていないとき', () => {
    const [idLine] = logLine.worldJoin('2025.04.30 23:59:59', 5);
    const [, nameLine] = logLine.worldJoin('2025.05.01 00:00:00', 5);
    /** 書き出しが足す、ID の行と同じ日時の名前の行 */
    const [, addedNameLine] = logLine.worldJoin('2025.04.30 23:59:59', 5);
    /**
     * 空のアプリに取り込んで元と同じ出来事になること、取り込んだ後の logStore だけからも同じ出来事を
     * 読み直せること、元に戻すと何も残らないことを確かめる
     */
    const expectRestorable = async (
      expected: ReturnType<typeof readRecords>,
      period: Parameters<typeof exportLogs>[0] = {},
    ) => {
      const { exportedFiles } = await exportLogs(period);
      env.reset();
      await caller.importLogStoreFiles({
        filePaths: [path.dirname(path.dirname(exportedFiles[0]))],
      });
      expect(readRecords()).toEqual(expected);

      const { logInfos } = convertLogLinesToWorldAndPlayerJoinLogInfos(
        env.readLogStoreLines().map(castToVRChatLogLine),
      );
      expect(
        logInfos
          .flatMap((log) =>
            log.logType === 'worldJoin'
              ? [
                  `${log.joinDate.toISOString()} ${log.worldId} ${log.worldInstanceId.value} ${log.worldName}`,
                ]
              : [],
          )
          .toSorted(),
      ).toEqual(expected.worlds);

      const [imported] = await caller.getImportBackupHistory();
      await caller.rollbackToBackup({ backupId: imported.id });
      expect(env.readLogStoreLines()).toEqual([]);
      expect(readRecords()).toEqual({ worlds: [], joined: [], left: [] });
    };

    it('月をまたぐ 2 行は、期間が月末で切れても失わない', async () => {
      await record([idLine, nameLine]);
      const period = { endDate: new Date(2025, 3, 30, 23, 59, 59, 999) };

      const { exportedFiles } = await exportLogs(period);

      expect(readExported(exportedFiles)).toEqual([idLine, addedNameLine]);
      const expected = readRecords();
      expect(expected.worlds).toHaveLength(1);
      await expectRestorable(expected, period);
    });

    it('月をまたぐ 2 行と、DB にだけ残っている出来事が混ざっても、組がずれない', async () => {
      await record([
        ...logLine.worldJoin('2025.04.10 10:00:00', 7),
        ...Array.from({ length: 25 }, (_, i) =>
          logLine.playerJoin('2025.04.20 10:00:00', 100 + i),
        ),
        idLine,
        nameLine,
      ]);
      overwriteMonth('2025-04', [idLine]);

      await expectRestorable(readRecords());
    });

    it('月をまたぐ 2 行を、書き出さずにそのまま取り込んでも、元に戻すと残らない', async () => {
      const source = path.join(outputPath, 'source');
      for (const [yearMonth, line] of [
        ['2025-04', idLine],
        ['2025-05', nameLine],
      ]) {
        nodeFs.mkdirSync(path.join(source, yearMonth), { recursive: true });
        nodeFs.writeFileSync(
          path.join(source, yearMonth, `logStore-${yearMonth}.txt`),
          line,
        );
      }
      env.writeRawLog([]);

      await caller.importLogStoreFiles({ filePaths: [source] });
      expect(readRecords().worlds).toHaveLength(1);
      const [imported] = await caller.getImportBackupHistory();
      await caller.rollbackToBackup({ backupId: imported.id });

      expect(readRecords().worlds).toEqual([]);
    });

    it.each([
      ['名前の行', [idLine]],
      ['ID の行', [addedNameLine]],
    ])('%s だけを失っていれば、DB の記録で補う', async (_, remaining) => {
      await record([idLine, addedNameLine]);
      overwriteMonth('2025-04', remaining);

      const { exportedFiles } = await exportLogs();

      expect(readExported(exportedFiles)).toEqual([idLine, addedNameLine]);
      await expectRestorable(readRecords());
    });

    it('2 つ同時に動いた VRChat の行が混ざっていても、ワールドの名前を取り違えない', async () => {
      const first = logLine.worldJoin('2025.05.10 10:00:00', 1);
      const second = logLine.worldJoin('2025.05.10 10:00:01', 2);
      env.writeRawLog(first, {
        fileName: 'output_log_2025-05-10_09-00-00.txt',
      });
      await record(second);
      overwriteMonth('2025-05', [first[0], second[0], first[1], second[1]]);
      const expected = readRecords();
      expect(expected.worlds).toHaveLength(2);

      await expectRestorable(expected);
    });

    it('同じ秒に同じ名前のワールドへ入った 2 つの参加の片方の行を失っていても、両方が残る', async () => {
      const first = logLine.worldJoin('2025.05.10 10:00:00', 1, 'Home');
      const second = logLine.worldJoin('2025.05.10 10:00:00', 2, 'Home');
      env.writeRawLog(first, {
        fileName: 'output_log_2025-05-10_09-00-00.txt',
      });
      await record(second);
      overwriteMonth('2025-05', first);
      const expected = readRecords();
      expect(expected.worlds).toHaveLength(2);

      const { exportedFiles } = await exportLogs();
      env.reset();
      await caller.importLogStoreFiles({ filePaths: exportedFiles });

      expect(readRecords()).toEqual(expected);
    });

    it.each([
      ['ID の行', idLine],
      ['名前の行', addedNameLine],
    ])(
      '%sだけが保存済みの参加を取り込みで補ったときも、元に戻すと残らない',
      async (_, stored) => {
        const source = path.join(outputPath, 'logStore-2025-04.txt');
        nodeFs.writeFileSync(source, [idLine, addedNameLine].join('\n'));
        await record([stored]);

        await caller.importLogStoreFiles({ filePaths: [source] });
        expect(readRecords().worlds).toHaveLength(1);
        const [imported] = await caller.getImportBackupHistory();
        await caller.rollbackToBackup({ backupId: imported.id });

        expect(env.readLogStoreLines()).toEqual([stored]);
        expect(readRecords().worlds).toEqual([]);
      },
    );

    it('古い版が 2 行の間で分けたファイルも、続きとして取り込む', async () => {
      const source = path.join(outputPath, '2025-04');
      nodeFs.mkdirSync(source);
      nodeFs.writeFileSync(path.join(source, 'logStore-2025-04.txt'), idLine);
      nodeFs.writeFileSync(
        path.join(source, 'logStore-2025-04-20250430235959.txt'),
        addedNameLine,
      );
      env.writeRawLog([]);

      await caller.importLogStoreFiles({ filePaths: [outputPath] });

      expect(readRecords().worlds).toHaveLength(1);
    });

    it('名前の行が出なかった参加に、DB にだけ残っているワールドの名前を付けない', async () => {
      const [failedJoin] = logLine.worldJoin('2025.04.30 22:00:00', 9);
      await record([failedJoin, idLine, addedNameLine]);
      overwriteMonth('2025-04', [failedJoin]);
      const expected = readRecords();
      expect(expected.worlds).toHaveLength(1);

      await expectRestorable(expected);
    });

    it.each([
      [
        '同じ月',
        '2025.05.10 10:00:00',
        '2025.05.10 10:00:05',
        '2025.05.10 10:00:07',
      ],
      [
        '月の境目',
        '2025.04.30 23:59:50',
        '2025.04.30 23:59:55',
        '2025.05.01 00:00:01',
      ],
    ])(
      '名前の行が出なかった参加に、ID の行を失ったワールドの名前を付けない（%s）',
      async (_, failedAt, lostAt, nameAt) => {
        const [failedJoin] = logLine.worldJoin(failedAt, 9);
        const [lostIdLine] = logLine.worldJoin(lostAt, 1);
        const [, remainingNameLine] = logLine.worldJoin(nameAt, 1);
        await record([failedJoin, lostIdLine, remainingNameLine]);
        for (const file of nodeFs.globSync(`${env.logStoreDir}/**/*.txt`)) {
          const lines = nodeFs.readFileSync(file, 'utf8').split('\n');
          nodeFs.writeFileSync(
            file,
            lines.filter((line) => line !== lostIdLine).join('\n'),
          );
        }
        const expected = readRecords();
        expect(expected.worlds).toHaveLength(1);

        await expectRestorable(expected);
      },
    );
  });

  it('期間の終わりが、失敗した参加と、ID の行を失った参加の間でも、失敗した参加に名前を付けない', async () => {
    const [failedJoin] = logLine.worldJoin('2025.05.10 10:00:10', 9);
    const lost = logLine.worldJoin('2025.05.10 10:00:20', 1);
    await record([failedJoin, ...lost]);
    overwriteMonth('2025-05', [failedJoin, lost[1]]);

    const { exportedFiles } = await exportLogs({
      endDate: new Date(2025, 4, 10, 10, 0, 15),
    });

    expect(readExported(exportedFiles)).toEqual([failedJoin]);
  });

  it('DB に無い参加の名前の行を、行を失った古い参加のものにしない', async () => {
    const lost = logLine.worldJoin('2025.05.10 10:00:00', 1, 'Home');
    const stored = logLine.worldJoin('2025.05.12 10:00:00', 2, 'Home');
    await record(lost);
    overwriteMonth('2025-05', stored);

    const { exportedFiles } = await exportLogs();

    expect(readExported(exportedFiles)).toEqual([...stored, ...lost]);
  });

  it('まだ DB に読み込んでいない参加の名前の行を、行を失った直前の参加のものにしない', async () => {
    const lost = logLine.worldJoin('2025.05.10 10:00:00', 1, 'Home');
    const unread = logLine.worldJoin('2025.05.10 10:01:00', 2, 'Home');
    await record(lost);
    overwriteMonth('2025-05', unread);

    const { exportedFiles } = await exportLogs();

    expect(readExported(exportedFiles)).toEqual([...unread, ...lost]);
  });

  it('まだ DB に読み込んでいない参加の名前の行を、名前の行を失った直前の参加のものにしない', async () => {
    const lost = logLine.worldJoin('2025.05.10 10:00:00', 1, 'Home');
    const unread = logLine.worldJoin('2025.05.10 10:01:00', 2, 'Home');
    await record(lost);
    overwriteMonth('2025-05', [lost[0], ...unread]);

    const { exportedFiles } = await exportLogs();

    expect(readExported(exportedFiles)).toEqual([...lost, ...unread]);
  });

  it('最後の失敗した参加に、それより前の、ID の行を失った参加の名前を付けない', async () => {
    const world = logLine.worldJoin('2025.05.10 10:04:55', 1);
    const [failedJoin] = logLine.worldJoin('2025.05.10 10:05:00', 9);
    await record([failedJoin, ...world]);
    overwriteMonth('2025-05', [failedJoin, world[1]]);

    const { exportedFiles } = await exportLogs();

    expect(readExported(exportedFiles)).toEqual([failedJoin, ...world]);
  });

  it('ID の行が前の月にある名前の行を、月の初めの失敗した参加の組にしない', async () => {
    const first = [
      logLine.worldJoin('2025.04.30 23:59:59', 1)[0],
      logLine.worldJoin('2025.05.01 00:00:01', 1)[1],
    ];
    const [failedJoin] = logLine.worldJoin('2025.05.01 00:00:00', 9);
    env.writeRawLog(first, { fileName: 'output_log_2025-04-30_09-00-00.txt' });
    await record([failedJoin]);
    overwriteMonth('2025-05', [failedJoin, first[1]]);
    const expected = readRecords();
    expect(expected.worlds).toHaveLength(1);

    const { exportedFiles } = await exportLogs();
    env.reset();
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(readRecords()).toEqual(expected);
  });

  it('ID の行が前の月にある名前の行を、前の月の終わりの失敗した参加の組にしない', async () => {
    const world = logLine.worldJoin('2025.04.30 23:59:57', 1);
    const [, nameLine] = logLine.worldJoin('2025.05.01 00:00:03', 1);
    const [failedJoin] = logLine.worldJoin('2025.04.30 23:59:59', 9);
    const next = logLine.worldJoin('2025.05.01 00:00:02', 2);
    env.writeRawLog([world[0], nameLine], {
      fileName: 'output_log_2025-04-30_09-00-00.txt',
    });
    await record([failedJoin, ...next]);
    overwriteMonth('2025-04', [world[0], failedJoin]);
    overwriteMonth('2025-05', [next[0], nameLine, next[1]]);
    const expected = readRecords();
    expect(expected.worlds).toHaveLength(2);

    const { exportedFiles } = await exportLogs();
    env.reset();
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(readRecords()).toEqual(expected);
  });

  it('次の月にそろった参加が無くても、前の月の終わりの失敗した参加に名前を付けない', async () => {
    const [idLine] = logLine.worldJoin('2025.04.30 23:59:57', 1);
    const [, nameLine] = logLine.worldJoin('2025.05.01 00:00:03', 1);
    const [failedJoin] = logLine.worldJoin('2025.04.30 23:59:59', 9);
    env.writeRawLog([idLine, nameLine], {
      fileName: 'output_log_2025-04-30_09-00-00.txt',
    });
    await record([failedJoin]);
    overwriteMonth('2025-04', [idLine, failedJoin]);
    overwriteMonth('2025-05', [nameLine]);
    const expected = readRecords();
    expect(expected.worlds).toHaveLength(1);

    const { exportedFiles } = await exportLogs();
    env.reset();
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(readRecords()).toEqual(expected);
  });

  it('月のファイルをどの順に選んで取り込んでも、失敗した参加に、別の月にある名前を付けない', async () => {
    const [failedJoin] = logLine.worldJoin('2025.03.31 10:00:00', 9);
    const [idLine] = logLine.worldJoin('2025.04.30 23:59:57', 1);
    const [, nameLine] = logLine.worldJoin('2025.05.01 00:00:03', 1);
    await record([failedJoin, idLine, nameLine]);
    const expected = readRecords();
    expect(expected.worlds).toHaveLength(1);

    const { exportedFiles } = await exportLogs();
    env.reset();
    const [march, april, may] = exportedFiles.toSorted();
    await caller.importLogStoreFiles({ filePaths: [march, may, april] });

    expect(readRecords()).toEqual(expected);
  });

  it('2 つのフォルダを一度に取り込んでも、月をまたぐ参加の 2 行を離さない', async () => {
    const [idLine] = logLine.worldJoin('2025.04.30 23:59:59', 1);
    const [, nameLine] = logLine.worldJoin('2025.05.01 00:00:00', 1);
    const others = logLine.worldJoin('2025.04.10 10:00:00', 2);
    const files = (
      [
        ['a', '2025-04', [idLine]],
        ['a', '2025-05', [nameLine]],
        ['a-2', '2025-04', others],
      ] as const
    ).map(([name, yearMonth, lines]) => {
      const file = path.join(
        outputPath,
        name,
        yearMonth,
        `logStore-${yearMonth}.txt`,
      );
      nodeFs.mkdirSync(path.dirname(file), { recursive: true });
      nodeFs.writeFileSync(file, lines.join('\n'));
      return file;
    });

    for (const filePaths of [files, files.toReversed()]) {
      env.reset();
      await caller.importLogStoreFiles({ filePaths });
      expect(readRecords().worlds).toHaveLength(2);
    }
  });

  it('月をまたぐ参加の 2 行の間に、もう 1 つの VRChat の行がいくつ入っていても、失敗した参加に名前を付けない', async () => {
    const [idLine] = logLine.worldJoin('2025.04.30 23:59:57', 1);
    const [, nameLine] = logLine.worldJoin('2025.05.01 00:00:03', 1);
    const [failedJoin] = logLine.worldJoin('2025.04.30 23:59:59', 9);
    env.writeRawLog([idLine, nameLine], {
      fileName: 'output_log_2025-04-30_09-00-00.txt',
    });
    await record([
      ...Array.from({ length: 25 }, (_, i) =>
        logLine.playerJoin('2025.04.30 23:50:00', 100 + i),
      ),
      failedJoin,
    ]);
    const expected = readRecords();
    expect(expected.worlds).toHaveLength(1);

    const { exportedFiles } = await exportLogs();
    env.reset();
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(readRecords()).toEqual(expected);
  });

  it('期間の始まりが参加の 2 行の間でも、期間の中の失敗した参加に名前を付けない', async () => {
    const [idLine] = logLine.worldJoin('2025.04.30 23:59:57', 1);
    const [, nameLine] = logLine.worldJoin('2025.05.01 00:00:03', 1);
    const [failedJoin] = logLine.worldJoin('2025.04.30 23:59:59', 9);
    env.writeRawLog([idLine, nameLine], {
      fileName: 'output_log_2025-04-30_09-00-00.txt',
    });
    await record([failedJoin]);

    const { exportedFiles } = await exportLogs({
      startDate: new Date(2025, 3, 30, 23, 59, 58),
    });

    expect(readExported(exportedFiles)).toEqual([failedJoin]);
  });

  it('DB に無い参加の名前の行を、名前の行だけを失った古い参加のものにしない', async () => {
    const damaged = logLine.worldJoin('2025.05.10 10:00:00', 1, 'Home');
    const stored = logLine.worldJoin('2025.05.12 10:00:00', 2, 'Home');
    await record(damaged);
    overwriteMonth('2025-05', [damaged[0], ...stored]);

    const { exportedFiles } = await exportLogs();

    expect(readExported(exportedFiles)).toEqual([...damaged, ...stored]);
  });

  it('2 つ同時に動いた VRChat の片方の ID の行を失っていても、取り込んだログから両方を読み直せる', async () => {
    const lost = logLine.worldJoin('2025.05.10 10:00:00', 1);
    const other = logLine.worldJoin('2025.05.10 10:00:01', 2);
    env.writeRawLog(lost, { fileName: 'output_log_2025-05-10_09-00-00.txt' });
    await record(other);
    overwriteMonth('2025-05', [other[0], lost[1], other[1]]);

    const { exportedFiles } = await exportLogs();

    expect(readExported(exportedFiles)).toEqual([
      other[0],
      other[1],
      lost[0],
      lost[1],
    ]);
  });

  it('システムのフォルダと同じ名前でも、読めるフォルダのログは取り込む', async () => {
    await record(LINES);
    const { exportedFiles } = await exportLogs();
    const backupDir = path.join(outputPath, 'Recovery');
    nodeFs.mkdirSync(backupDir);
    const file = path.join(backupDir, 'logStore-2025-05.txt');
    nodeFs.copyFileSync(exportedFiles[0], file);

    const { importedData } = await caller.importLogStoreFiles({
      filePaths: [backupDir],
    });

    expect(importedData.processedFiles).toEqual([file]);
  });

  describe('無作為に作ったログ', () => {
    /** 種から決まる乱数。失敗したときに、同じ種で同じログを作り直せる */
    const createRandom = (seed: number) => {
      let state = seed;
      return (max: number): number => {
        state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
        return Math.floor((state / 2 ** 32) * max);
      };
    };
    /** 月の境目をまたぐ、同じ秒の行や、2 行の間に別の行が入るワールド参加を含むログ */
    const createLines = (
      random: (max: number) => number,
      firstId = 1,
    ): string[] => {
      const lines: string[] = [];
      let at = new Date(2025, 3, 30, 23, 57, random(180)).getTime();
      const tick = () => {
        at += random(3) * 1000;
        return datefns.format(at, 'yyyy.MM.dd HH:mm:ss');
      };
      for (let n = firstId; n < firstId + 40; n++) {
        const kind = random(6);
        if (kind === 0) {
          lines.push(
            `${tick()} Log        -  VRCApplication: HandleApplicationQuit`,
          );
        } else if (kind <= 2) {
          lines.push(logLine.playerJoin(tick(), n));
        } else if (kind === 3) {
          lines.push(logLine.playerLeave(tick(), n));
        } else {
          at += 1000;
          lines.push(logLine.worldJoin(tick(), n)[0]);
          for (let i = random(4); i > 0; i--) {
            lines.push(logLine.playerJoin(tick(), 100 * n + i));
          }
          // 残りは、名前の行が出ない、失敗した参加
          if (random(4) > 0) {
            lines.push(logLine.worldJoin(tick(), n)[1]);
          }
        }
      }
      return lines;
    };
    const readRestored = () => ({
      records: readRecords(),
      lines: env.readLogStoreLines(),
    });

    it.each(Array.from({ length: 36 }, (_, seed) => seed))(
      '書き出して取り込むと元に戻り、取り込みを元に戻すと何も残らない（種 %i）',
      async (seed) => {
        const random = createRandom(seed + 1);
        const isDamaged = seed % 2 === 0;
        const lines = createLines(random);
        const isInterleaved = seed % 3 === 0;
        const isReadLater = seed % 4 < 2;
        if (isInterleaved) {
          // 2 つ同時に動いた VRChat のログ。保存済みの行は、書かれた時刻の順に混ざる
          const others = createLines(random, 50);
          env.writeRawLog(others, {
            fileName: 'output_log_2025-04-30_00-00-00.txt',
          });
          await record(lines);
          const atOf = (line: string) => line.slice(0, 19);
          for (const yearMonth of ['2025-04', '2025-05']) {
            const mixed = [...lines, ...others].filter((line) =>
              line.startsWith(yearMonth.replace('-', '.')),
            );
            if (mixed.length > 0) {
              overwriteMonth(
                yearMonth,
                // まとめて読んだログは、ファイルごとに続けて並ぶ
                isReadLater
                  ? mixed
                  : mixed.toSorted((a, b) =>
                      atOf(a) < atOf(b) ? -1 : atOf(a) > atOf(b) ? 1 : 0,
                    ),
              );
            }
          }
        } else {
          await record(lines);
        }
        // 行の一部を失い、DB にだけ残っている出来事を作る
        for (const yearMonth of isDamaged ? ['2025-04', '2025-05'] : []) {
          const filePath = path.join(
            env.logStoreDir,
            yearMonth,
            `logStore-${yearMonth}.txt`,
          );
          if (nodeFs.existsSync(filePath)) {
            const saved = nodeFs.readFileSync(filePath, 'utf8').split('\n');
            nodeFs.writeFileSync(
              filePath,
              saved.filter((line) => line === '' || random(4) > 0).join('\n'),
            );
          }
        }
        const before = readRestored();

        const { exportedFiles } = await exportLogs();
        env.reset();
        await caller.importLogStoreFiles({ filePaths: exportedFiles });

        const after = readRestored();
        expect(after.records).toEqual(before.records);
        expect(after.lines).toEqual(expect.arrayContaining(before.lines));

        // 保存したログだけから DB を作り直しても同じになる
        __resetTestRDBClient();
        await Effect.runPromise(
          withLogSyncLock((lock) =>
            registerLogs(
              lock,
              { kind: 'allStored' },
              createInitProgressRunStub(),
            ),
          ),
        );
        expect(readRecords()).toEqual(before.records);

        const [imported] = await caller.getImportBackupHistory();
        await caller.rollbackToBackup({ backupId: imported.id });
        expect(readRestored()).toEqual({
          records: { worlds: [], joined: [], left: [] },
          lines: [],
        });
      },
    );
  });

  it('日時の無い行は、直前の行が期間に入るときだけ入る', async () => {
    await record(LINES);
    const filePath = path.join(
      env.logStoreDir,
      '2025-05',
      'logStore-2025-05.txt',
    );
    nodeFs.appendFileSync(filePath, '日時の無い行\n');

    const inside = await exportLogs({ startDate: new Date(2025, 4, 1) });
    const outside = await exportLogs({ endDate: new Date(2020, 0, 1) });

    expect(readExported(inside.exportedFiles).at(-1)).toBe('日時の無い行');
    expect(outside.totalLogLines).toBe(0);
  });

  it('DB を読めなければ、欠けたまま書き出さずに失敗する', async () => {
    await record(LINES);
    vi.spyOn(logRecords, 'listLogRecords').mockImplementation(() => {
      throw new Error('SQLITE_IOERR');
    });

    await expect(exportLogs()).rejects.toThrow('SQLITE_IOERR');
    expect(nodeFs.readdirSync(outputPath)).toEqual([]);
  });

  it('フォルダの名前を付け替えられなければ、書きかけを残さずに失敗する', async () => {
    await record(LINES);
    const rename = nodeFs.promises.rename;
    vi.spyOn(nodeFs.promises, 'rename').mockImplementation(async (from, to) => {
      if (String(from).endsWith('.tmp') && !path.extname(String(to))) {
        throw new Error('EXDEV');
      }
      await rename(from, to);
    });

    await expect(exportLogs()).rejects.toThrow('EXDEV');
    expect(nodeFs.readdirSync(outputPath)).toEqual([]);
  });

  it('同期の途中では書き出さず、終わるのを待つ', async () => {
    let finishSync = () => {};
    const syncing = runWithLogSyncLock(
      () =>
        new Promise<void>((resolve) => {
          finishSync = resolve;
        }),
    );
    env.writeRawLog(LINES);
    const exporting = exportLogs();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(nodeFs.readdirSync(outputPath)).toEqual([]);

    nodeFs.mkdirSync(env.logStoreDir, { recursive: true });
    nodeFs.writeFileSync(
      path.join(env.logStoreDir, 'logStore.txt'),
      LINES.join('\n'),
    );
    finishSync();
    await syncing;

    expect((await exporting).totalLogLines).toBe(LINES.length);
  });

  it.each([
    [
      '途中で落ちた書き出し',
      'vrchat-albums-export_2025-06-01_00-00-00.tmp/2019-05',
      '書き出しの途中で止まったフォルダです',
    ],
    ['無くなったファイル', 'logStore-2019-05.txt', 'ENOENT'],
    ['ログの無いフォルダ', 'empty', '見つかりませんでした'],
  ])(
    '選んだものに%sがあれば、残りだけを取り込まずに失敗する',
    async (_, name, message) => {
      await record(LINES);
      const { exportedFiles } = await exportLogs();
      nodeFs.mkdirSync(path.join(outputPath, 'empty'));
      env.reset();

      await expect(
        caller.importLogStoreFiles({
          filePaths: [...exportedFiles, path.join(outputPath, name)],
        }),
      ).rejects.toThrow(message);
      expect(env.readLogStoreLines()).toEqual([]);
    },
  );

  it('読めないフォルダがあれば、残りだけを取り込まずに失敗する', async () => {
    await record(LINES);
    await exportLogs();
    env.reset();
    const readdir = nodeFs.promises.readdir;
    vi.spyOn(nodeFs.promises, 'readdir').mockImplementation((async (
      ...args: Parameters<typeof readdir>
    ) => {
      if (String(args[0]).endsWith(`${path.sep}2025-05`)) {
        throw new Error('EACCES');
      }
      return readdir(...args);
    }) as typeof readdir);

    await expect(
      caller.importLogStoreFiles({ filePaths: [outputPath] }),
    ).rejects.toThrow('EACCES');
    expect(env.readLogStoreLines()).toEqual([]);
  });

  it.each(['System Volume Information', '$Recycle.Bin'])(
    'ドライブごと選んでも、読めないシステムのフォルダ %s で止まらない',
    async (name) => {
      await record(LINES);
      const { exportedFiles } = await exportLogs();
      const systemDir = path.join(outputPath, name);
      nodeFs.mkdirSync(systemDir);
      const readdir = nodeFs.promises.readdir;
      vi.spyOn(nodeFs.promises, 'readdir').mockImplementation((async (
        ...args: Parameters<typeof readdir>
      ) => {
        if (args[0] === systemDir) {
          throw new Error('EPERM');
        }
        return readdir(...args);
      }) as typeof readdir);

      const { importedData } = await caller.importLogStoreFiles({
        filePaths: [outputPath],
      });

      expect(importedData.processedFiles).toHaveLength(exportedFiles.length);
    },
  );

  it('途中で落ちた書き出しは、フォルダごと取り込んでも混ざらない', async () => {
    await record(LINES);
    const { exportedFiles } = await exportLogs();
    const partialMonth = path.join(
      outputPath,
      'vrchat-albums-export_2025-06-01_00-00-00.tmp',
      '2019-05',
    );
    nodeFs.mkdirSync(partialMonth, { recursive: true });
    nodeFs.writeFileSync(
      path.join(partialMonth, 'logStore-2019-05.txt'),
      logLine.playerJoin('2019.05.01 20:00:01', 51),
    );

    const { importedData } = await caller.importLogStoreFiles({
      filePaths: [outputPath],
    });

    expect(importedData.processedFiles.toSorted()).toEqual(
      exportedFiles.toSorted(),
    );
  });

  it.each(['America/Los_Angeles', 'Asia/Tokyo', 'Europe/London'])(
    '夏時間の切り替わりをまたぐ記録も、%s で元に戻る',
    async (timeZone) => {
      vi.stubEnv('TZ', timeZone);
      const lines = [
        logLine.playerJoin('2025.03.09 01:59:59', 1),
        logLine.playerJoin('2025.03.09 03:00:00', 2),
        logLine.playerJoin('2025.03.30 02:30:00', 3),
        logLine.playerJoin('2025.10.26 01:30:00', 4),
        logLine.playerJoin('2025.11.02 01:30:00', 5),
      ];
      await record(lines);
      const recordsBefore = readRecords();
      deleteLogStore();

      const { exportedFiles } = await exportLogs();
      env.reset();
      await caller.importLogStoreFiles({ filePaths: exportedFiles });

      expect(env.readLogStoreLines()).toEqual(lines);
      expect(readRecords()).toEqual(recordsBefore);
    },
  );

  it('別の時刻帯の PC で取り込んでも、ログに書かれた日時は変わらない', async () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    await record(LINES);
    const { exportedFiles } = await exportLogs();
    env.reset();

    vi.stubEnv('TZ', 'America/Los_Angeles');
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(env.readLogStoreLines()).toEqual(LINES);
    expect(
      getDB()
        .select()
        .from(vrchatWorldJoinLogs)
        .all()
        .map((row) => row.joinDateTime),
    ).toEqual([new Date(2025, 3, 30, 23, 59, 58)]);
  });

  it('同じ秒に続けて書き出しても、前の書き出しを上書きしない', async () => {
    await record(LINES);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 5, 1) });

    const first = await exportLogs();
    const second = await exportLogs({ startDate: new Date(2025, 4, 1) });

    expect(readExported(first.exportedFiles)).toEqual(LINES);
    expect(second.totalLogLines).toBe(4);
    expect(nodeFs.readdirSync(outputPath)).toHaveLength(2);
  });

  it('途中で書けなくなったら失敗を伝え、欠けた書き出しを残さない', async () => {
    await record(LINES);
    const open = nodeFs.promises.open;
    vi.spyOn(nodeFs.promises, 'open').mockImplementation(async (...args) => {
      if (String(args[0]).includes('logStore-2025-05.txt')) {
        throw new Error('ENOSPC');
      }
      return open(...args);
    });

    await expect(exportLogs()).rejects.toThrow('ENOSPC');

    expect(nodeFs.readdirSync(outputPath)).toEqual([]);
  });

  it('読めないログがあれば、欠けたまま書き出さずに失敗する', async () => {
    await record(LINES);
    const readFile = nodeFs.promises.readFile;
    vi.spyOn(nodeFs.promises, 'readFile').mockImplementation((async (
      ...args: Parameters<typeof readFile>
    ) => {
      if (String(args[0]).endsWith('logStore-2025-05.txt')) {
        throw new Error('EIO');
      }
      return readFile(...args);
    }) as typeof readFile);

    await expect(exportLogs()).rejects.toThrow(
      '保存済みのログを読めませんでした: EIO',
    );
    expect(nodeFs.readdirSync(outputPath)).toEqual([]);
  });

  it('記録が無ければ、何も書かずに 0 行と伝える', async () => {
    expect(await exportLogs()).toEqual({ exportedFiles: [], totalLogLines: 0 });
    expect(nodeFs.readdirSync(outputPath)).toEqual([]);
  });
});
