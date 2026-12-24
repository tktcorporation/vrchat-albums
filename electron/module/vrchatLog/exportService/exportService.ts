import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../../lib/errorMapping';
import { getHost } from '../../../lib/host';
import { pathExistsAsync } from '../../../lib/pathExists';
import { renameWithRetry, replaceFile } from '../../../lib/replaceFile';
import { type LogPeriod, listLogRecords } from '../../logInfo/logRecords';
import { withLogSyncLock } from '../../logSync/service';
import {
  logRecordsToLines,
  type RecordLines,
} from '../converters/dbToLogStore';
import {
  readAllStoredLines,
  yearMonthOf,
} from '../fileHandlers/logStorageManager';
import {
  ExportFileWriteFailed,
  ExportLogReadFailed,
  type ExportServiceError,
} from './errors';

/**
 * ExportServiceErrorからユーザー向けメッセージを取得
 */
export const getExportErrorMessage = (error: ExportServiceError): string =>
  match(error)
    .with(
      { _tag: 'ExportLogReadFailed' },
      (e) => `保存済みのログを読めませんでした: ${e.message}`,
    )
    .with(
      { _tag: 'ExportFileWriteFailed' },
      (e) => `ファイル書き込みに失敗しました: ${e.path} (${e.message})`,
    )
    .exhaustive();

export interface ExportLogStoreOptions {
  startDate?: Date;
  endDate?: Date;
  outputBasePath?: string;
}

export interface ExportResult {
  exportedFiles: string[];
  totalLogLines: number;
}

const LOG_DATE_TIME = 'yyyy.MM.dd HH:mm:ss';

/**
 * 期間に入る行だけを、順番を変えずに返す。
 *
 * ワールド参加は「ID の行」と「名前の行」の 2 行で 1 つの出来事なので、間で期間が切れるときは ID の行に合わせる。
 * 日時の無い行は、期間に入るかを決められないので残す。
 */
const selectWithin = (
  lines: readonly string[],
  { from, to }: LogPeriod,
): readonly string[] => {
  // 行の日時は桁がそろっているので、文字の順がそのまま日時の順になる
  const first = from ? datefns.format(from, LOG_DATE_TIME) : '';
  const last = to ? datefns.format(to, LOG_DATE_TIME) : '9999';
  const isWithin = (line: string) => {
    const at = line.slice(0, LOG_DATE_TIME.length);
    return !/^\d{4}\.\d{2}\.\d{2} /.test(at) || (at >= first && at <= last);
  };

  let isWorldWithin: boolean | null = null;
  return lines.filter((line) => {
    if (line.includes('[Behaviour] Joining or Creating Room: ')) {
      return isWorldWithin ?? isWithin(line);
    }
    if (line.includes('[Behaviour] Joining wrld_')) {
      isWorldWithin = isWithin(line);
      return isWorldWithin;
    }
    return isWithin(line);
  });
};

/** 同じ出来事の行なら同じになる値。ログの種別の欄と、古い版の DB に無いことがあるプレイヤー ID は除く */
const identifyEvent = (line: string): string =>
  line
    .replace(/^(.{19}).*?\[Behaviour\] /, '$1 ')
    .replace(/ \(usr_[^)]+\)$/, '');

/** 保存済みの行に、DB にだけ残っている出来事の行を足す */
const mergeLines = (
  storedLines: readonly string[],
  records: readonly RecordLines[],
): readonly string[] => {
  const storedEvents = new Set(storedLines.map(identifyEvent));
  return [
    ...storedLines,
    ...records
      .filter(([line]) => !storedEvents.has(identifyEvent(line)))
      .flat(),
  ];
};

