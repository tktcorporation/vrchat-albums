import { VRChatPhotoPathObjectSchema } from '../../../lib/pathObject';
import { createVRChatWorldJoinLogFromPhoto } from '../../vrchatWorldJoinLogFromPhoto/service';
import type { VRChatWorldJoinLogFromPhoto } from '../../vrchatWorldJoinLogFromPhoto/vrchatWorldJoinLogFromPhoto.model';
import type { WorldId } from '../type';

/**
 * 写真のファイル名からのワールド参加の登録。
 * 旧アプリと、このアプリのワールド参加画像の生成（`worldJoinImage`）は、入ったワールドの ID と参加した日時を
 * ファイル名に入れた画像を、写真のフォルダに置く。VRChat のログが残っていない参加も、これで分かる
 */

/**
 * 写真のパスから、ワールド参加を読み取る
 * ファイル名のパターン:
 * VRChat_YYYY-MM-DD_HH-mm-ss.SSS_wrld_xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.ext
 * このパターンに合わないパスは捨てる
 */
const parsePhotoPaths = (
  photoPaths: readonly string[],
): VRChatWorldJoinLogFromPhoto[] =>
  photoPaths
    .map((filePath) => {
      const photoInfo =
        VRChatPhotoPathObjectSchema.parse(filePath).extractPhotoInfo();
      if (!photoInfo) {
        return null;
      }
      return {
        joinDate: photoInfo.joinDate,
        worldId: photoInfo.worldId as WorldId,
      };
    })
    .filter((log) => log !== null);

/**
 * 写真のファイル名から分かるワールド参加を、DB に登録する
 *
 * パスの列挙は写真インデックスの作成（createVRChatPhotoPathIndex の worldJoinPhotoPaths）が担う。
 * 写真フォルダを辿るのはインデックス作成の 1 回だけにするため、ここではパスを受け取るだけにしている。
 * @param photoPaths ファイル名にワールドIDを含む写真の候補の絶対パス
 */
export const registerWorldJoinsFromPhotoPaths = async ({
  photoPaths,
}: Readonly<{
  photoPaths: readonly string[];
}>): Promise<void> => {
  const worldJoinLogs = parsePhotoPaths(photoPaths);
  await createVRChatWorldJoinLogFromPhoto(worldJoinLogs);
};
