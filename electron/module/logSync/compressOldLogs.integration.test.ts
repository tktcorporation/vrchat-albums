import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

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
import * as wrappedFs from '../../lib/wrappedFs';
import { eventEmitter } from '../../trpc';
import { vrchatLogRouter } from '../vrchatLog/vrchatLogController';
import { createLogSyncTestEnv, logLine } from './__tests__/logSyncTestEnv';
import {
  compressOldLogs,
  LOG_SYNC_MODE,
  type LogSyncMode,
  syncLogs,
} from './service';

const COMPRESSION_DELAY_MS = 60 * 1000;

const OLD_MONTHS = {
  '2024-05': [
    ...logLine.worldJoin('2024.05.01 20:00:00', 1),
    logLine.playerJoin('2024.05.01 20:00:01', 1),
    '2024.05.01 21:00:00 Log        -  VRCApplication: HandleApplicationQuit',
    // 名前の行が次の月に入る参加
    logLine.worldJoin('2024.05.31 23:59:59', 2)[0],
  ],
  '2024-06': [
    logLine.worldJoin('2024.06.01 00:00:00', 2)[1],
    logLine.playerLeave('2024.06.01 00:10:00', 2),
  ],
};
const monthsAgo = (months: number) =>
  datefns.format(datefns.subMonths(new Date(), months), 'yyyy.MM.01');
const RECENT_LINES = [
  ...logLine.worldJoin(`${monthsAgo(1)} 10:00:00`, 3),
  logLine.playerJoin(`${monthsAgo(1)} 10:00:01`, 3),
  ...logLine.worldJoin(`${monthsAgo(0)} 00:00:00`, 4),
];
const ALL_LINES = [...Object.values(OLD_MONTHS).flat(), ...RECENT_LINES];

