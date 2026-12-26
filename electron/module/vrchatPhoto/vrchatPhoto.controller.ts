import { Cause, Effect, Exit, Option, Result } from 'effect';
import z from 'zod';

import { THUMBNAIL_WIDTH } from '../../constants/thumbnail';
import { canReadDirectory } from '../../lib/canReadDirectory';
import { runEffect } from '../../lib/effectTRPC';
import { toUserFacing } from '../../lib/errorMapping';
import { logger } from './../../lib/logger';
import { eventEmitter, procedure, router as trpcRouter } from './../../trpc';
import * as utilsService from './../electronUtil/service';
import * as vrchatPhotoService from './../vrchatPhoto/vrchatPhoto.service';
import { VRChatPhotoDirPathSchema } from './valueObjects';

/**
 * index 済みの写真ファイルのpath一覧を取得する
 * ページネーション対応でメモリ使用量を抑える
 */
const getVRChatLogFilePathModelList = async (query?: {
  gtPhotoTakenAt?: Date;
  ltPhotoTakenAt?: Date;
  orderByPhotoTakenAt: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}) => {
  const vrchatPhotoPathList =
    await vrchatPhotoService.getVRChatPhotoPathList(query);
  return vrchatPhotoPathList.map((photoPathModel) => ({
    id: photoPathModel.id,
    photoPath: photoPathModel.photoPath,
    width: photoPathModel.width,
    height: photoPathModel.height,
    photoTakenAt: photoPathModel.photoTakenAt,
  }));
};

/**
 * 写真を画面に渡せる形（data URL）で読む。
 * ファイルが無いなど想定内の失敗は `error` に入れて返し、画面側で代わりの表示を選べるようにする。
 */
const readPhotoAsDataUrl = async (params: {
  photoPath: string;
  width?: number;
}): Promise<{ data: string | null; error: string | null }> => {
  const exit = await Effect.runPromiseExit(
    vrchatPhotoService.getVRChatPhotoItemData(params),
  );
  if (Exit.isSuccess(exit)) {
    return { data: exit.value, error: null };
  }
  const failure = Cause.findErrorOption(exit.cause);
  if (Option.isSome(failure)) {
    return { data: null, error: failure.value };
  }
  const defect = Result.getSuccess(Cause.findDefect(exit.cause));
  if (Option.isSome(defect)) {
    throw defect.value;
  }
  return { data: null, error: 'unknown_error' };
};

const setVRChatPhotoDirPathByDialog = async (): Promise<'ok' | 'canceled'> => {
  const exit = await Effect.runPromiseExit(
    utilsService
      .openElectronDialog(['openDirectory'])
      .pipe(Effect.map((paths) => paths[0])),
  );
  if (Exit.isSuccess(exit)) {
    vrchatPhotoService.setVRChatPhotoDirPathToSettingStore(
      VRChatPhotoDirPathSchema.parse(exit.value),
    );
    return 'ok';
  }
  // canceled
  return 'canceled';
};

