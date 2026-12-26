import * as nodeFs from 'node:fs';
import * as path from 'node:path';

import { buildWorldSessions, resolveSessionIndex } from '@shared/worldSession';
import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { __resetTestRDBClient, getDB } from '../../lib/db/client';
import {
  vrchatPlayerJoinLogs,
  vrchatPlayerLeaveLogs,
  vrchatWorldJoinLogs,
} from '../../lib/db/schema';
import { eventEmitter } from '../../trpc';
import { logInfoRouter } from '../logInfo/logInfoController';
import {
  createLogSyncTestEnv,
  logLine,
} from '../logSync/__tests__/logSyncTestEnv';
import { LOG_SYNC_MODE, type LogSyncMode } from '../logSync/mode';
import { syncLogs } from '../logSync/service';
import { vrchatPhotoRouter } from '../vrchatPhoto/vrchatPhoto.controller';
import { vrchatWorldJoinLogRouter } from '../vrchatWorldJoinLog/vrchatWorldJoinLog.controller';
import { vrchatLogRouter } from './vrchatLogController';

const renamed = (line: string, n: number, name: string) =>
  line.replace(`Player${n} `, `${name} `);

/** 保存してある行。月ごとに、保存した順 */
const STORED = {
  '2024-05': [
    ...logLine.worldJoin('2024.05.01 20:00:00', 1, '夜の公園'),
    renamed(logLine.playerJoin('2024.05.01 20:00:01', 1), 1, 'たろう'),
    logLine.playerJoin('2024.05.01 20:00:01', 2),
    logLine.playerLeave('2024.05.01 20:30:00', 2),
    ...logLine.worldJoin('2024.05.01 21:00:00', 2),
    logLine.playerJoin('2024.05.01 21:00:01', 2),
    '2024.05.01 22:00:00 Log        -  VRCApplication: HandleApplicationQuit',
    // 名前の行が次の月に入る参加
    logLine.worldJoin('2024.05.31 23:59:59', 3)[0],
  ],
  '2024-06': [
    logLine.worldJoin('2024.06.01 00:00:00', 3)[1],
    logLine.playerJoin('2024.06.01 00:00:01', 3),
    ...logLine.worldJoin('2024.06.20 20:00:00', 4),
    logLine.playerJoin('2024.06.20 20:00:01', 1),
  ],
};
type StoredMonth = keyof typeof STORED;
const MONTHS = Object.keys(STORED) as StoredMonth[];
const ALL_LINES = Object.values(STORED).flat();

/** 書き出す行。月をまたぐ参加は、ID の行の月だけを取り込んでも読めるよう、名前の行を添える */
const EXPORTED = {
  '2024-05': [
    ...STORED['2024-05'],
    logLine.worldJoin('2024.05.31 23:59:59', 3)[1],
  ],
  '2024-06': STORED['2024-06'],
};

/** 写真のファイル名と、一覧でその写真が入るワールド */
const PHOTOS = {
  'VRChat_2024-05-01_20-10-00.000_1920x1080.png': '夜の公園',
  'VRChat_2024-05-01_21-10-00.000_1920x1080.png': 'World 2',
  'VRChat_2024-06-01_00-10-00.000_1920x1080.png': 'World 3',
  'VRChat_2024-06-20_20-10-00.000_1920x1080.png': 'World 4',
};

/** 画面に出すもの。訪問ごとのワールドと同じ場所にいた人、写真ごとのワールド、人の検索 */
const SHOWN = {
  visits: [
    {
      at: '2024-05-01 20:00:00',
      world: '夜の公園',
      players: ['Player2', 'たろう'],
    },
    { at: '2024-05-01 21:00:00', world: 'World 2', players: ['Player2'] },
    { at: '2024-05-31 23:59:59', world: 'World 3', players: ['Player3'] },
    { at: '2024-06-20 20:00:00', world: 'World 4', players: ['Player1'] },
  ],
  photos: PHOTOS,
  visitsWithPlayer2: ['2024-05-01 20:00:00', '2024-05-01 21:00:00'],
  leaves: ['2024-05-01 20:30:00 Player2'],
};

const monthFile = (storeDir: string, yearMonth: string, suffix = '') => {
  const dir = path.join(storeDir, yearMonth);
  nodeFs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `logStore-${yearMonth}${suffix}.txt`);
};
const toContent = (lines: readonly string[]) =>
  lines.map((line) => `${line}\n`).join('');

