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
import { parseLogDateTime } from '../parsers/baseParser';
import {
  extractWorldName,
  findWorldNameIndex,
  isWorldIdLine,
  toWorldNameLine,
  WORLD_NAME_SEARCH_LIMIT,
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

/** 行の先頭の日時（ミリ秒）。日時の無い行では NaN を返す */
const timeOf = (line: string): number => {
  const [at] = LOG_DATE_TIME_PATTERN.exec(line) ?? [];
  if (at === undefined) {
    return Number.NaN;
  }
  const [date, time] = at.split(' ');
  return parseLogDateTime(date, time).getTime();
};

/**
 * 離れた所にある名前の行を、参加と組とみなす時間の差の上限。名前の行は、ふつう ID の行のすぐ後に出る。
 * 上限が無いと、DB に無い参加や、PC の時刻帯を変えて日時がずれた参加の名前の行を、古い参加のものにしてしまう
 */
const NAME_LINE_DELAY_LIMIT_MS = 5 * 60 * 1000;

const isNameDelay = (delay: number): boolean =>
  delay >= 0 && delay <= NAME_LINE_DELAY_LIMIT_MS;

/** 同じ出来事の行なら同じになる値。ログの種別の欄と、古い版の DB に無いことがあるプレイヤー ID は除く */
const identifyEvent = (line: string): string =>
  line
    .replace(/^(.{19}).*?\[Behaviour\] /, '$1 ')
    .replace(/\s+\(usr_[^)]+\)$/, '')
    .trimEnd();

/** DB にあるワールド参加 */
interface WorldJoin {
  idLine: string;
  name: string;
  at: number;
  /** 保存済みの ID の行の位置。行を失っていれば null */
  idIndex: number | null;
}

const groupBy = <T, K>(
  items: readonly T[],
  keyOf: (item: T) => K,
): Map<K, T[]> => {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item)) ?? [];
    group.push(item);
    groups.set(keyOf(item), group);
  }
  return groups;
};

interface StoredLine {
  yearMonth: string;
  line: string;
}

/**
 * DB の最後の出来事より後にある参加の、名前の行の位置を返す。
 *
 * DB に無くても、失敗した参加とは限らず、まだ読み込んでいないだけのことがある。その名前の行は、ほかの参加に渡さない。
 */
const findUnreadNameIndexes = (
  lines: readonly string[],
  lastRecordedAt: number,
): ReadonlySet<number> => {
  const nameIndexes = new Set<number>();
  for (const [idIndex, line] of lines.entries()) {
    const nameIndex =
      isWorldIdLine(line) && timeOf(line) > lastRecordedAt
        ? findWorldNameIndex(lines, idIndex)
        : null;
    if (
      nameIndex !== null &&
      isNameDelay(timeOf(lines[nameIndex]) - timeOf(line))
    ) {
      nameIndexes.add(nameIndex);
    }
  }
  return nameIndexes;
};

/**
 * DB にあるワールド参加ごとに、その名前の行がどれかを決める。
 *
 * 2 つ同時に動いた VRChat の行が混ざったり、行の一部を失ったりしていると、近くにある名前の行が自分のものとは限らない。
 * 確かなものから順に、1 つの行を 1 つの参加にだけ割り当てる。
 *
 * @param worldJoins DB にあるワールド参加。ID の行が保存済みなら、その位置を持つ
 * @param lastRecordedAt DB にある最後の出来事の日時
 * @returns 名前の行の位置から、参加を引く
 */
