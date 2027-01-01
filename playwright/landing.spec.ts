import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Transformer } from '@napi-rs/image';
import {
  _electron,
  type ElectronApplication,
  expect,
  type Page,
  test,
} from '@playwright/test';

import { type Album, writeAlbum } from './landing/album';

/**
 * LP に載せる画面写真を、見本のアルバムを開いた実際のアプリから撮る。
 * 画面が変わったら `pnpm capture:landing` で撮り直す。
 *
 * ほかのテストと一緒に走るときは、撮れることだけを確かめて LP の画像は変えない。
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const outputDir = () =>
  process.env.LANDING_SAVE
    ? path.join(HERE, '../pages/public/screenshots')
    : test.info().outputPath('landing');
/** 写真の場所を LP のスクリプトが読む。画面写真と一緒に変わるので、撮るたびに書き直す */
const scenePath = () =>
  process.env.LANDING_SAVE
    ? path.join(HERE, '../pages/src/scene.json')
    : test.info().outputPath('scene.json');
const WEBP_QUALITY = 82;
/** 高さは上限。写真が途中で切れない高さまで縮めて撮る */
const WINDOWS = {
  wide: { width: 1280, height: 900 },
  /** スマホに載せる、幅の狭い窓 */
  narrow: { width: 800, height: 960 },
};
type WindowName = keyof typeof WINDOWS;
const BOTTOM_GAP = 2;
const PRINT_WIDTH = 480;

const shoot = async (page: Page, name: string) => {
  fs.writeFileSync(
    path.join(outputDir(), `${name}.webp`),
    await new Transformer(await page.screenshot()).webp(WEBP_QUALITY),
  );
};

/** 画面に見えている写真の、絵の名前とファイル名、窓に対する位置と大きさ。 */
const tilesOf = async (page: Page, { prints }: Album) => {
  const tiles = await page.getByTestId('photo-tile').evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, width: w, height: h } = element.getBoundingClientRect();
      const file = element.querySelector('button')?.ariaLabel ?? '';
      return { file, x, y, w, h, isVisible: y < innerHeight };
    }),
  );
  return tiles
    .filter(({ isVisible }) => isVisible)
    .map(({ file, x, y, w, h }) => ({ print: prints.get(file), x, y, w, h }));
};

/** LP の案内がリンクで貼られたときに出る絵。LP の 1 画面目と同じ、片づく途中の窓を描く。 */
const makeShareImage = async (page: Page) => {
  const read = (name: string) =>
    `data:image/webp;base64,${fs.readFileSync(path.join(outputDir(), `${name}.webp`)).toString('base64')}`;
  const prints: [string, number, number, number][] = [
    ['lostWorlds-0', 640, 60, 8],
    ['nelBlu-0', 930, 90, -7],
    ['hanami-0', 560, 420, -9],
    ['newGeneration-0', 960, 400, 7],
  ];
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`
    <style>
      body { margin: 0; height: 630px; overflow: hidden; position: relative; background: #ff9d4d; color: #2a1203; font-family: Inter, 'Noto Sans CJK JP', sans-serif; }
      h1 { position: absolute; left: 56px; top: 130px; margin: 0; font-size: 60px; line-height: 1.35; font-weight: 800; }
      p { position: absolute; left: 56px; top: 480px; margin: 0; font-size: 28px; font-weight: 600; }
      img { position: absolute; }
      .window { left: 620px; top: 130px; width: 760px; border-radius: 10px; box-shadow: 0 20px 50px rgb(74 30 0 / 45%); }
      .print { width: 230px; border: 6px solid #fff; box-shadow: 0 10px 24px rgb(74 30 0 / 45%); }
    </style>
    <h1>VRChatの写真を<br>ワールドごとに<br>整理してくれる<br>アプリ</h1>
    <p>VRChat Albums</p>
    <img class="window" src="${read('wide/library')}">
    ${prints.map(([name, x, y, turn]) => `<img class="print" style="left:${x}px;top:${y}px;rotate:${turn}deg" src="${read(`prints/${name}`)}">`).join('')}`);
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.join(outputDir(), 'og.jpg'),
    quality: 85,
    scale: 'css',
  });
};

/** LP で散らかして見せる、1 枚ずつの写真を書き出す。 */
const makePrints = async (album: Album, names: Set<string | undefined>) => {
  // public/ は丸ごと配られるので、見本から外した写真の絵を残さない
  const output = path.join(outputDir(), 'prints');
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(output);
  await Promise.all(
    [...album.prints]
      .filter(([, name]) => names.has(name))
      .map(async ([file, name]) => {
        const [, year, month] = /_(\d+)-(\d+)-/.exec(file) ?? [];
        const photo = fs.readFileSync(
          path.join(album.photos, `${year}-${month}`, file),
        );
        fs.writeFileSync(
          path.join(output, `${name}.webp`),
          await new Transformer(photo).resize(PRINT_WIDTH).webp(WEBP_QUALITY),
        );
      }),
  );
};

/** 絵と写真がすべて出そろい、出てくる動きも終わるまで待つ。 */
const settled = async (page: Page) => {
  // 絵の問い合わせは、表示が落ち着いてから始まる
  await page.waitForTimeout(500);
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.images]
            .filter((image) => image.checkVisibility())
            .every((image) => image.complete && image.naturalWidth > 0),
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
  await page.waitForTimeout(700);
};

/** 撮る環境で字形が変わらないようにする。Ubuntu では fonts-inter と fonts-noto-cjk に入っている。 */
const applyLandingFont = (page: Page) =>
  page.addStyleTag({
    content:
      '* { font-family: Inter, "Noto Sans CJK JP", sans-serif !important; }',
  });

