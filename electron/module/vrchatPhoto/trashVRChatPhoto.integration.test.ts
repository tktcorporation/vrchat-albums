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

import { FolderDigestSchema } from '../../lib/brandedTypes';
import * as client from '../../lib/db/client';
import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import type { PhotoFolderScanStates } from '../settingStore';
import * as model from './model/vrchatPhotoPath.model';
import {
  getVRChatPhotoFileSize,
  trashVRChatPhoto,
} from './vrchatPhoto.service';

let scanStates: PhotoFolderScanStates = {};
let photosRoot = '';
vi.mock('../settingStore', () => ({
  getSettingStore: () => ({
    getVRChatPhotoDir: () => photosRoot,
    getVRChatPhotoExtraDirList: () => [],
    getPhotoFolderScanStates: () => scanStates,
    setPhotoFolderScanStates: (next: PhotoFolderScanStates) => {
      scanStates = next;
    },
  }),
}));

const photoPath = '/photos/VRChat_2024-01-15_12-00-00.000_1920x1080.png';
const photo = { id: 'photo-1', photoPath };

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

  const photoRemoved = vi.fn(async () => {});
  const withTrash = (trashItem: (target: string) => Promise<void>) => {
    photoRemoved.mockClear();
    registerHost(createTestHost({ shell: { trashItem, photoRemoved } }));
  };

  it('ファイルをゴミ箱へ移して記録を消し、ウィンドウに知らせる', async () => {
    const trashItem = vi.fn(async () => {});
    withTrash(trashItem);
    const digest = FolderDigestSchema.parse('a'.repeat(32));
    const lastScannedAt = new Date().toISOString();
    scanStates = {
      '/photos': { digest, lastScannedAt },
      '/other': { digest, lastScannedAt },
    };
    await Effect.runPromise(trashVRChatPhoto(photo));
    expect(trashItem).toHaveBeenCalledExactlyOnceWith(photoPath);
    expect(await model.getVRChatPhotoPathByPhotoPath(photoPath)).toBeNull();
    expect(photoRemoved).toHaveBeenCalledExactlyOnceWith('photo-1');
    // すぐに戻しても次の差分スキャンで見つかるよう、そのフォルダだけを見直させる
    expect(scanStates['/photos'].digest).not.toBe(digest);
    expect(scanStates['/other'].digest).toBe(digest);
  });

  it('ゴミ箱へ移せなければ、一覧に残して失敗を返す', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-trash-'));
    const locked = path.join(dir, path.basename(photoPath));
    fs.writeFileSync(locked, 'x');
    await model.createOrUpdateListVRChatPhotoPath([
      { photoPath: locked, photoTakenAt: new Date(), width: 1, height: 1 },
    ]);
    withTrash(() => Promise.reject(new Error('locked')));
    const error = await Effect.runPromise(
      Effect.flip(trashVRChatPhoto({ id: 'photo-2', photoPath: locked })),
    );
    expect(error._tag).toBe('PhotoTrashFailed');
    expect(await model.getVRChatPhotoPathByPhotoPath(locked)).not.toBeNull();
    expect(photoRemoved).not.toHaveBeenCalled();
    fs.rmSync(dir, { recursive: true });
  });

  it('写真フォルダごと見えない写真は、消されたとみなさず失敗を返す', async () => {
    photosRoot = '/photos';
    withTrash(() => Promise.reject(new Error('not found')));
    const error = await Effect.runPromise(Effect.flip(trashVRChatPhoto(photo)));
    photosRoot = '';
    expect(error._tag).toBe('PhotoTrashFailed');
    expect(await model.getVRChatPhotoPathByPhotoPath(photoPath)).not.toBeNull();
    expect(photoRemoved).not.toHaveBeenCalled();
  });

  it('ファイルがもう無い写真は、記録だけを消して知らせる', async () => {
    withTrash(() => Promise.reject(new Error('not found')));
    await Effect.runPromise(trashVRChatPhoto(photo));
    expect(await model.getVRChatPhotoPathByPhotoPath(photoPath)).toBeNull();
    // 先に同期が記録を消していても、画面には知らせる
    await Effect.runPromise(trashVRChatPhoto(photo));
    expect(photoRemoved).toHaveBeenCalledTimes(2);
  });

  it('取り込み済みのパスだけを選び分ける', async () => {
    expect(
      await model.filterIndexedPhotoPaths([photoPath, '/photos/new.png']),
    ).toEqual(new Set([photoPath]));
  });

  it('取り込んでいないファイルは消さない', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-unindexed-'));
    const unindexed = path.join(dir, 'unindexed.png');
    fs.writeFileSync(unindexed, 'x');
    const trashItem = vi.fn(async () => {});
    withTrash(trashItem);
    const error = await Effect.runPromise(
      Effect.flip(trashVRChatPhoto({ id: 'x', photoPath: unindexed })),
    );
    expect(error._tag).toBe('PhotoNotIndexed');
    expect(trashItem).not.toHaveBeenCalled();
    fs.rmSync(dir, { recursive: true });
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