const assignNameLines = (
  lines: readonly string[],
  worldJoins: readonly WorldJoin[],
  lastRecordedAt: number,
): Map<number, WorldJoin> => {
  const owners = new Map<number, WorldJoin>();
  const stored = worldJoins.filter(({ idIndex }) => idIndex !== null);

  // 1. ID の行の次にある、同じ名前の行
  const unassigned = stored.filter((join) => {
    const nameIndex = findWorldNameIndex(lines, join.idIndex ?? 0);
    if (
      nameIndex === null ||
      extractWorldName(lines[nameIndex]) !== join.name
    ) {
      return true;
    }
    owners.set(nameIndex, join);
    return false;
  });

  // 2. 別の VRChat の行を挟んだ先にある、同じ名前の行
  for (const join of unassigned) {
    const start = (join.idIndex ?? 0) + 1;
    const nameIndex = lines
      .slice(start, start + WORLD_NAME_SEARCH_LIMIT)
      .findIndex(
        (line, offset) =>
          !owners.has(start + offset) &&
          extractWorldName(line) === join.name &&
          isNameDelay(timeOf(line) - join.at),
      );
    if (nameIndex !== -1) {
      owners.set(start + nameIndex, join);
    }
  }

  // 3. ID の行を失った参加と、残っている名前の行。日時の順に見て、直前の参加と組にする
  const lostByName = groupBy(
    worldJoins.filter(({ idIndex }) => idIndex === null),
    ({ name }) => name,
  );
  const unreadNameIndexes = findUnreadNameIndexes(lines, lastRecordedAt);
  const nameLines = [...lines.entries()].flatMap(([index, line]) => {
    const name = extractWorldName(line);
    return name !== null &&
      lostByName.has(name) &&
      !owners.has(index) &&
      !unreadNameIndexes.has(index) &&
      !Number.isNaN(timeOf(line))
      ? [{ index, name, at: timeOf(line) }]
      : [];
  });
  const nameLinesByName = groupBy(nameLines, ({ name }) => name);
  for (const [name, joins] of lostByName) {
    const waiting = joins.toSorted((x, y) => x.at - y.at);
    const passed: WorldJoin[] = [];
    let next = 0;
    for (const { index, at } of (nameLinesByName.get(name) ?? []).toSorted(
      (x, y) => x.at - y.at,
    )) {
      while (next < waiting.length && waiting[next].at <= at) {
        passed.push(waiting[next]);
        next++;
      }
      const join = passed.at(-1);
      if (join && isNameDelay(at - join.at)) {
        owners.set(index, join);
        passed.pop();
      }
    }
  }
  return owners;
};

/**
 * 保存済みの行と DB の出来事を合わせて、書き出す行を月ごとに返す。
 *
 * ワールド参加は「ID の行」と「名前の行」の 2 行で 1 つの出来事で、取り込む側は、月ごとに分けた行の中で、
 * ID の行の次にある名前の行と組にする。そこで、DB にある参加は、ID の行の直後に、その名前の行を並べて書く。
 * 同じ月と期間に名前の行が無ければ、DB の名前の行を足す。名前の行だけが残っていれば、その直前に ID の行を戻す。
 *
 * @param storedLines 保存済みのすべての行。月の順に並べる
 * @param records DB のすべての出来事
 */