/** 書き出す行を月ごとに集める */
const collectLines = (
  period: LogPeriod,
): Effect.Effect<ReadonlyMap<string, readonly string[]>, ExportLogReadFailed> =>
  Effect.gen(function* () {
    const storedByMonth = yield* readAllStoredLines();
    const recordsByMonth = new Map<string, RecordLines[]>();
    for (const record of logRecordsToLines(
      yield* Effect.try({
        try: () => listLogRecords(period),
        catch: toError,
      }),
    )) {
      const yearMonth = yearMonthOf(record[0]);
      const monthRecords = recordsByMonth.get(yearMonth) ?? [];
      monthRecords.push(record);
      recordsByMonth.set(yearMonth, monthRecords);
    }

    const months = new Set([...storedByMonth.keys(), ...recordsByMonth.keys()]);
    return new Map(
      [...months]
        .toSorted()
        .map((yearMonth): [string, readonly string[]] => [
          yearMonth,
          mergeLines(
            selectWithin(storedByMonth.get(yearMonth) ?? [], period),
            recordsByMonth.get(yearMonth) ?? [],
          ),
        ])
        .filter(([, lines]) => lines.length > 0),
    );
  }).pipe(
    Effect.mapError(
      (error) => new ExportLogReadFailed({ message: error.message }),
    ),
  );

const writeFailed =
  (filePath: string) =>
  (error: unknown): ExportFileWriteFailed =>
    new ExportFileWriteFailed({
      path: filePath,
      message: toError(error).message,
    });

/** まだ無い書き出し先のフォルダを決める。同じ秒に続けて書き出しても、前の書き出しに混ざらない */
const findUnusedExportDir = (
  baseDir: string,
): Effect.Effect<string, ExportFileWriteFailed> =>
  Effect.gen(function* () {
    const name = `vrchat-albums-export_${datefns.format(new Date(), 'yyyy-MM-dd_HH-mm-ss')}`;
    let exportDir = path.join(baseDir, name);
    for (
      let n = 2;
      yield* pathExistsAsync(exportDir).pipe(
        Effect.mapError(writeFailed(exportDir)),
      );
      n++
    ) {
      exportDir = path.join(baseDir, `${name}_${n}`);
    }
    return exportDir;
  });

/** 月ごとのファイルを `dir` に書く。書いた場所を、`dir` からの相対パスで返す */
const writeMonths = (
  dir: string,
  linesByMonth: ReadonlyMap<string, readonly string[]>,
): Effect.Effect<string[], ExportFileWriteFailed> =>
  Effect.forEach(linesByMonth, ([yearMonth, lines]) =>
    Effect.gen(function* () {
      const relativePath = path.join(yearMonth, `logStore-${yearMonth}.txt`);
      const filePath = path.join(dir, relativePath);
      yield* Effect.tryPromise({
        try: () => fs.mkdir(path.dirname(filePath), { recursive: true }),
        catch: writeFailed(filePath),
      });
      yield* replaceFile(filePath, `${lines.join('\n')}\n`).pipe(
        Effect.mapError(writeFailed(filePath)),
      );
      return relativePath;
    }),
  );

/**
 * 保存済みのログを、取り込める形のフォルダに書き出す。
 *
 * 保存した行をそのまま写し、DB にだけ残っている出来事は行に戻して足す。DB だけから作ると、DB に入らない行
 * （アプリの終了や、読み取れなかった行）が欠ける。
 *
 * 途中で落ちた書き出しを完成したものと取り違えないよう、`.tmp` の付いたフォルダに書き、
 * すべて書けてから名前を付け替える。
 */
export const exportLogStore = (
  options: ExportLogStoreOptions,
): Effect.Effect<ExportResult, ExportServiceError> =>
  withLogSyncLock(() =>
    Effect.gen(function* () {
      const linesByMonth = yield* collectLines({
        from: options.startDate,
        to: options.endDate,
      });
      if (linesByMonth.size === 0) {
        return { exportedFiles: [], totalLogLines: 0 };
      }

      const exportDir = yield* findUnusedExportDir(
        options.outputBasePath ??
          path.join(getHost().info.paths.downloads, 'logStore'),
      );
      const partialDir = `${exportDir}.tmp`;
      const relativePaths = yield* writeMonths(partialDir, linesByMonth).pipe(
        Effect.tap(() =>
          renameWithRetry(partialDir, exportDir).pipe(
            Effect.mapError(writeFailed(exportDir)),
          ),
        ),
        Effect.tapError(() =>
          Effect.promise(() =>
            fs.rm(partialDir, { recursive: true, force: true }).catch(() => {}),
          ),
        ),
      );
      return {
        exportedFiles: relativePaths.map((relativePath) =>
          path.join(exportDir, relativePath),
        ),
        totalLogLines: [...linesByMonth.values()].reduce(
          (total, lines) => total + lines.length,
          0,
        ),
      };
    }),
  );
