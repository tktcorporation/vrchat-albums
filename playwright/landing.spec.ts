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

import {
  type Album,
  worldApiResponses,
  worldImagePath,
  worldImages,
  writeAlbum,
} from './landing/album';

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
const WINDOW = { width: 1280, height: 800 };
/** 一覧の一部だけを大きく見せる画像の大きさ */
const CLOSE_UP = { width: 900, height: 520 };
const WEBP_QUALITY = 82;
/** LP の帯に並べるワールド */
const BAND_WORLDS = ['cafe', 'snow', 'shrine', 'aqua', 'library', 'hill'];

const shoot = async (
  page: Page,
  name: string,
  clip?: { x: number; y: number },
) => {
  const png = await page.screenshot({ clip: clip && { ...clip, ...CLOSE_UP } });
  fs.writeFileSync(
    path.join(outputDir(), `${name}.webp`),
    await new Transformer(png).webp(WEBP_QUALITY),
  );
};

/** LP の帯に使うワールドの絵と、リンクを貼ったときに出る画像を作る。 */
const makeWorldImages = async (page: Page) => {
  await Promise.all(
    worldImages
      .filter(({ world }) => BAND_WORLDS.includes(world))
      .map(async ({ world, file }) => {
        const image = new Transformer(fs.readFileSync(file)).resize(960);
        fs.writeFileSync(
          path.join(outputDir(), 'worlds', `${world}.webp`),
          await image.webp(WEBP_QUALITY),
        );
      }),
  );
  const panels = worldImages
    .slice(0, 5)
    .map(
      ({ file }) =>
        `<i style="background-image:url(data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')})"></i>`,
    );
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`
    <style>
      body { margin: 0; height: 630px; background: #0c0c0f; color: #f1f1f3; font-family: Inter, 'Noto Sans CJK JP', sans-serif; }
      div { display: flex; height: 400px; }
      i { flex: 1; background: center / cover; }
      i + i { margin-left: -52px; clip-path: polygon(56px 0, 100% 0, 100% 100%, 0 100%); }
      h1 { margin: 48px 64px 0; font-size: 72px; line-height: 1; letter-spacing: -0.02em; }
      p { margin: 24px 64px 0; font-size: 32px; line-height: 1; color: #a7a7ad; }
    </style>
    <div>${panels.join('')}</div>
    <h1>VRChat Albums</h1>
    <p>VRChatの写真を、日とワールドごとに。</p>`);
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.join(outputDir(), 'og.jpg'),
    quality: 85,
    scale: 'css',
  });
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
  await page.getByLabel(`input-${label}`).fill(value);
  await page.getByLabel(`送信-${label}`).click();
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
  await app.context().route('https://api.vrchat.cloud/**', (route) =>
    route.fulfill({
      path: worldImagePath(route.request().url()),
      contentType: 'image/jpeg',
    }),
  );
  const resize = async (target: Page, size: typeof WINDOW) => {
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
  await resize(page, WINDOW);
  await fillPath(page, 'VRChatログファイルディレクトリ', album.logs);
  await fillPath(page, '写真ディレクトリ', album.photos);
  await page.getByText('設定を確認して続ける').click();
  await expect(page.getByTestId('gallery-day').first()).toBeVisible({
    timeout: 60_000,
  });
  // 保存の知らせが消えるまで待つ
  await expect(page.getByText('VRChatの写真の保存先を設定しました')).toBeHidden(
    { timeout: 20_000 },
  );
  // 絵を読めなかったワールドは色の面になり、img が無くなる
  await expect(page.locator('.world-image img').first()).toBeVisible();
  await settled(page);
  await moveAway(page);
  await shoot(page, 'library');

  // ワールドを押すと、いた人が出る
  await page.getByTestId('visit-trigger').first().click();
  await settled(page);
  await shoot(page, 'visit', { x: 0, y: 52 });
  await page.keyboard.press('Escape');

  // ワールドと人の名前で探す
  await page.getByLabel('検索を開く').click();
  await page.getByRole('combobox').fill('m');
  await expect(page.getByRole('option').first()).toBeVisible();
  await settled(page);
  await shoot(page, 'search', { x: 190, y: 52 });
  await page.keyboard.press('Escape');

  // 写真は別のウィンドウで開く
  const [viewer] = await Promise.all([
    app.waitForEvent('window'),
    page.getByTestId('photo-tile').first().click(),
  ]);
  await viewer.emulateMedia({ colorScheme: 'dark' });
  await applyLandingFont(viewer);
  await expect(viewer.getByTestId('photo-viewer')).toBeVisible();
  await resize(viewer, WINDOW);
  await settled(viewer);
  await shoot(viewer, 'viewer');

  // スマホに載せる、幅の狭い窓
  await viewer.close();
  await resize(page, { width: 800, height: 800 });
  await settled(page);
  await moveAway(page);
  await shoot(page, 'library-narrow');

  await makeWorldImages(page);
};

test('LP の画面写真', async () => {
  test.setTimeout(120_000);
  fs.mkdirSync(path.join(outputDir(), 'worlds'), { recursive: true });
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
        LANDING_WORLDS: JSON.stringify(worldApiResponses()),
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
