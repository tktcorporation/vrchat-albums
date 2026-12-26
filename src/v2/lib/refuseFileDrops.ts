/**
 * ファイルを受け取らない場所では、落とせないことをポインターの形で示す。
 *
 * 止めないと、アプリからつかんだ写真を画面の上で離したときも、落とせるように見える。
 * 受け取る場所（設定の取り込みなど）は、自分で dragover の既定の動作を止めている。
 */
export const refuseFileDrops = (): void => {
  window.addEventListener('dragover', (event) => {
    if (
      !event.defaultPrevented &&
      event.dataTransfer?.types.includes('Files')
    ) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'none';
    }
  });
};
