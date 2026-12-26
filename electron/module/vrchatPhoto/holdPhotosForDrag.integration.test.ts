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

import * as client from '../../lib/db/client';
import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import * as model from './model/vrchatPhotoPath.model';
import { holdPhotosForDrag } from './vrchatPhoto.service';

let photosRoot = '';
vi.mock('../settingStore', () => ({
  getSettingStore: () => ({
    getVRChatPhotoDir: () => photosRoot,
    getVRChatPhotoExtraDirList: () => [],
    getPhotoFolderScanStates: () => ({}),
    setPhotoFolderScanStates: () => {},
  }),
}));

describe('holdPhotosForDrag', () => {
  const holdDragFiles = vi.fn(async (_files: readonly string[]) => 'drag-1');
  const photoRemoved = vi.fn(async (_id: string) => {});
  let photoPaths: string[];
  let ids: string[];

  beforeAll(async () => {
    await client.__initTestRDBClient();
  }, 10000);
  beforeEach(async () => {
    client.__resetTestRDBClient();
    vi.clearAllMocks();
    registerHost(createTestHost({ shell: { holdDragFiles, photoRemoved } }));
    photosRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-drag-'));
    photoPaths = ['00', '01', '02'].map((second) =>
      path.join(
        photosRoot,
        `VRChat_2024-01-15_12-00-${second}.000_1920x1080.png`,
      ),
    );
    for (const photoPath of photoPaths) {
      fs.writeFileSync(photoPath, 'x');
    }
    const rows = await model.createOrUpdateListVRChatPhotoPath(
      photoPaths.map((photoPath) => ({
        photoPath,
        photoTakenAt: new Date('2024-01-15T12:00:00'),
        width: 1920,
        height: 1080,
      })),
    );
    ids = photoPaths.map(
      (photoPath) => rows.find((row) => row.photoPath === photoPath)?.id ?? '',
    );
  });
  afterEach(() => fs.rmSync(photosRoot, { recursive: true }));
  afterAll(() => {
    client.__cleanupTestRDBClient();
    registerHost(createTestHost());
  });

  it('頼まれた順に、元のファイルの場所を預ける', async () => {
    expect(await holdPhotosForDrag([ids[2], ids[0]])).toEqual({
      dragId: 'drag-1',
      count: 2,
    });
    expect(holdDragFiles).toHaveBeenCalledExactlyOnceWith([
      photoPaths[2],
      photoPaths[0],
    ]);
  });

  it('消えた写真は除いて預け、一覧からも外す', async () => {
    fs.rmSync(photoPaths[1]);
    expect(await holdPhotosForDrag(ids)).toEqual({
      dragId: 'drag-1',
      count: 2,
    });
    expect(holdDragFiles).toHaveBeenCalledExactlyOnceWith([
      photoPaths[0],
      photoPaths[2],
    ]);
    expect(photoRemoved).toHaveBeenCalledExactlyOnceWith(ids[1]);
  });

  it('取り込んでいない写真しか無ければ、何も預けない', async () => {
    expect(await holdPhotosForDrag(['unknown', photoPaths[0]])).toBeNull();
    expect(holdDragFiles).not.toHaveBeenCalled();
  });
});