const mergeLines = (
  storedLines: readonly StoredLine[],
  records: readonly RecordLines[],
  period: LogPeriod,
): ReadonlyMap<string, readonly string[]> => {
  const isWithin = createPeriodTest(period);
  const lines = storedLines.map(({ line }) => line);
  // 日時の無い行は、直前の行の続きとみなす
  let isPreviousWithin = period.from === undefined;
  const isSelected = lines.map((line) => {
    isPreviousWithin = isWithin(line) ?? isPreviousWithin;
    return isPreviousWithin;
  });
  const linesByMonth = new Map<string, string[]>();
  const addLines = (yearMonth: string, added: readonly string[]) => {
    const monthLines = linesByMonth.get(yearMonth) ?? [];
    pushAll(monthLines, added);
    linesByMonth.set(yearMonth, monthLines);
  };
  /** 月ごとの、最後に書いた参加の 2 行の終わりの位置 */
  const joinEnds = new Map<string, number>();
  const addJoin = (
    yearMonth: string,
    idLine: string,
    ...rest: readonly string[]
  ) => {
    addLines(yearMonth, [idLine, ...rest]);
    joinEnds.set(yearMonth, linesByMonth.get(yearMonth)?.length ?? 0);
  };
  /**
   * ID の行が別の月か期間の外にある名前の行。失敗した参加の組にならないよう、そろった参加の 2 行の直後に書く。
   * その月に参加が無ければ、月の先頭に書く
   */
  const detachedLines = new Map<string, string[]>();

  /** 同じ行が 2 回保存されていれば、取り込む側が残す、先の方の位置 */
  const storedIndexes = new Map<string, number>();
  for (const [index, line] of lines.entries()) {
    const event = identifyEvent(line);
    if (!storedIndexes.has(event)) {
      storedIndexes.set(event, index);
    }
  }
  const recordsByEvent = new Map(
    records.map((record) => [identifyEvent(record[0]), record]),
  );
  const worldJoins = [...recordsByEvent].flatMap(
    ([event, [idLine, nameLine]]): WorldJoin[] => {
      const name = nameLine === undefined ? null : extractWorldName(nameLine);
      return name === null
        ? []
        : [
            {
              idLine,
              name,
              at: timeOf(idLine),
              idIndex: storedIndexes.get(event) ?? null,
            },
          ];
    },
  );
  const lastRecordedAt = records.reduce(
    (last, [line]) => Math.max(last, timeOf(line)),
    Number.NEGATIVE_INFINITY,
  );
  const owners = assignNameLines(lines, worldJoins, lastRecordedAt);
  const joinsByIdIndex = new Map(
    worldJoins.map((join) => [join.idIndex, join]),
  );
  /** 参加と同じ月・同じ期間にあって、ID の行の直後に並べる、名前の行の位置 */
  const nameIndexes = new Map<WorldJoin, number>();
  for (const [nameIndex, join] of owners) {
    if (
      isSelected[nameIndex] &&
      isWithin(join.idLine) === true &&
      storedLines[nameIndex].yearMonth === yearMonthOf(join.idLine)
    ) {
      nameIndexes.set(join, nameIndex);
    }
  }

  /** 残っていた名前の行の直前に戻した、ID の行 */
  const restoredIdLines = new Set<string>();
  for (const [index, { yearMonth, line }] of storedLines.entries()) {
    if (!isSelected[index]) {
      continue;
    }
    const join = joinsByIdIndex.get(index);
    const owner = owners.get(index);
    if (join) {
      const nameIndex = nameIndexes.get(join);
      addJoin(
        yearMonth,
        line,
        nameIndex === undefined
          ? toWorldNameLine(line, join.name)
          : lines[nameIndex],
      );
    } else if (owner && !nameIndexes.has(owner)) {
      detachedLines.set(yearMonth, [
        ...(detachedLines.get(yearMonth) ?? []),
        line,
      ]);
    } else if (owner) {
      if (owner.idIndex === null) {
        addJoin(yearMonth, owner.idLine, line);
        restoredIdLines.add(owner.idLine);
      }
    } else {
      addLines(yearMonth, [line]);
      const nameIndex = isWorldIdLine(line)
        ? findWorldNameIndex(lines, index)
        : null;
      // 名前の行が別の月か期間の外にあり、取り込む側では組にできない、DB に無い参加
      if (
        nameIndex !== null &&
        !owners.has(nameIndex) &&
        (!isSelected[nameIndex] ||
          storedLines[nameIndex].yearMonth !== yearMonth)
      ) {
        addLines(yearMonth, [
          toWorldNameLine(line, extractWorldName(lines[nameIndex]) ?? ''),
        ]);
      }
    }
  }

  for (const [event, record] of recordsByEvent) {
    if (
      !storedIndexes.has(event) &&
      !restoredIdLines.has(record[0]) &&
      isWithin(record[0]) === true
    ) {
      const [idLine, ...rest] = record;
      if (rest.length > 0) {
        addJoin(yearMonthOf(idLine), idLine, ...rest);
      } else {
        addLines(yearMonthOf(idLine), record);
      }
    }
  }
  for (const [yearMonth, detached] of detachedLines) {
    const monthLines = linesByMonth.get(yearMonth) ?? [];
    linesByMonth.set(
      yearMonth,
      monthLines.toSpliced(joinEnds.get(yearMonth) ?? 0, 0, ...detached),
    );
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
      try: () => listLogRecords({}),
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
