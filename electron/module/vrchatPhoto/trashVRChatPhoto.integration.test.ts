import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import * as client from '../../lib/db/client';
import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import * as model from './model/vrchatPhotoPath.model';
import {
  getVRChatPhotoFileSize,
  trashVRChatPhoto,
} from './vrchatPhoto.service';

const photoPath = '/photos/VRChat_2024-01-15_12-00-00.000_1920x1080.png';

describe('trashVRChatPhoto', () => {
  beforeAll(async () => {
    await client.__initTestRDBClient();
  }, 10000);
  beforeEach(async () => {
    client.__resetTestRDBClient();
    await model.createOrUpdateListVRChatPhotoPath([
      {
        photoPath,
        photoTakenAt: new Date('2024-01-15T12:00:00'),
        width: 1920,
        height: 1080,
      },
    ]);
  });
  afterAll(() => {
    client.__cleanupTestRDBClient();
    registerHost(createTestHost());
  });

  const withTrash = (trashItem: (target: string) => Promise<void>) =>
    registerHost(createTestHost({ shell: { trashItem } }));

  it('ファイルをゴミ箱へ移し、一覧からも外す', async () => {
    const trashItem = vi.fn(async () => {});
    withTrash(trashItem);
    await Effect.runPromise(trashVRChatPhoto(photoPath));
    expect(trashItem).toHaveBeenCalledExactlyOnceWith(photoPath);
    expect(await model.getVRChatPhotoPathByPhotoPath(photoPath)).toBeNull();
  });

  it('ゴミ箱へ移せなければ、一覧に残して失敗を返す', async () => {
    withTrash(() => Promise.reject(new Error('locked')));
    const error = await Effect.runPromise(
      Effect.flip(trashVRChatPhoto(photoPath)),
    );
    expect(error._tag).toBe('PhotoTrashFailed');
    expect(await model.getVRChatPhotoPathByPhotoPath(photoPath)).not.toBeNull();
  });

  it('取り込んでいないファイルは消さない', async () => {
    const trashItem = vi.fn(async () => {});
    withTrash(trashItem);
    const error = await Effect.runPromise(
      Effect.flip(trashVRChatPhoto('/etc/hosts')),
    );
    expect(error._tag).toBe('PhotoNotIndexed');
    expect(trashItem).not.toHaveBeenCalled();
  });
});

describe('getVRChatPhotoFileSize', () => {
  it('ファイルの大きさを返し、無ければ null を返す', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-size-'));
    const file = path.join(dir, 'a.png');
    fs.writeFileSync(file, Buffer.alloc(1234));
    expect(await getVRChatPhotoFileSize(file)).toBe(1234);
    expect(await getVRChatPhotoFileSize(path.join(dir, 'b.png'))).toBeNull();
    fs.rmSync(dir, { recursive: true });
  });
});