const fillPath = async (page: Page, label: string, value: string) => {
  // 前の設定の保存が終わると入力欄が読み直され、入れた文字が消えることがある
  await expect(async () => {
    await page.getByLabel(`input-${label}`).fill(value);
    await page.getByLabel(`送信-${label}`).click({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
};

/** 写真に載った指の位置で出る選択の印を消す。窓の大きさを変えると印が戻るので、変えたあとに呼ぶ。 */
const moveAway = async (page: Page) => {
  await page.mouse.move(600, 20);
  await expect
    .poll(() =>
      page
        .getByLabel('写真を選択')
        .evaluateAll((marks) =>
          marks.every((mark) => getComputedStyle(mark).opacity === '0'),
        ),
    )
    .toBe(true);
};

const capture = async (app: ElectronApplication, album: Album) => {
  const resize = async (
    target: Page,
    size: { width: number; height: number },
  ) => {
    const window = await app.browserWindow(target);
    await window.evaluate((browserWindow, { width, height }) => {
      browserWindow.setContentSize(width, height);
    }, size);
  };

  const page = await app.firstWindow();
  // 今年でない日付には年が付くので、見本の年に合わせる
  await page.clock.setSystemTime('2026-12-20T12:00:00+09:00');
  await page.emulateMedia({ colorScheme: 'dark' });
  await applyLandingFont(page);
  await page.getByText('同意する').click();
  await resize(page, WINDOWS.wide);
  await fillPath(page, 'VRChatログファイルディレクトリ', album.logs);
  await fillPath(page, '写真ディレクトリ', album.photos);
  await page.getByText('設定を確認して続ける').click();
  await expect(page.getByTestId('gallery-day').first()).toBeVisible({
    timeout: 60_000,
  });
  // 保存の知らせが消えるまで待つ。読み上げ用の文字も同時に出るので、数で確かめる
  await expect(
    page.getByText('VRChatの写真の保存先を設定しました'),
  ).toHaveCount(0, { timeout: 20_000 });
  // 絵を読めなかったワールドは色の面になり、img が無くなる
  await expect(page.locator('.world-image img').first()).toBeVisible();

  /** 窓を広げてから、下の端が写真の切れ目に来る高さへ縮める */
  const fit = async (size: { width: number; height: number }) => {
    await resize(page, size);
    await settled(page);
    const bottoms = await page
      .getByTestId('photo-tile')
      .evaluateAll((tiles) =>
        tiles.map((tile) => tile.getBoundingClientRect().bottom),
      );
    const height =
      Math.max(...bottoms.filter((y) => y + BOTTOM_GAP <= size.height)) +
      BOTTOM_GAP;
    await resize(page, { width: size.width, height: Math.ceil(height) });
    await settled(page);
    await moveAway(page);
  };

  /** 同じ大きさの窓で、LP の場面を順に撮る。絵を重ねて切り替えるので、窓の大きさは変えない */
  const shootScenes = async (name: WindowName) => {
    await fit(WINDOWS[name]);
    await shoot(page, `${name}/library`);
    const size = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }));
    const library = await tilesOf(page, album);

    // ワールドを押すと、いた人が出る
    await page.getByTestId('visit-trigger').first().click();
    await settled(page);
    await shoot(page, `${name}/people`);
    const people = await page.locator(':popover-open').boundingBox();
    await page.keyboard.press('Escape');

    // 一緒にいた人の名前で探す
    await page.getByLabel('検索を開く').click();
    await page.getByRole('combobox').fill('momo');
    await expect(page.getByRole('option').first()).toBeVisible();
    await settled(page);
    await shoot(page, `${name}/typing`);
    const typing = await page.getByRole('search').boundingBox();
    await page.getByRole('option').first().click();
    await settled(page);
    await moveAway(page);
    await shoot(page, `${name}/found`);
    const found = await tilesOf(page, album);
    await page.getByLabel('検索を解除').click();
    await settled(page);
    return { ...size, library, people, typing, found };
  };

  const wide = await shootScenes('wide');
  const narrow = await shootScenes('narrow');
  await makePrints(
    album,
    new Set(
      [wide, narrow]
        .flatMap(({ library, found }) => [...library, ...found])
        .map(({ print }) => print),
    ),
  );
  fs.writeFileSync(
    scenePath(),
    `${JSON.stringify({ wide, narrow }, null, 2)}\n`,
  );
  await makeShareImage(page);
};

test('LP の画面写真', async () => {
  test.setTimeout(120_000);
  for (const name of ['wide', 'narrow']) {
    fs.mkdirSync(path.join(outputDir(), name), { recursive: true });
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'landing-'));
  try {
    const album = await writeAlbum(root);
    const app = await _electron.launch({
      args: [
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--force-device-scale-factor=2',
        `--user-data-dir=${path.join(root, 'user-data')}`,
        '--require',
        path.join(HERE, 'landing/worldApi.cjs'),
        path.join(HERE, '../main/index.cjs'),
      ],
      env: {
        ...process.env,
        PLAYWRIGHT_TEST: 'true',
        PLAYWRIGHT_STORE_HASH: Date.now().toString(),
        NODE_ENV: 'development',
        PORT: '3000',
        TZ: 'Asia/Tokyo',
        LANG: 'ja_JP.UTF-8',
        LANDING_WORLDS_FILE: album.worlds,
      },
    });
    try {
      await capture(app, album);
    } finally {
      await app.close();
    }
  } finally {
    // アプリを閉じた直後は、まだファイルが使われていることがある
    fs.rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  }
});
