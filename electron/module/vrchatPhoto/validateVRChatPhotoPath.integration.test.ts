import * as fs from 'node:fs';
import * as os from 'node:os';

import * as path from 'pathe';
import {
  afterAll,
  afterEach,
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
import { validateVRChatPhotoPathModel } from './vrchatPhoto.service';

let scanStates: PhotoFolderScanStates = {};
let photosRoot = '';
let extraRoots: string[] = [];
vi.mock('../settingStore', () => ({
  getSettingStore: () => ({
    getVRChatPhotoDir: () => photosRoot,
    getVRChatPhotoExtraDirList: () => extraRoots.map((value) => ({ value })),
    getPhotoFolderScanStates: () => scanStates,
    setPhotoFolderScanStates: (next: PhotoFolderScanStates) => {
      scanStates = next;
    },
  }),
}));

describe('validateVRChatPhotoPathModel', () => {
  const digest = FolderDigestSchema.parse('a'.repeat(32));
  const photoRemoved = vi.fn(async () => {});
  let tempDir: string;
  let photoPath: string;

  const validate = () => validateVRChatPhotoPathModel({ fullpath: photoPath });
  const findRecord = () => model.getVRChatPhotoPathByPhotoPath(photoPath);

  beforeAll(async () => {
    await client.__initTestRDBClient();
  }, 10000);
  beforeEach(async () => {
    client.__resetTestRDBClient();
    photoRemoved.mockClear();
    registerHost(createTestHost({ shell: { photoRemoved } }));
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vrchat-albums-valid-'));
    photosRoot = path.join(tempDir, 'VRChat');
    extraRoots = [];
    photoPath = path.join(
      photosRoot,
      '2024-01',
      'VRChat_2024-01-15_12-00-00.000_1920x1080.png',
    );
    fs.mkdirSync(path.dirname(photoPath), { recursive: true });
    fs.writeFileSync(photoPath, '');
    scanStates = {
      [path.dirname(photoPath)]: {
        digest,
        lastScannedAt: new Date().toISOString(),
      },
    };
    await model.createOrUpdateListVRChatPhotoPath([
      {
        photoPath,
        photoTakenAt: new Date('2024-01-15T12:00:00'),
        width: 1920,
        height: 1080,
      },
    ]);
  });
  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
  afterAll(() => {
    client.__cleanupTestRDBClient();
    registerHost(createTestHost());
  });

  it('写真があれば何もしない', async () => {
    expect(await validate()).toBe('VALID');
    expect(await findRecord()).not.toBeNull();
  });

  it('写真が消されていれば記録を消し、ウィンドウに知らせる', async () => {
    const record = await findRecord();
    fs.rmSync(photoPath);
    expect(await validate()).toBe('FILE_NOT_FOUND_MODEL_DELETED');
    expect(await findRecord()).toBeNull();
    expect(photoRemoved).toHaveBeenCalledExactlyOnceWith(record?.id);
    // 戻したときに次の差分スキャンで見つかるよう、そのフォルダを見直させる
    expect(scanStates[path.dirname(photoPath)].digest).not.toBe(digest);
  });

  it('写真フォルダごと見えない間は、記録を残す', async () => {
    fs.rmSync(photosRoot, { recursive: true });
    expect(await validate()).toBe('PHOTO_NOT_REACHABLE');
    expect(await findRecord()).not.toBeNull();
    expect(photoRemoved).not.toHaveBeenCalled();
  });

  it('中にある別の写真フォルダだけが見えない間も、記録を残す', async () => {
    extraRoots = [path.dirname(photoPath)];
    fs.rmSync(path.dirname(photoPath), { recursive: true });
    fs.mkdirSync(path.join(photosRoot, '2024-02'));
    expect(await validate()).toBe('PHOTO_NOT_REACHABLE');
    expect(await findRecord()).not.toBeNull();
  });
});