/**
 * 保存のしかた。どれで保存してあっても、読む側から見える内容は同じになる。
 *
 * 差分の同期と、同期の追記は `logStore.txt` を読まない。そこにしか無い行は、差分の同期では登録されず
 * （`isReadOnSync`）、VRChat のログにもあれば月のファイルにもう一度足される（`isDeduplicatedOnSync`）。
 */
const LAYOUTS = [
  {
    name: '月ごとのファイル',
    write: (storeDir: string) => {
      for (const yearMonth of MONTHS) {
        nodeFs.writeFileSync(
          monthFile(storeDir, yearMonth),
          toContent(STORED[yearMonth]),
        );
      }
    },
    isReadOnSync: true,
    isDeduplicatedOnSync: true,
    unreadable: (storeDir: string) => monthFile(storeDir, '2024-05'),
    worldsWithoutUnreadable: ['World 4'],
  },
  {
    name: 'エディタで保存し直して、改行が CRLF に変わったファイル',
    write: (storeDir: string) => {
      for (const yearMonth of MONTHS) {
        nodeFs.writeFileSync(
          monthFile(storeDir, yearMonth),
          toContent(STORED[yearMonth]).replaceAll('\n', '\r\n'),
        );
      }
    },
    isReadOnSync: true,
    isDeduplicatedOnSync: true,
    unreadable: (storeDir: string) => monthFile(storeDir, '2024-05'),
    worldsWithoutUnreadable: ['World 4'],
  },
  {
    name: '古い版が、月の途中で分けたファイル',
    write: (storeDir: string) => {
      for (const yearMonth of MONTHS) {
        const lines = STORED[yearMonth];
        // ワールド参加の 2 行の間で分ける
        for (const [suffix, part] of [
          ['', lines.slice(0, 1)],
          ['-20240510000000', lines.slice(1, 3)],
          ['-20240520000000', lines.slice(3)],
        ] as const) {
          nodeFs.writeFileSync(
            monthFile(storeDir, yearMonth, suffix),
            toContent(part),
          );
        }
      }
    },
    isReadOnSync: true,
    isDeduplicatedOnSync: true,
    unreadable: (storeDir: string) =>
      monthFile(storeDir, '2024-05', '-20240510000000'),
    worldsWithoutUnreadable: ['World 2', 'World 3', 'World 4'],
  },
  {
    name: '版を重ねて、3 つの形が混ざった保存先',
    write: (storeDir: string) => {
      const may = STORED['2024-05'];
      const june = STORED['2024-06'];
      for (const [filePath, lines] of [
        [path.join(storeDir, 'logStore.txt'), may.slice(0, 5)],
        [monthFile(storeDir, '2024-05'), may.slice(5, 8)],
        [monthFile(storeDir, '2024-05', '-20240520000000'), may.slice(8)],
        [monthFile(storeDir, '2024-06'), june],
      ] as const) {
        nodeFs.writeFileSync(filePath, toContent(lines));
      }
    },
    isReadOnSync: true,
    isDeduplicatedOnSync: false,
    unreadable: (storeDir: string) =>
      monthFile(storeDir, '2024-05', '-20240520000000'),
    worldsWithoutUnreadable: ['夜の公園', 'World 2', 'World 4'],
  },
  {
    name: '月に分ける前の版の logStore.txt',
    write: (storeDir: string) => {
      nodeFs.mkdirSync(storeDir, { recursive: true });
      nodeFs.writeFileSync(
        path.join(storeDir, 'logStore.txt'),
        toContent(ALL_LINES),
      );
    },
    isReadOnSync: false,
    isDeduplicatedOnSync: false,
    unreadable: (storeDir: string) => path.join(storeDir, 'logStore.txt'),
    worldsWithoutUnreadable: [],
  },
];

const formatAt = (date: Date) => datefns.format(date, 'yyyy-MM-dd HH:mm:ss');

/**
 * 保存したログを読む処理のそれぞれが、保存のしかたによらず同じ結果になること。
 *
 * 保存のしかたを増やすときは、LAYOUTS に足す。
 */
