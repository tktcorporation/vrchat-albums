import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Transformer } from '@napi-rs/image';

/**
 * LP の画面写真に写す、見本のアルバム。
 * ワールド・人の名前・写真はすべて架空で、写真は art/ のスクリプトで描いた。
 */
const PHOTO_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'photos',
);

const WORLDS = {
  station: '夕凪駅 ⁄ Yunagi Station',
  library: '海辺の図書館',
  rooftop: 'Midnight Rooftop',
  hill: 'ほしふる丘',
  aqua: 'Whale Tunnel',
  cafe: 'くもの上カフェ',
  snow: '雪あかりの村',
  shrine: '桜千本鳥居',
} as const;

type WorldKey = keyof typeof WORLDS;

const PEOPLE = [
  'momo',
  'くろねこ',
  'そら',
  'mugi',
  'yuki_0v0',
  'なぎ',
  'Toma',
  'りんご飴',
  'nemui',
  'ほたる',
  'Lapis',
  'しおん',
] as const;

const INSTANCE = {
  public: '',
  friendsPlus: '~hidden(usr_00000000-0000-4000-8000-000000000000)',
  friends: '~friends(usr_00000000-0000-4000-8000-000000000000)',
  invite: '~private(usr_00000000-0000-4000-8000-000000000000)',
  group:
    '~group(grp_00000000-0000-4000-8000-000000000000)~groupAccessType(plus)',
} as const;

interface SampleVisit {
  world: WorldKey;
  /** 入った日時（日本時間） */
  at: string;
  access: keyof typeof INSTANCE;
  /** PEOPLE の先頭から何人目まで、または何人目から何人目までいたか */
  people: [from: number, to: number];
  /** 入ってからの分と、photos/ の中の番号 */
  photos: [minutes: number, shot: number][];
}

const VISITS: SampleVisit[] = [
  {
    world: 'snow',
    at: '2026-12-05T21:20:11',
    access: 'friends',
    people: [0, 5],
    photos: [
      [4, 1],
      [11, 2],
      [23, 3],
    ],
  },
  {
    world: 'rooftop',
    at: '2026-12-05T22:15:40',
    access: 'group',
    people: [2, 11],
    photos: [],
  },
  {
    world: 'shrine',
    at: '2026-12-05T23:02:05',
    access: 'friendsPlus',
    people: [0, 6],
    photos: [
      [3, 1],
      [9, 2],
      [16, 3],
    ],
  },
  {
    world: 'aqua',
    at: '2026-12-12T21:08:33',
    access: 'friendsPlus',
    people: [1, 8],
    photos: [
      [5, 1],
      [8, 4],
      [14, 3],
      [21, 2],
    ],
  },
  {
    world: 'library',
    at: '2026-12-12T21:58:02',
    access: 'public',
    people: [3, 7],
    photos: [],
  },
  {
    world: 'cafe',
    at: '2026-12-12T22:31:47',
    access: 'friends',
    people: [0, 6],
    photos: [
      [6, 3],
      [10, 4],
      [15, 1],
      [28, 2],
    ],
  },
  {
    world: 'station',
    at: '2026-12-19T21:12:18',
    access: 'friendsPlus',
    people: [0, 6],
    photos: [
      [7, 2],
      [12, 1],
      [15, 3],
      [26, 4],
    ],
  },
  {
    world: 'library',
    at: '2026-12-19T22:04:51',
    access: 'friends',
    people: [3, 7],
    photos: [
      [3, 3],
      [9, 1],
      [14, 4],
      [20, 2],
    ],
  },
  {
    world: 'snow',
    at: '2026-12-19T22:47:09',
    access: 'public',
    people: [2, 10],
    photos: [],
  },
  {
    world: 'rooftop',
    at: '2026-12-19T23:10:26',
    access: 'group',
    people: [0, 12],
    photos: [
      [5, 4],
      [12, 1],
      [18, 2],
      [31, 3],
    ],
  },
  {
    world: 'hill',
    at: '2026-12-20T00:24:37',
    access: 'invite',
    people: [2, 6],
    photos: [
      [6, 1],
      [15, 3],
      [22, 2],
      [34, 4],
    ],
  },
];

const pad = (value: number, length = 2) => String(value).padStart(length, '0');
/** 日付の計算を実行環境の時差に左右されないよう、日本時間の数字を UTC として扱う。 */
const wallClock = (at: string, addSeconds: number) => {
  const date = new Date(Date.parse(`${at}Z`) + addSeconds * 1000);
  return {
    day: [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()].map(
      (part) => pad(part),
    ),
    time: [date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()].map(
      (part) => pad(part),
    ),
  };
};

