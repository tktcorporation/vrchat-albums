import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { logger } from '../../lib/logger';
import type { InitProgressRun } from '../initProgress/emitter';
import type { InitProgressDetails } from '../initProgress/schema';
import * as vrchatLogService from '../vrchatLog/service';
import type { VRChatPhotoPathModel } from '../vrchatPhoto/model/vrchatPhotoPath.model';
import * as vrchatPhotoService from '../vrchatPhoto/vrchatPhoto.service';
import type { PhotoIndexProgress } from '../vrchatPhoto/vrchatPhoto.service';
import * as metadataService from '../vrchatPhotoMetadata/service';
import type { LogSyncLock } from './lock';
import { logStep } from './logStep';
import { LOG_SYNC_MODE, type LogSyncMode } from './mode';

/**
 * photo_index ステージの進捗の配分（%）。フォルダ一覧の探索・フォルダの走査（ダイジェスト比較と mtime 確認）・
 * 新規写真の登録の順に割り当てる。差分起動では新規写真が少なく探索と走査がステージの大半を占めるが、
 * 初回起動では全写真の画像サイズ読み取りと DB 登録の方が重いため、登録に多く割り当てる。
 * 探索は 1 フォルダあたり readdir 1 回で、走査（ダイジェスト計算と stat）より軽いため、走査より少なく割り当てる。
 */
const PHOTO_INDEX_LIST_SHARE_PERCENT = 10;
const PHOTO_INDEX_SCAN_SHARE_PERCENT = 20;
const PHOTO_INDEX_REGISTER_SHARE_PERCENT =
  100 - PHOTO_INDEX_LIST_SHARE_PERCENT - PHOTO_INDEX_SCAN_SHARE_PERCENT;

/**
 * createVRChatPhotoPathIndex の進捗を photo_index ステージの進捗へ変換して送る関数を作る。
 *
 * 探索と走査はフォルダ 1 つごとに通知されるため、写真フォルダが数千あると同じ割合のイベントが
 * 数千回送られる。そこで探索と走査は、送る割合（整数に丸めた値）が変わったときと段階が切り替わったとき、
 * 走査の最後のフォルダのときだけ送る。登録はバッチ単位で回数が少なく、撮影月の表示を毎回更新したいので間引かない。
 */
const createPhotoIndexProgressReporter = (progress: InitProgressRun) => {
  let lastSent: { phase: PhotoIndexProgress['phase']; percent: number } | null =
    null;
  const send = (
    phase: PhotoIndexProgress['phase'],
    percent: number,
    details: InitProgressDetails | undefined,
    force: boolean,
  ) => {
    const rounded = Math.round(percent);
    if (
      !force &&
      lastSent !== null &&
      lastSent.phase === phase &&
      lastSent.percent === rounded
    ) {
      return;
    }
    lastSent = { phase, percent: rounded };
    progress.stage('photo_index', percent, details);
  };

  return (photoProgress: PhotoIndexProgress): void => {
    match(photoProgress)
      .with(
        { phase: 'list' },
        ({ dirsListed, dirCount, topLevelListed, topLevelTotal }) => {
          // 探索中はフォルダの総数がまだ分からず、正直な件数を出せないので件数は送らない
          const dirsDone =
            dirsListed +
            (topLevelTotal > 0 ? topLevelListed / topLevelTotal : 0);
          send(
            'list',
            dirCount > 0
              ? (dirsDone / dirCount) * PHOTO_INDEX_LIST_SHARE_PERCENT
              : PHOTO_INDEX_LIST_SHARE_PERCENT,
            undefined,
            false,
          );
        },
      )
      .with({ phase: 'scan' }, ({ foldersScanned, totalFolders }) => {
        send(
          'scan',
          PHOTO_INDEX_LIST_SHARE_PERCENT +
            (totalFolders > 0 ? foldersScanned / totalFolders : 1) *
              PHOTO_INDEX_SCAN_SHARE_PERCENT,
          // フォルダが 1 つも無ければ件数を送らない。「0 / 0 フォルダ」と表示しても伝わる情報が無いため
          totalFolders > 0
            ? { current: foldersScanned, total: totalFolders, unit: 'folders' }
            : undefined,
          foldersScanned === totalFolders,
        );
      })
      .with({ phase: 'register' }, ({ handled, total, currentMonth }) => {
        send(
          'register',
          PHOTO_INDEX_LIST_SHARE_PERCENT +
            PHOTO_INDEX_SCAN_SHARE_PERCENT +
            (total > 0 ? handled / total : 1) *
              PHOTO_INDEX_REGISTER_SHARE_PERCENT,
          {
            current: handled,
            total,
            unit: 'photos',
            ...(currentMonth === undefined
              ? {}
              : { currentItem: currentMonth }),
          },
          true,
        );
        // バッチを登録するたびに月別グラフを伸ばす（送信は stats 側で間引かれる）
        progress.dbUpdated({ logsChanged: false });
      })
      .exhaustive();
  };
};