describe.each(LAYOUTS)('保存したログを読む処理: $name', (layout) => {
  let env: Awaited<ReturnType<typeof createLogSyncTestEnv>>;
  const context = { eventEmitter };
  const logCaller = vrchatLogRouter().createCaller(context);
  const infoCaller = logInfoRouter().createCaller(context);
  const joinCaller = vrchatWorldJoinLogRouter().createCaller(context);
  const photoCaller = vrchatPhotoRouter().createCaller(context);

  beforeAll(async () => {
    env = await createLogSyncTestEnv();
  });
  beforeEach(() => {
    env.reset();
    for (const name of Object.keys(PHOTOS)) {
      const dir = path.join(env.dirs.photos, name.slice(7, 14));
      nodeFs.mkdirSync(dir, { recursive: true });
      nodeFs.writeFileSync(path.join(dir, name), '');
    }
    layout.write(env.logStoreDir);
    // VRChat のログは、もう消えている
    env.writeRawLog([]);
  });
  afterAll(() => {
    env.dispose();
  });

  const sync = (mode: LogSyncMode) => Effect.runPromise(syncLogs(mode));

  const readShown = async () => {
    const joins = await joinCaller.getVRChatWorldJoinLogList({
      orderByJoinDateTime: 'asc',
    });
    const sessions = buildWorldSessions(joins);
    const infos = await infoCaller.getSessionInfoBatch(
      sessions.map(({ join }) => join.joinDateTime),
    );
    const photos = await photoCaller.getVrchatPhotoPathModelList({
      orderByPhotoTakenAt: 'asc',
    });
    return {
      visits: sessions.map(({ join }) => {
        const info = infos[join.joinDateTime.toISOString()];
        return {
          at: formatAt(join.joinDateTime),
          world: info.worldName,
          players: info.players.map(({ playerName }) => playerName).toSorted(),
        };
      }),
      photos: Object.fromEntries(
        photos.map((photo) => [
          path.basename(photo.photoPath),
          sessions[resolveSessionIndex(sessions, photo.photoTakenAt) ?? -1]
            ?.join.worldName,
        ]),
      ),
      visitsWithPlayer2: (
        await infoCaller.searchSessionsByPlayerName({ playerName: 'Player2' })
      )
        .map(formatAt)
        .toSorted(),
      leaves: getDB()
        .select()
        .from(vrchatPlayerLeaveLogs)
        .all()
        .map((row) => `${formatAt(row.leaveDateTime)} ${row.playerName}`),
    };
  };
  const countRecords = () =>
    [vrchatWorldJoinLogs, vrchatPlayerJoinLogs, vrchatPlayerLeaveLogs].map(
      (table) => getDB().select().from(table).all().length,
    );

  it('全件の同期（訪問の記録の作り直し）で、空の DB から、画面に出すものが戻る', async () => {
    await sync(LOG_SYNC_MODE.FULL);
    expect(await readShown()).toEqual(SHOWN);

    __resetTestRDBClient();
    await sync(LOG_SYNC_MODE.FULL);
    expect(await readShown()).toEqual(SHOWN);
  });

  it('DB に入った後は、保存したログが無くても、画面に出るものは変わらない', async () => {
    await sync(LOG_SYNC_MODE.FULL);
    nodeFs.rmSync(env.logStoreDir, { recursive: true });

    expect(await readShown()).toEqual(SHOWN);
    await sync(LOG_SYNC_MODE.INCREMENTAL);
    expect(await readShown()).toEqual(SHOWN);
  });

  it('VRChat のログに新しい行が無い差分の同期でも、DB の最新の記録から後の、保存したログを読む', async () => {
    await sync(LOG_SYNC_MODE.FULL);
    const [worldJoins, playerJoins] = countRecords();
    getDB().delete(vrchatWorldJoinLogs).run();
    getDB().delete(vrchatPlayerJoinLogs).run();
    getDB().delete(vrchatPlayerLeaveLogs).run();
    // DB には 6 月 1 日までの記録がある
    env.writeRawLog(
      ALL_LINES.slice(0, ALL_LINES.indexOf(STORED['2024-06'][2])),
    );
    const kept = path.join(env.dirs.downloads, 'kept');
    nodeFs.renameSync(env.logStoreDir, kept);
    await sync(LOG_SYNC_MODE.FULL);
    nodeFs.rmSync(env.logStoreDir, { recursive: true });
    nodeFs.renameSync(kept, env.logStoreDir);
    env.writeRawLog([]);
    expect(countRecords().slice(0, 2)).toEqual([
      worldJoins - 1,
      playerJoins - 1,
    ]);

    await sync(LOG_SYNC_MODE.INCREMENTAL);

    expect(countRecords().slice(0, 2)).toEqual(
      layout.isReadOnSync
        ? [worldJoins, playerJoins]
        : [worldJoins - 1, playerJoins - 1],
    );
  });

  it('同じ行をもう一度 VRChat のログから読んでも、画面に出るものは変わらず、保存した行も増えない', async () => {
    const added = logLine.playerJoin('2024.06.20 20:00:02', 9);
    env.writeRawLog([...ALL_LINES, added]);

    await sync(LOG_SYNC_MODE.FULL);

    expect((await readShown()).visits).toEqual([
      ...SHOWN.visits.slice(0, -1),
      { ...SHOWN.visits.at(-1), players: ['Player1', 'Player9'] },
    ]);
    const stored = env.readLogStoreLines();
    expect(new Set(stored)).toEqual(new Set([...ALL_LINES, added]));
    if (layout.isDeduplicatedOnSync) {
      expect(stored).toHaveLength(ALL_LINES.length + 1);
    }
  });

  it('書き出すと、月ごとのファイルに、保存した行がすべて入る', async () => {
    await sync(LOG_SYNC_MODE.FULL);

    const { exportedFiles } = await logCaller.exportLogStoreData({
      outputPath: env.dirs.downloads,
    });

    expect(
      exportedFiles.map((file) => [
        path.basename(file),
        nodeFs.readFileSync(file, 'utf8'),
      ]),
    ).toEqual(
      MONTHS.map((yearMonth) => [
        `logStore-${yearMonth}.txt`,
        toContent(EXPORTED[yearMonth]),
      ]),
    );
  });

  it('保存先のフォルダを別の PC に取り込むと、画面に出すものが同じになる', async () => {
    const source = path.join(env.dirs.downloads, 'other-pc');
    nodeFs.renameSync(env.logStoreDir, source);

    await logCaller.importLogStoreFiles({ filePaths: [source] });

    expect((await readShown()).visits).toEqual(SHOWN.visits);
    expect(env.readLogStoreLines().toSorted()).toEqual(ALL_LINES.toSorted());
    // 写真は、同期で一覧に入る
    await sync(LOG_SYNC_MODE.FULL);
    expect(await readShown()).toEqual(SHOWN);
  });

  it('保存してある行を含むログを取り込んでも、増えた行だけが足され、元に戻すとその行だけが消える', async () => {
    await sync(LOG_SYNC_MODE.FULL);
    const added = [
      ...logLine.worldJoin('2024.05.02 20:00:00', 9),
      logLine.playerJoin('2024.05.02 20:00:01', 9),
    ];
    const source = path.join(env.dirs.downloads, 'logStore-2024-05.txt');
    nodeFs.writeFileSync(source, toContent([...STORED['2024-05'], ...added]));

    const { metadata } = await logCaller.importLogStoreFiles({
      filePaths: [source],
    });

    expect(env.readLogStoreLines().toSorted()).toEqual(
      [...ALL_LINES, ...added].toSorted(),
    );
    expect((await readShown()).visits).toEqual(
      SHOWN.visits.toSpliced(2, 0, {
        at: '2024-05-02 20:00:00',
        world: 'World 9',
        players: ['Player9'],
      }),
    );

    await logCaller.undoImport({ importId: metadata.id });

    expect(env.readLogStoreLines().toSorted()).toEqual(ALL_LINES.toSorted());
    expect(await readShown()).toEqual(SHOWN);
    __resetTestRDBClient();
    await sync(LOG_SYNC_MODE.FULL);
    expect(await readShown()).toEqual(SHOWN);
  });

  it('読めないファイルが 1 つあると、同期はほかのファイルを読んで続け、書き出しと、その月への取り込みは失敗する', async () => {
    const unreadable = layout.unreadable(env.logStoreDir);
    nodeFs.rmSync(unreadable);
    nodeFs.mkdirSync(unreadable);
    // 読めるログが 1 つも無いと、同期は失敗する
    const latest = logLine.worldJoin('2024.07.01 20:00:00', 7);
    nodeFs.writeFileSync(
      monthFile(env.logStoreDir, '2024-07'),
      toContent(latest),
    );

    await sync(LOG_SYNC_MODE.FULL);

    expect((await readShown()).visits.map(({ world }) => world)).toEqual([
      ...layout.worldsWithoutUnreadable,
      'World 7',
    ]);
    await expect(
      logCaller.exportLogStoreData({ outputPath: env.dirs.downloads }),
    ).rejects.toThrow();
    const source = path.join(env.dirs.downloads, 'logStore-2024-05.txt');
    nodeFs.writeFileSync(source, toContent(STORED['2024-05']));
    const stored = nodeFs.readdirSync(env.logStoreDir, { recursive: true });
    await expect(
      logCaller.importLogStoreFiles({ filePaths: [source] }),
    ).rejects.toThrow();
    expect(nodeFs.readdirSync(env.logStoreDir, { recursive: true })).toEqual(
      stored,
    );
  });
});