const worldIdOf = (world: WorldKey) =>
  `wrld_00000000-0000-4000-8000-${pad(Object.keys(WORLDS).indexOf(world) + 1, 12)}`;

/** 人の写っていない 0 番の写真を、ワールドの絵に使う。 */
export const worldImages = Object.keys(WORLDS).map((world) => ({
  world,
  file: path.join(PHOTO_DIR, `${world}-0.jpg`),
}));

/** 画面に出すときに外へ取りに行かないよう、絵は URL の中に入れて渡す。 */
const imageUrlOf = (world: WorldKey) =>
  `data:image/jpeg;base64,${fs.readFileSync(path.join(PHOTO_DIR, `${world}-0.jpg`)).toString('base64')}`;

/** VRChat API が返す形の、見本のワールドの情報。ID から引く。 */
const worldApiResponses = () =>
  Object.fromEntries(
    (Object.keys(WORLDS) as WorldKey[]).map((world) => [
      worldIdOf(world),
      {
        id: worldIdOf(world),
        name: WORLDS[world],
        description: '',
        authorId: 'usr_00000000-0000-4000-8000-000000000000',
        authorName: 'sample',
        releaseStatus: 'public',
        featured: false,
        capacity: 20,
        recommendedCapacity: 20,
        imageUrl: imageUrlOf(world),
        thumbnailImageUrl: imageUrlOf(world),
        version: 1,
        organization: 'vrchat',
        previewYoutubeId: null,
        udonProducts: [],
        favorites: 0,
        visits: 0,
        popularity: 0,
        heat: 0,
        publicationDate: '2026-01-01T00:00:00.000Z',
        labsPublicationDate: '2026-01-01T00:00:00.000Z',
        instances: [],
        publicOccupants: 0,
        privateOccupants: 0,
        occupants: 0,
        unityPackages: [],
        tags: [],
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ]),
  );

const logLinesOf = ({ world, at, access, people }: SampleVisit) => {
  const line = (seconds: number, message: string) => {
    const { day, time } = wallClock(at, seconds);
    return `${day.join('.')} ${time.join(':')} Debug      -  ${message}`;
  };
  const instance = `${10000 + Object.keys(WORLDS).indexOf(world)}${INSTANCE[access]}~region(jp)`;
  return [
    line(-30, 'VRC Analytics Initialized'),
    line(0, `[Behaviour] Joining ${worldIdOf(world)}:${instance}`),
    line(0, `[Behaviour] Joining or Creating Room: ${WORLDS[world]}`),
    ...PEOPLE.slice(...people).map((name, index) =>
      line(
        5 + index * 3,
        `[Behaviour] OnPlayerJoined ${name} (usr_00000000-0000-4000-8000-${pad(PEOPLE.indexOf(name) + 1, 12)})`,
      ),
    ),
  ];
};

export interface Album {
  logs: string;
  photos: string;
  /** worldApi.cjs が返す、ワールドの情報のファイル */
  worlds: string;
}

/** 見本のログと写真を、VRChat が書き出す形で `root` に置く。 */
export const writeAlbum = async (root: string): Promise<Album> => {
  const logs = path.join(root, 'logs');
  const photos = path.join(root, 'photos');
  fs.mkdirSync(logs, { recursive: true });
  fs.writeFileSync(
    path.join(logs, 'output_log_2026-12-05_21-00-00.txt'),
    `${VISITS.flatMap(logLinesOf).join('\n')}\n`,
  );
  await Promise.all(
    VISITS.flatMap(({ world, at, photos: shots }) =>
      shots.map(async ([minutes, shot]) => {
        const { day, time } = wallClock(at, minutes * 60);
        const dir = path.join(photos, day.slice(0, 2).join('-'));
        fs.mkdirSync(dir, { recursive: true });
        const photo = new Transformer(
          fs.readFileSync(path.join(PHOTO_DIR, `${world}-${shot}.jpg`)),
        );
        const { width, height } = await photo.metadata();
        fs.writeFileSync(
          path.join(
            dir,
            `VRChat_${day.join('-')}_${time.join('-')}.000_${width}x${height}.png`,
          ),
          await photo.png(),
        );
      }),
    ),
  );
  const worlds = path.join(root, 'worlds.json');
  fs.writeFileSync(worlds, JSON.stringify(worldApiResponses()));
  return { logs, photos, worlds };
};