/** 圧縮しても、保存した行と、そこから読める記録が変わらないこと */
describe('古いログの圧縮', () => {
  let env: Awaited<ReturnType<typeof createLogSyncTestEnv>>;
  const caller = vrchatLogRouter().createCaller({ eventEmitter });
  /** 同期が予約した圧縮。テストの途中で勝手に始まらないよう、動かさずに貯める */
  const scheduled: (() => void)[] = [];
  const setTimer = globalThis.setTimeout;

  beforeAll(async () => {
    vi.stubGlobal('setTimeout', (...args: Parameters<typeof setTimer>) => {
      const timer = setTimer(...args);
      if (args[1] === COMPRESSION_DELAY_MS) {
        // 同じ長さのほかのタイマーと、アプリの終了を遅らせない（unref する）ことで見分ける
        timer.unref = () => {
          clearTimeout(timer);
          scheduled.push(() => args[0]());
          return timer;
        };
      }
      return timer;
    });
    env = await createLogSyncTestEnv();
  });
  beforeEach(async () => {
    env.reset();
    env.writeRawLog(ALL_LINES);
    await sync();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(() => {
    env.dispose();
    vi.unstubAllGlobals();
  });

  const sync = (mode: LogSyncMode = LOG_SYNC_MODE.INCREMENTAL) =>
    Effect.runPromise(syncLogs(mode));
  const compress = () => Effect.runPromise(compressOldLogs());

  const monthPath = (yearMonth: string, suffix = '.txt') =>
    path.join(env.logStoreDir, yearMonth, `logStore-${yearMonth}${suffix}`);
  const storedFiles = () =>
    nodeFs
      .readdirSync(env.logStoreDir, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.includes('.'))
      .map((name) => path.basename(name))
      .toSorted();
  const recent = (months: number) =>
    `logStore-${monthsAgo(months).slice(0, 7).replace('.', '-')}.txt`;
  const COMPRESSED_FILES = [
    'logStore-2024-05.txt.gz',
    'logStore-2024-06.txt.gz',
    recent(1),
    recent(0),
  ];

  const readRecords = () =>
    [vrchatWorldJoinLogs, vrchatPlayerJoinLogs, vrchatPlayerLeaveLogs].map(
      (table) =>
        getDB()
          .select()
          .from(table)
          .all()
          .map(({ id: _id, createdAt: _c, updatedAt: _u, ...row }) =>
            JSON.stringify(row),
          )
          .toSorted(),
    );
  /** VRChat のログが消えた後に、保存したログだけから DB を作り直す */
  const rebuildRecords = async () => {
    env.writeRawLog([]);
    __resetTestRDBClient();
    await sync(LOG_SYNC_MODE.FULL);
    return readRecords();
  };
  const expectNothingLost = async (lines: readonly string[] = ALL_LINES) => {
    expect(env.readLogStoreLines()).toEqual(lines);
    const records = readRecords();
    expect(await rebuildRecords()).toEqual(records);
  };

  it('今月と先月より前の月だけを圧縮し、行も記録も変えない', async () => {
    await compress();

    expect(storedFiles()).toEqual(COMPRESSED_FILES);
    await expectNothingLost();
  });

  it('同期の少し後に始まり、待っている間に何度同期しても 1 回だけ動く', async () => {
    scheduled.splice(0).forEach((start) => start());
    await vi.waitFor(() => expect(storedFiles()).toEqual(COMPRESSED_FILES));

    await sync();
    await sync();
    expect(scheduled).toHaveLength(1);
  });

  it.each(['open', 'rename', 'unlink'] as const)(
    '%s のどこで落ちても 1 行も失わず、次の圧縮で終わる',
    async (operation) => {
      for (let crashAt = 1; crashAt <= 2; crashAt += 1) {
        env.reset();
        env.writeRawLog(ALL_LINES);
        await sync();
        const original = nodeFs.promises[operation] as (
          ...args: unknown[]
        ) => Promise<unknown>;
        let calls = 0;
        const crash = vi.spyOn(nodeFs.promises, operation).mockImplementation(((
          ...args: unknown[]
        ) => {
          calls += 1;
          return calls >= crashAt
            ? Promise.reject(Object.assign(new Error('EIO'), { code: 'EIO' }))
            : original(...args);
        }) as never);
        await compress();
        expect(calls).toBeGreaterThanOrEqual(crashAt);
        crash.mockRestore();

        expect(new Set(env.readLogStoreLines())).toEqual(new Set(ALL_LINES));
        const records = readRecords();
        expect(await rebuildRecords()).toEqual(records);

        await compress();
        expect(storedFiles()).toEqual(COMPRESSED_FILES);
        await expectNothingLost();
      }
    },
  );

  it('圧縮した後に元のファイルが残っても、月をまたぐ参加のワールド名を取り違えない', async () => {
    const lines = [
      ...ALL_LINES,
      logLine.worldJoin('2024.06.30 23:59:59', 7)[0],
      logLine.worldJoin('2024.07.01 00:00:00', 7)[1],
    ];
    env.writeRawLog(lines);
    await sync(LOG_SYNC_MODE.FULL);
    const records = readRecords();
    const unlink = vi
      .spyOn(nodeFs.promises, 'unlink')
      .mockRejectedValue(new Error('EBUSY'));
    await compress();
    unlink.mockRestore();
    expect(storedFiles()).toContain('logStore-2024-06.txt');
    expect(storedFiles()).toContain('logStore-2024-06.txt.gz');

    const copied = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'logStore-'));
    nodeFs.cpSync(env.logStoreDir, copied, { recursive: true });
    expect(await rebuildRecords()).toEqual(records);

    env.reset();
    await caller.importLogStoreFiles({ filePaths: [copied] });
    nodeFs.rmSync(copied, { recursive: true });
    expect(readRecords()).toEqual(records);
  });

  it('圧縮した月に、同期や取り込みで後から足しても、読めて、次の圧縮でまとまる', async () => {
    await compress();
    const synced = logLine.playerJoin('2024.05.02 10:00:00', 5);
    env.writeRawLog([...ALL_LINES, synced]);
    await sync(LOG_SYNC_MODE.FULL);
    const imported = logLine.playerJoin('2024.06.02 10:00:00', 6);
    const source = path.join(env.dirs.downloads, 'logStore-2024-06.txt');
    nodeFs.writeFileSync(
      source,
      [...OLD_MONTHS['2024-06'], imported].join('\n'),
    );
    await caller.importLogStoreFiles({ filePaths: [source] });

    // 圧縮してある行は、もう一度足さない
    expect(nodeFs.readFileSync(monthPath('2024-05'), 'utf8')).toBe(
      `${synced}\n`,
    );
    expect(nodeFs.readFileSync(monthPath('2024-06'), 'utf8')).toBe(
      `${imported}\n`,
    );

    await compress();
    expect(storedFiles()).toEqual(COMPRESSED_FILES);
    await expectNothingLost([
      ...OLD_MONTHS['2024-05'],
      synced,
      ...OLD_MONTHS['2024-06'],
      imported,
      ...RECENT_LINES,
    ]);
  });

  it('同期と圧縮と取り込みが重なっても、1 行も失わない', async () => {
    const added = Array.from({ length: 20 }, (_, minute) =>
      logLine.playerJoin(
        `2024.05.03 10:${String(minute + 10).padStart(2, '0')}:00`,
        minute + 100,
      ),
    );
    const source = path.join(env.dirs.downloads, 'logStore-2024-05.txt');
    nodeFs.writeFileSync(source, added.slice(10).join('\n'));
    env.writeRawLog([...ALL_LINES, ...added.slice(0, 10)]);

    await Promise.all([
      compress(),
      sync(LOG_SYNC_MODE.FULL),
      caller.importLogStoreFiles({ filePaths: [source] }),
      compress(),
    ]);
    await compress();

    expect(storedFiles()).toEqual(COMPRESSED_FILES);
    expect(env.readLogStoreLines().toSorted()).toEqual(
      [...ALL_LINES, ...added].toSorted(),
    );
  });

  it('取り込んだ行を圧縮した後でも、元に戻すと、その行だけが消える', async () => {
    const source = path.join(env.dirs.downloads, 'logStore-2024-06.txt');
    nodeFs.writeFileSync(
      source,
      [
        ...OLD_MONTHS['2024-06'],
        logLine
          .playerJoin('2024.06.02 10:00:00', 6)
          .replace('Player6', 'たろう'),
      ].join('\n'),
    );
    const records = readRecords();
    const { backup } = await caller.importLogStoreFiles({
      filePaths: [source],
    });
    await compress();

    await caller.rollbackToBackup({ backupId: backup.id });

    expect(readRecords()).toEqual(records);
    expect(storedFiles()).toEqual(COMPRESSED_FILES);
    await expectNothingLost();
  });

  it('圧縮しても、書き出されるものは変わらない', async () => {
    const exportLogs = async (name: string) => {
      const outputPath = path.join(env.dirs.downloads, name);
      nodeFs.mkdirSync(outputPath);
      const { exportedFiles } = await caller.exportLogStoreData({ outputPath });
      return exportedFiles.map((file) => [
        path.basename(file),
        nodeFs.readFileSync(file, 'utf8'),
      ]);
    };
    const before = await exportLogs('before');
    await compress();

    expect(await exportLogs('after')).toEqual(before);
  });

  it('圧縮した logStore のフォルダを写したものを、別の PC に取り込める', async () => {
    await compress();
    // 圧縮した月に、後から足した行がある
    const added = logLine.playerJoin('2024.05.02 10:00:00', 5);
    nodeFs.writeFileSync(monthPath('2024-05'), `${added}\n`);
    await sync(LOG_SYNC_MODE.FULL);
    const records = readRecords();
    const lines = env.readLogStoreLines();
    const copied = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'logStore-'));
    nodeFs.cpSync(env.logStoreDir, copied, { recursive: true });

    env.reset();
    await caller.importLogStoreFiles({ filePaths: [copied] });
    nodeFs.rmSync(copied, { recursive: true });

    expect(readRecords()).toEqual(records);
    expect(env.readLogStoreLines().toSorted()).toEqual(lines.toSorted());
  });

  it('分けて書かれた月は、読む順のまま 1 つにまとめる。文字として読めないバイトも変えない', async () => {
    const later = logLine.playerJoin('2024.05.02 10:00:00', 5);
    nodeFs.writeFileSync(
      monthPath('2024-05', '-20240510000000.txt'),
      Buffer.concat([
        Buffer.from(`${later}\r\n\n`),
        Buffer.from([0xff, 0xfe, 0x41]),
      ]),
    );

    await compress();

    expect(storedFiles()).toEqual(COMPRESSED_FILES);
    expect(
      gunzipSync(nodeFs.readFileSync(monthPath('2024-05', '.txt.gz'))),
    ).toEqual(
      Buffer.concat([
        Buffer.from(`${OLD_MONTHS['2024-05'].join('\n')}\n${later}\r\n`),
        Buffer.from([0xff, 0xfe, 0x41, 0x0a]),
      ]),
    );
  });

  it('圧縮したファイルが壊れていれば、上書きせず、欠けたまま書き出さず、ほかの月は圧縮する', async () => {
    const broken = gzipSync('途中で切れる').subarray(0, 20);
    nodeFs.writeFileSync(monthPath('2024-05', '.txt.gz'), broken);

    await compress();

    expect(nodeFs.readFileSync(monthPath('2024-05', '.txt.gz'))).toEqual(
      broken,
    );
    expect(nodeFs.readFileSync(monthPath('2024-05'), 'utf8')).toBe(
      `${OLD_MONTHS['2024-05'].join('\n')}\n`,
    );
    expect(storedFiles()).toContain('logStore-2024-06.txt.gz');
    expect(storedFiles()).not.toContain('logStore-2024-06.txt');
    await expect(
      caller.exportLogStoreData({ outputPath: env.dirs.downloads }),
    ).rejects.toThrow('logStore-2024-05.txt.gz');
  });

  it('圧縮したファイルが壊れた月は飛ばして、ほかの月を読む。壊れたファイルは開いたままにしない', async () => {
    await compress();
    // 1 回で読みきれない大きさで、展開に途中で失敗する
    const broken = Buffer.alloc(1024 * 1024, 1);
    nodeFs.writeFileSync(monthPath('2024-05', '.txt.gz'), broken);
    const openedFiles: nodeFs.ReadStream[] = [];
    const open = wrappedFs.createReadStream;
    vi.spyOn(wrappedFs, 'createReadStream').mockImplementation((...args) => {
      const stream = open(...args);
      openedFiles.push(stream);
      return stream;
    });

    const [, joins, leaves] = await rebuildRecords();

    expect(joins).toHaveLength(1);
    expect(leaves).toHaveLength(1);
    await vi.waitFor(() =>
      expect(openedFiles.map((file) => file.closed)).not.toContain(false),
    );
    expect(openedFiles.length).toBeGreaterThan(0);
    expect(nodeFs.readFileSync(monthPath('2024-05', '.txt.gz'))).toEqual(
      broken,
    );
  });
});
