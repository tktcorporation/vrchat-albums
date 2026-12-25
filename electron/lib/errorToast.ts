import type { EventEmitter } from 'node:events';

import type { UserFacingError } from './errors';

/** エラーを、画面の右下の知らせで伝える */
export const emitErrorToast = (
  eventEmitter: EventEmitter,
  error: UserFacingError,
): void => {
  // 種類の分からないエラーは、文だけを送る
  eventEmitter.emit(
    'toast',
    error.code && error.category
      ? {
          message: error.message,
          errorInfo: {
            code: error.code,
            category: error.category,
            userMessage: error.userMessage ?? error.message,
          },
        }
      : error.message,
  );
};
