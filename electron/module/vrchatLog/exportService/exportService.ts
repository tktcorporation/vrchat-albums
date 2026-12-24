import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../../lib/errorMapping';
import { getHost } from '../../../lib/host';
import { pathExistsAsync } from '../../../lib/pathExists';
import { pushAll } from '../../../lib/pushAll';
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
  extractWorldName,
  findWorldNameIndex,
  isWorldIdLine,
  toWorldNameLine,
} from '../parsers/worldJoinParser';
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

const EXPORT_DIR_PREFIX = 'vrchat-albums-export_';
/** 書き出しの途中のフォルダに付ける。付いたまま残ったものは、途中で落ちた書き出し */
const PARTIAL_EXPORT_SUFFIX = '.tmp';

/** 途中で落ちた書き出しのフォルダか、その中を指すパスかを調べる */
export const isInPartialExport = (targetPath: string): boolean =>
  path
    .resolve(targetPath)
    .split(path.sep)
    .some(
      (name) =>
        name.startsWith(EXPORT_DIR_PREFIX) &&
        name.endsWith(PARTIAL_EXPORT_SUFFIX),
    );

const LOG_DATE_TIME = 'yyyy.MM.dd HH:mm:ss';

const LOG_DATE_TIME_PATTERN = /^\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}:\d{2}/;

/** 行の日時が期間に入るかを調べる。日時の無い行では null を返す */
const createPeriodTest = ({ from, to }: LogPeriod) => {
  // 行の日時は桁がそろっているので、文字の順がそのまま日時の順になる
  const first = from ? datefns.format(from, LOG_DATE_TIME) : '';
  const last = to ? datefns.format(to, LOG_DATE_TIME) : '9999';
  return (line: string): boolean | null => {
    const [at] = LOG_DATE_TIME_PATTERN.exec(line) ?? [];
    return at === undefined ? null : at >= first && at <= last;
  };
};

/** 行の先頭の日時。文字の順がそのまま日時の順になる */
const dateTimeOf = (line: string): string =>
  line.slice(0, LOG_DATE_TIME.length);

/** 同じ出来事の行なら同じになる値。ログの種別の欄と、古い版の DB に無いことがあるプレイヤー ID は除く */
const identifyEvent = (line: string): string =>
  line
    .replace(/^(.{19}).*?\[Behaviour\] /, '$1 ')
    .replace(/\s+\(usr_[^)]+\)$/, '')
    .trimEnd();

interface StoredLine {
  yearMonth: string;
  line: string;
}

/**
 * ID の行を失って名前の行だけが残っているワールド参加の、ID の行を、名前の行の直前に戻す。
 *
 * 離れた所に足すと、残った名前の行が、その前にある別の参加（失敗して名前の行が出なかったもの）の組になる。
 */
const restoreLostIdLines = (
  storedLines: readonly StoredLine[],
  recordsByEvent: ReadonlyMap<string, RecordLines>,
): StoredLine[] => {
  const storedEvents = new Set(
    storedLines.map(({ line }) => identifyEvent(line)),
  );
  const lostRecords = new Map<string, RecordLines[]>();
  for (const [event, record] of recordsByEvent) {
    const name = record[1] === undefined ? null : extractWorldName(record[1]);
    if (name !== null && !storedEvents.has(event)) {
      lostRecords.set(name, [...(lostRecords.get(name) ?? []), record]);
    }
  }
  if (lostRecords.size === 0) {
    return [...storedLines];
  }

  const restored: StoredLine[] = [];
  let lastIdAt = '';
  /** 直前の ID の行の、DB にある名前。その名前の行が出たら null に戻す */
  let expectedName: string | null = null;
  for (const { yearMonth, line } of storedLines) {
    if (isWorldIdLine(line)) {
      lastIdAt = dateTimeOf(line);
      const [, nameLine] = recordsByEvent.get(identifyEvent(line)) ?? [];
      expectedName = nameLine === undefined ? null : extractWorldName(nameLine);
    }
    const name = extractWorldName(line);
    if (name !== null && name === expectedName) {
      expectedName = null;
    } else if (name !== null) {
      const candidates = lostRecords.get(name) ?? [];
      const found = candidates.findLastIndex(
        ([idLine]) =>
          dateTimeOf(idLine) >= lastIdAt &&
          dateTimeOf(idLine) <= dateTimeOf(line),
      );
      if (found !== -1) {
        const [[idLine]] = candidates.splice(found, 1);
        restored.push({ yearMonth: yearMonthOf(idLine), line: idLine });
        lastIdAt = dateTimeOf(idLine);
      }
    }
    restored.push({ yearMonth, line });
  }
  return restored;
};