export const vrchatPhotoRouter = () =>
  trpcRouter({
    getVRChatPhotoDirPath: procedure.query(() => {
      return vrchatPhotoService.getVRChatPhotoDirPath();
    }),
    setVRChatPhotoDirPathToSettingStore: procedure.mutation(async () => {
      const dialogResult = await setVRChatPhotoDirPathByDialog();
      if (dialogResult === 'ok') {
        eventEmitter.emit('toast', 'VRChatの写真の保存先を設定しました');
        return true;
      }
      eventEmitter.emit('toast', 'canceled');
      return false;
    }),
    setVRChatPhotoDirPathDirectly: procedure
      .input(z.string().min(1, 'パスを入力してください'))
      .mutation(async ({ input: photoPath }) => {
        if (!(await canReadDirectory(photoPath))) {
          return false;
        }
        vrchatPhotoService.setVRChatPhotoDirPathToSettingStore(
          VRChatPhotoDirPathSchema.parse(photoPath),
        );
        eventEmitter.emit('toast', 'VRChatの写真の保存先を設定しました');
        return true;
      }),
    getVrchatPhotoPathModelList: procedure
      .input(
        z
          .object({
            gtPhotoTakenAt: z.date().optional(),
            ltPhotoTakenAt: z.date().optional(),
            orderByPhotoTakenAt: z.enum(['asc', 'desc']),
            limit: z.number().int().positive().max(5000).optional(),
            offset: z.number().int().nonnegative().optional(),
          })
          .optional(),
      )
      .query(async (ctx) => {
        return getVRChatLogFilePathModelList(ctx.input);
      }),
    /** 一覧のサムネイル 1 枚 */
    getVRChatPhotoItemData: procedure
      .input(z.string())
      .query((ctx) =>
        readPhotoAsDataUrl({ photoPath: ctx.input, width: THUMBNAIL_WIDTH }),
      ),
    /** ビューアで見る、元の大きさの写真 1 枚 */
    getVRChatPhotoOriginal: procedure
      .input(z.string())
      .query((ctx) => readPhotoAsDataUrl({ photoPath: ctx.input })),
    getVRChatPhotoFileSize: procedure
      .input(z.string())
      .query((ctx) => vrchatPhotoService.getVRChatPhotoFileSize(ctx.input)),
    /** 写真をゴミ箱へ移す */
    trashVRChatPhoto: procedure
      .input(z.object({ id: z.string(), photoPath: z.string() }))
      .mutation((ctx) =>
        runEffect(
          vrchatPhotoService.trashVRChatPhoto(ctx.input).pipe(
            Effect.mapError(
              toUserFacing({
                userMessage: '写真をゴミ箱に移せませんでした。',
              }),
            ),
          ),
        ),
      ),
    /** アプリの外へドラッグで渡す写真を預ける。渡し始めるのは `window.Main.startPhotoDrag` */
    holdForDrag: procedure
      .input(z.array(z.string()).nonempty())
      .mutation((ctx) => vrchatPhotoService.holdPhotosForDrag(ctx.input)),
    validateVRChatPhotoPath: procedure
      .input(z.string())
      .mutation(async (ctx) => {
        const result = await vrchatPhotoService.validateVRChatPhotoPathModel({
          fullpath: ctx.input,
        });
        logger.debug('validateVRChatPhotoPath', ctx.input, result);
        return {
          result,
        };
      }),
    /**
     * 軽量メタデータのみ取得（初回クエリ用）
     * photoPath を含まないことでメモリ使用量を大幅に削減
     */
    getVrchatPhotoMetadataList: procedure
      .input(
        z
          .object({
            gtPhotoTakenAt: z.date().optional(),
            ltPhotoTakenAt: z.date().optional(),
            orderByPhotoTakenAt: z.enum(['asc', 'desc']),
          })
          .optional(),
      )
      .query(async (ctx) => {
        const result = await vrchatPhotoService.getVRChatPhotoMetadataList(
          ctx.input,
        );
        return result;
      }),
    /**
     * 指定されたIDの写真パスをオンデマンドでバッチ取得
     * 表示に必要な範囲のみ取得
     */
    getVrchatPhotoPathsByIds: procedure
      .input(
        z.object({
          ids: z.array(z.string()).max(500), // バッチサイズ制限
        }),
      )
      .query(async (ctx) => {
        const pathMap = await vrchatPhotoService.getVRChatPhotoPathsByIds(
          ctx.input.ids,
        );
        // Map を配列に変換（tRPC での転送用）
        return [...pathMap.entries()].map(([id, photoPath]) => ({
          id,
          photoPath,
        }));
      }),
    /**
     * サムネイルをまとめて読む。無いものは作る
     *
     * @returns 成功したサムネイルと失敗情報を含む構造化された結果
     */
    getBatchThumbnails: procedure
      .input(
        z.object({
          photoPaths: z.array(z.string()).max(50), // バッチサイズ制限
          width: z.number().int().positive().max(512).optional(),
        }),
      )
      .query(async (ctx) => {
        const result = await vrchatPhotoService.getBatchThumbnails(
          ctx.input.photoPaths,
          ctx.input.width,
        );
        // Map を配列に変換（tRPC での転送用）
        return {
          success: [...result.success.entries()].map(([photoPath, data]) => ({
            photoPath,
            data,
          })),
          failed: result.failed,
        };
      }),
  });
