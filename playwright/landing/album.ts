import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Transformer } from '@napi-rs/image';

/**
 * LP の画面写真に写す、見本のアルバム。
 * 写真は作者が VRChat で撮ったもので、ワールドの名前も実在する。
 * 訪れた日時、一緒にいた人、ID は架空。
 */
const PHOTO_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'photos',
);

const WORLDS = {
  hanami: 'Hanami Days 花見の日',
  lostWorlds: 'Project Lost Worlds',
  newGeneration: 'New Generation ⁄ 新世代',
  nelBlu: 'Nel Blu',
  echoes: '時の残響－Echoes of Time',
  cathedral: 'Night Baroque Cathedral',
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
  photos: SampleShot[];
}

/**
 * 入ってからの分と、photos/ の中の名前。切り抜きがあれば、同じ場所で撮った別の 1 枚にする。
 * 切り抜きは、左上の位置と幅を元の幅と高さに対する割合で書く（縦横比は元と同じ）。
 */
type SampleShot = [
  minutes: number,
  name: string,
  crop?: [x: number, y: number, size: number],
];

const VISITS: SampleVisit[] = [
  {
    world: 'hanami',
    at: '2026-12-12T22:15:40',
    access: 'public',
    people: [3, 7],
    photos: [],
  },
  {
    world: 'cathedral',
    at: '2026-12-12T22:38:26',
    access: 'invite',
    people: [0, 4],
    photos: [
      [9, 'cathedral'],
      [11, 'cathedral', [0.45, 0, 0.5]],
    ],
  },
  {
    world: 'hanami',
    at: '2026-12-19T21:12:18',
    access: 'friendsPlus',
    people: [0, 6],
    photos: [
      [4, 'hanami', [0.0, 0.46, 0.44]],
      [7, 'hanami'],
      [9, 'hanami', [0.4, 0.44, 0.44]],
      [12, 'hanami', [0.6, 0.4, 0.4]],
    ],
  },
  {
    world: 'lostWorlds',
    at: '2026-12-19T21:41:09',
    access: 'friends',
    people: [3, 7],
    photos: [
      [5, 'lostWorlds', [0.55, 0.38, 0.45]],
      [8, 'lostWorlds'],
      [10, 'lostWorlds', [0, 0.52, 0.42]],
      [12, 'lostWorlds', [0.32, 0.12, 0.44]],
    ],
  },
  {
    world: 'nelBlu',
    at: '2026-12-19T22:04:51',
    access: 'group',
    people: [0, 12],
    photos: [
      [6, 'nelBlu', [0.52, 0.48, 0.48]],
      [13, 'nelBlu'],
    ],
  },
  {
    world: 'echoes',
    at: '2026-12-19T22:36:27',
    access: 'public',
    people: [2, 10],
    photos: [
      [5, 'echoes', [0.22, 0.3, 0.5]],
      [9, 'echoes'],
    ],
  },
  {
    world: 'newGeneration',
    at: '2026-12-19T23:10:44',
    access: 'friends',
    people: [0, 5],
    photos: [
      [5, 'newGeneration'],
      [8, 'newGeneration', [0.3, 0.3, 0.5]],
      [19, 'newGeneration-night'],
      [21, 'newGeneration-night', [0.4, 0.25, 0.45]],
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

/** photos/ の中の写真の場所。ワールドの絵には、ワールドと同じ名前の写真を使う。 */
export const photoPath = (name: string) => path.join(PHOTO_DIR, `${name}.jpg`);

/** 画面に出すときに外へ取りに行かないよう、絵は URL の中に入れて渡す。 */
const imageUrlOf = (world: WorldKey) =>
  `data:image/jpeg;base64,${fs.readFileSync(photoPath(world)).toString('base64')}`;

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
  /** 写真のファイル名と、同じ写真を小さくした LP 用の絵の名前 */
  prints: Map<string, string>;
}

/** 見本のログと写真を、VRChat が書き出す形で `root` に置く。 */
export const writeAlbum = async (root: string): Promise<Album> => {
  const logs = path.join(root, 'logs');
  const photos = path.join(root, 'photos');
  fs.mkdirSync(logs, { recursive: true });
  fs.writeFileSync(
    path.join(logs, 'output_log_2026-12-12_21-00-00.txt'),
    `${VISITS.flatMap(logLinesOf).join('\n')}\n`,
  );
  const prints = new Map<string, string>();
  await Promise.all(
    VISITS.flatMap(({ at, photos: shots }) =>
      shots.map(async ([minutes, name, crop], index) => {
        const { day, time } = wallClock(at, minutes * 60);
        const dir = path.join(photos, day.slice(0, 2).join('-'));
        fs.mkdirSync(dir, { recursive: true });
        const photo = new Transformer(fs.readFileSync(photoPath(name)));
        let { width, height } = await photo.metadata();
        if (crop) {
          const [x, y, size] = crop;
          const left = Math.round(x * width);
          const top = Math.round(y * height);
          width = Math.round(size * width);
          height = Math.round(size * height);
          photo.crop(left, top, width, height);
        }
        const file = `VRChat_${day.join('-')}_${time.join('-')}.${pad((minutes * 137 + index * 311 + 48) % 1000, 3)}_2560x1440.png`;
        fs.writeFileSync(path.join(dir, file), await photo.png());
        prints.set(file, `${name}-${index}`);
      }),
    ),
  );
  const worlds = path.join(root, 'worlds.json');
  fs.writeFileSync(worlds, JSON.stringify(worldApiResponses()));
  return { logs, photos, worlds, prints };
};