/**
 * 写真に埋め込まれた情報を DB に登録する。失敗しても、写真とログの登録は済んでいるので同期は続ける。
 */
const registerPhotoMetadata = (
  photoPaths: string[],
  progress: InitProgressRun,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const reportProcessed = (processed: number, total: number) => {
      progress.stage(
        'photo_metadata',
        total > 0 ? (processed / total) * 100 : 100,
        { current: processed, total, unit: 'photos' },
      );
    };
    reportProcessed(0, photoPaths.length);
    const result = yield* Effect.result(
      metadataService.extractAndSaveMetadataBatch(photoPaths, {
        onProgress: reportProcessed,
      }),
    );
    // DB エラーで途中終了した場合も、このステージの処理は終わっているので完了にする
    reportProcessed(photoPaths.length, photoPaths.length);
    if (result._tag === 'Success') {
      logger.info(`Photo metadata extracted: ${result.success} new records`);
    } else {
      // MetadataDbError は予期しないエラーなので error レベル（Sentry送信）
      logger.error({
        message: `Photo metadata DB error: ${result.failure.message}`,
        stack: result.failure,
      });
    }
  });

/**
 * 写真と、写真に埋め込まれた情報と、写真のファイル名から分かるワールド参加を DB に登録する。
 * 差分の同期では、新しい写真を探すのは前の同期から変わったフォルダだけ。ファイル名からの取り込みは、いつも全件を対象にする。
 * ログ同期の 1 段階なので、排他を取った処理だけが呼べる。
 *
 * @returns 新しく登録した写真
 */
export const registerPhotos = (
  _lock: LogSyncLock,
  mode: LogSyncMode,
  progress: InitProgressRun,
): Effect.Effect<VRChatPhotoPathModel[]> =>
  Effect.gen(function* () {
    progress.stage('photo_index', 0);
    const { createdModels, worldJoinPhotoPaths } = yield* logStep(
      'photo index creation',
      Effect.promise(() =>
        vrchatPhotoService.createVRChatPhotoPathIndex(
          mode === LOG_SYNC_MODE.INCREMENTAL,
          createPhotoIndexProgressReporter(progress),
        ),
      ),
    );
    progress.stage('photo_index', 100);

    if (createdModels.length > 0) {
      yield* logStep(
        `metadata extraction of ${createdModels.length} photos`,
        registerPhotoMetadata(
          createdModels.map((photo) => photo.photoPath),
          progress,
        ),
      );
    }

    progress.stage('photo_log_import', 0);
    // 写真フォルダを辿り直さず、写真インデックス作成の探索で集めたパスを使う
    yield* logStep(
      'world join import from photo names',
      Effect.promise(() =>
        vrchatLogService.registerWorldJoinsFromPhotoPaths({
          photoPaths: worldJoinPhotoPaths,
        }),
      ),
    );
    progress.stage('photo_log_import', 100);

    return createdModels;
  });
