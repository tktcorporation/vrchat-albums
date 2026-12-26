import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { TERMS_VERSION } from '../../../../src/v2/constants/terms/version';
import * as client from '../../../lib/db/client';
import { registerHost } from '../../../lib/host';
import { createTestHost } from '../../../lib/host/testHost';
import { initSettingStore } from '../../settingStore';

const RAW_LOG_FILE_NAME = 'output_log_2025-05-02_00-00-00.txt';

/**
 * ログ同期・取り込み・復元を、実際のファイルとメモリ上の DB で通しで動かすための場所。
 *
 * 1 つのテストファイルで 1 度だけ作り、テストごとに `reset` で空にする。設定ストアはプロセスに 1 つで、
 * 最初に開いた場所へ書き続けるため、テストごとに場所を変えられない。
 */
export const createLogSyncTestEnv = async () => {
  const root = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'log-sync-env-'));
  const dirs = {
    userData: path.join(root, 'userData'),
    rawLogs: path.join(root, 'rawLogs'),
    photos: path.join(root, 'photos'),
    downloads: path.join(root, 'downloads'),
  };
  const logStoreDir = path.join(dirs.userData, 'logStore');
  const makeDirs = () => {
    for (const dir of Object.values(dirs)) {
      nodeFs.mkdirSync(dir, { recursive: true });
    }
  };
  makeDirs();
  const monthFile = (yearMonth: string) =>
    path.join(logStoreDir, yearMonth, `logStore-${yearMonth}.txt`);

  registerHost(
    createTestHost({
      paths: {
        userData: dirs.userData,
        downloads: dirs.downloads,
        pictures: dirs.photos,
      },
    }),
  );
  const settingStore = initSettingStore();
  await client.__initTestRDBClient();

  return {
    dirs,
    logStoreDir,

    /** ファイルと DB を空にし、写真とログの場所を設定し直す */
    reset: () => {
      nodeFs.rmSync(root, { recursive: true, force: true });
      makeDirs();
      client.__resetTestRDBClient();
      settingStore.setLogFilesDir(dirs.rawLogs);
      settingStore.setVRChatPhotoDir(dirs.photos);
      settingStore.setTermsAccepted(true);
      settingStore.setTermsVersion(TERMS_VERSION);
    },

    dispose: () => {
      client.__cleanupTestRDBClient();
      nodeFs.rmSync(root, { recursive: true, force: true });
    },

    /** VRChat が書くログを置く。`unterminated` を渡すと、書きかけの行として改行なしで足す */
    writeRawLog: (
      lines: readonly string[],
      options: { fileName?: string; unterminated?: string } = {},
    ) => {
      nodeFs.writeFileSync(
        path.join(dirs.rawLogs, options.fileName ?? RAW_LOG_FILE_NAME),
        `${lines.map((line) => `${line}\n`).join('')}${options.unterminated ?? ''}`,
      );
    },

    /** 1 か月分の保存したログのファイル */
    monthFile,

    /** 1 か月分のログを、保存した状態にする */
    writeMonth: (yearMonth: string, lines: readonly string[]) => {
      nodeFs.mkdirSync(path.dirname(monthFile(yearMonth)), { recursive: true });
      nodeFs.writeFileSync(
        monthFile(yearMonth),
        lines.map((line) => `${line}\n`).join(''),
      );
    },

    /** logStore のすべてのファイルの行を、ファイル名の順につなげて返す */
    readLogStoreLines: (): string[] =>
      nodeFs.existsSync(logStoreDir)
        ? nodeFs
            .readdirSync(logStoreDir, { recursive: true, encoding: 'utf8' })
            .filter((name) => name.endsWith('.txt'))
            .toSorted()
            .flatMap((name) =>
              nodeFs
                .readFileSync(path.join(logStoreDir, name), 'utf8')
                .split(/\r?\n/)
                .filter((line) => line !== ''),
            )
        : [],
  };
};

const paddedId = (n: number) =>
  `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

/** VRChat のログの行を作る。`at` は `YYYY.MM.DD HH:mm:ss` */
export const logLine = {
  worldJoin: (at: string, n: number, name = `World ${n}`): string[] => [
    `${at} Log        -  [Behaviour] Joining wrld_${paddedId(n)}:${10_000 + n}~region(jp)`,
    `${at} Log        -  [Behaviour] Joining or Creating Room: ${name}`,
  ],
  playerJoin: (at: string, n: number): string =>
    `${at} Log        -  [Behaviour] OnPlayerJoined Player${n} (usr_${paddedId(n)})`,
  playerLeave: (at: string, n: number): string =>
    `${at} Log        -  [Behaviour] OnPlayerLeft Player${n} (usr_${paddedId(n)})`,
};