/**
 * 保存済みの行と DB の出来事を合わせて、書き出す行を月ごとに返す。
 *
 * ワールド参加は「ID の行」と「名前の行」の 2 行で 1 つの出来事で、取り込む側は、月ごとに分けた行の中で、
 * ID の行の近くにある名前の行と組にする。保存済みの 2 行が、同じ月に正しい組でそろっていなければ、
 * ID の行の直後に名前の行を足す。ログの抜けや、2 つ同時に動いた VRChat の行の混ざりで組がずれることがあるので、
 * 名前は DB の方を使う。
 *
 * @param savedLines 保存済みのすべての行。月の順に並べる
 * @param records 期間に入る、DB の出来事
 */
const mergeLines = (
  savedLines: readonly StoredLine[],
  records: readonly RecordLines[],
  period: LogPeriod,
): ReadonlyMap<string, readonly string[]> => {
  const isWithin = createPeriodTest(period);
  const recordsByEvent = new Map(
    records.map((record) => [identifyEvent(record[0]), record]),
  );
  const storedLines = restoreLostIdLines(savedLines, recordsByEvent);
  // 日時の無い行は、直前の行の続きとみなす
  let isPreviousWithin = period.from === undefined;
  const selected = storedLines
    .map((stored, index) => ({ ...stored, index }))
    .filter(({ line }) => {
      isPreviousWithin = isWithin(line) ?? isPreviousWithin;
      return isPreviousWithin;
    });

  const storedEvents = new Set(selected.map(({ line }) => identifyEvent(line)));
  const unstoredRecords = [...recordsByEvent]
    .filter(([event]) => !storedEvents.has(event))
    .map(([, record]) => record);
  const linesByMonth = new Map<string, string[]>();
  const addLines = (yearMonth: string, lines: readonly string[]) => {
    const monthLines = linesByMonth.get(yearMonth) ?? [];
    pushAll(monthLines, lines);
    linesByMonth.set(yearMonth, monthLines);
  };

  const lines = storedLines.map(({ line }) => line);
  /** 正しい組が無い ID の行の位置から、直後に足す名前の行を引く */
  const addedNameLines = new Map<number, string>();
  for (const { yearMonth, line, index } of selected) {
    if (!isWorldIdLine(line)) {
      continue;
    }
    const nameIndex = findWorldNameIndex(lines, index);
    const storedName =
      nameIndex === null ? null : extractWorldName(lines[nameIndex]);
    const [, recordNameLine] = recordsByEvent.get(identifyEvent(line)) ?? [];
    const name = recordNameLine ? extractWorldName(recordNameLine) : storedName;
    const isPaired =
      nameIndex !== null &&
      storedName === name &&
      storedLines[nameIndex].yearMonth === yearMonth &&
      isWithin(lines[nameIndex]) !== false;
    if (!isPaired && name !== null) {
      addedNameLines.set(index, toWorldNameLine(line, name));
    }
  }

  for (const { yearMonth, line, index } of selected) {
    const addedNameLine = addedNameLines.get(index);
    addLines(yearMonth, addedNameLine ? [line, addedNameLine] : [line]);
  }
  for (const record of unstoredRecords) {
    addLines(yearMonthOf(record[0]), record);
  }
  return linesByMonth;
};

/** 書き出す行を月ごとに集める */
const collectLines = (
  period: LogPeriod,
): Effect.Effect<ReadonlyMap<string, readonly string[]>, ExportLogReadFailed> =>
  Effect.gen(function* () {
    const storedLines = yield* readAllStoredLines();
    const records = yield* Effect.try({
      try: () => listLogRecords(period),
      catch: toError,
    });
    return mergeLines(storedLines, logRecordsToLines(records), period);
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
    const name = `${EXPORT_DIR_PREFIX}${datefns.format(new Date(), 'yyyy-MM-dd_HH-mm-ss')}`;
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
      const partialDir = `${exportDir}${PARTIAL_EXPORT_SUFFIX}`;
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
