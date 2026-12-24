import { describe, expect, it } from 'vitest';

import { VRChatPhotoPathSchema } from '../../valueObjects';
import type { Visit } from '../components/PhotoGallery/dayGroups';
import type { Photo } from '../types/photo';
import { buildViewerSession, parseViewerSession } from './session';

const takenAt = new Date(2026, 11, 20, 22, 0);
const loaded = (second: string): Photo => {
  const photoPath = VRChatPhotoPathSchema.parse(
    `/path/VRChat_2026-12-20_22-00-${second}.000_1920x1080.png`,
  );
  return {
    loadingState: 'loaded',
    id: second,
    photoPath,
    fileNameWithExt: photoPath.fileName,
    width: 1920,
    height: 1080,
    takenAt,
    location: { joinedAt: takenAt },
  };
};
const visit = (key: string, photos: Photo[]): Visit => ({
  key,
  worldInfo: {
    worldId: `wrld_${key}`,
    worldName: `World ${key}`,
    worldInstanceId: '12345~hidden(usr_x)',
  },
  joinDateTime: takenAt,
  photos,
});

describe('写真のウィンドウへ渡す内容', () => {
  it('一覧の順に並べ、受け取った側で日時と訪問を元どおりに読める', () => {
    const visits = [
      visit('a', [loaded('01'), loaded('02')]),
      visit('b', []),
      visit('c', [loaded('03')]),
    ];
    const session = parseViewerSession(
      JSON.stringify(buildViewerSession(visits, loaded('03'))),
    );

    expect(session.photos.map(({ id }) => id)).toEqual(['01', '02', '03']);
    expect(session.photos[0].takenAt).toEqual(takenAt);
    expect(session.photos[0].name).toBe(
      'VRChat_2026-12-20_22-00-01.000_1920x1080.png',
    );
    expect(session.visits[session.photos[2].visit].key).toBe('c');
    expect(session.startId).toBe('03');
  });

  it('場所をまだ読んでいない写真は渡さない', () => {
    const pending: Photo = {
      loadingState: 'metadata',
      id: 'pending',
      width: 1,
      height: 1,
      takenAt,
      location: { joinedAt: takenAt },
    };
    const { photos } = buildViewerSession(
      [visit('a', [pending, loaded('01')])],
      loaded('01'),
    );
    expect(photos.map(({ id }) => id)).toEqual(['01']);
  });
});
