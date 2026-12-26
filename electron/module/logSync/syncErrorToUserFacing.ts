import { match } from 'ts-pattern';

import { mapToUnknownError, toUserFacing } from '../../lib/errorMapping';
import {
  ERROR_CATEGORIES,
  ERROR_CODES,
  type UserFacingError,
} from '../../lib/errors';
import type { SyncLogsError } from './service';

const mapDirNotFound = toUserFacing({
  code: ERROR_CODES.VRCHAT_DIRECTORY_SETUP_REQUIRED,
  category: ERROR_CATEGORIES.SETUP_REQUIRED,
  userMessage:
    'VRChatのログのフォルダが見つかりません。設定でフォルダの場所を確認してください。VRChatをまだ起動していなければ、一度起動してからもう一度お試しください。',
});
const mapFilesNotFound = toUserFacing({
  code: ERROR_CODES.FILE_NOT_FOUND,
  category: ERROR_CATEGORIES.FILE_NOT_FOUND,
  userMessage:
    'VRChatのログが見つかりません。VRChatを一度起動するか、設定でログのフォルダの場所を確認してください。',
});
const mapNotStored = toUserFacing({
  code: ERROR_CODES.LOG_STORE_WRITE_FAILED,
  userMessage:
    '新しいログを保存できませんでした。ディスクの空き容量と、ログのフォルダの書き込み権限を確認してください。',
});
const mapUnknown = mapToUnknownError('ログ同期中にエラーが発生しました。');

/** ログ同期の失敗を、画面に出すエラーに変える */
export const syncErrorToUserFacing = (error: SyncLogsError): UserFacingError =>
  match(error)
    .with({ code: 'LOG_FILE_DIR_NOT_FOUND' }, mapDirNotFound)
    .with({ code: 'LOG_FILES_NOT_FOUND' }, mapFilesNotFound)
    .with({ code: 'LOG_STORE_WRITE_FAILED' }, mapNotStored)
    .otherwise(mapUnknown);
