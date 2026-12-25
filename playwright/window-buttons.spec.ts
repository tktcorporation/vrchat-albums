import { execFileSync } from 'node:child_process';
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

/**
 * Windows の上端のバーにあるボタンを、本物のマウスで押す。
 *
 * 枠の無いウィンドウでは、バーのどこが「窓を動かす場所」でどこがボタンかを OS に伝える。
 * 伝え方を誤ると、見た目は正しいままクリックが届かなくなる。Playwright のクリックは
 * OS の判定を通らずに画面へ届くので、この不具合を見つけられない。
 */

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HIT = { content: 1, drag: 2 };
const ARROW = { left: 0x25, right: 0x27 };
const NORMAL = { x: 12, y: 40, width: 1000, height: 640 };

type Kind = 'list' | 'viewer';
type Action = 'normal' | 'maximize' | 'focus' | 'restore' | 'cover' | 'uncover';

test.skip(process.platform !== 'win32', 'Windows の OS の判定を確かめるテスト');
test.describe.configure({ mode: 'serial' });

let work: string;
let app: ElectronApplication;

/** WinMouse（win-mouse.cs）の操作を順に行い、返り値を 1 行ずつ返す */
const mouse = (...calls: string[]): string[] =>
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Add-Type -Path '${path.join(work, 'mouse.dll')}'; ${calls.map((call) => `[WinMouse]::${call}`).join('; ')}`,
    ],
    { encoding: 'utf8' },
  )
    .trim()
    .split(/\s+/);

/** 一覧に写真が 1 枚だけ並ぶ設定を作る */
const prepare = async (): Promise<void> => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'window-buttons-'));
  const photos = path.join(work, 'photos', '2026-01');
  fs.mkdirSync(photos, { recursive: true });
  fs.mkdirSync(path.join(work, 'logs'));
  fs.mkdirSync(path.join(work, 'data'));
  const webp = fs.readFileSync(path.join(repo, 'src/design/visit-1.webp'));
  fs.writeFileSync(
    path.join(photos, 'VRChat_2026-01-10_20-10-00.000_1280x720.png'),
    await new Transformer(webp).resize(1280, 720).png(),
  );
  fs.writeFileSync(
    path.join(work, 'logs', 'output_log_2026-01-10_20-00-00.txt'),
    [
      'Joining wrld_00000000-0000-4000-8000-000000000001:1~region(jp)',
      'Joining or Creating Room: Sample World',
      'OnPlayerJoined sample_user (usr_00000000-0000-4000-8000-000000000001)',
    ]
      .map((line) => `2026.01.10 20:00:05 Log        -  [Behaviour] ${line}`)
      .join('\n\n\n')
      .concat('\n'),
  );
  const [, termsVersion] =
    /'([\d.]+)'/.exec(
      fs.readFileSync(
        path.join(repo, 'src/v2/constants/terms/version.ts'),
        'utf8',
      ),
    ) ?? [];
  fs.writeFileSync(
    path.join(work, 'data', 'v0-settings.json'),
    JSON.stringify({
      termsAccepted: true,
      termsVersion,
      logFilesDir: path.join(work, 'logs'),
      vrchatPhotoDir: path.join(work, 'photos'),
      migrationNoticeShown: true,
    }),
  );
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Add-Type -Path '${path.join(repo, 'playwright/win-mouse.cs')}' -OutputAssembly '${path.join(work, 'mouse.dll')}'`,
  ]);
};

/** ウィンドウを操作し、終わった後の状態を返す。閉じていれば null */
const act = (kind: Kind, action?: Action) =>
  app.evaluate(
    ({ BrowserWindow, screen }, [target, what, normal]) => {
      const cover = BrowserWindow.getAllWindows().find(
        (w) => w.getTitle() === 'cover',
      );
      const window = BrowserWindow.getAllWindows().find(
        (w) =>
          w !== cover &&
          w.webContents.getURL().endsWith('#viewer') === (target === 'viewer'),
      );
      // 最小化している間は isVisible も false になる
      if (!window?.isVisible() && !window?.isMinimized()) {
        return null;
      }
      if (what === 'normal') {
        window.unmaximize();
        window.setBounds(normal);
      }
      if (what === 'maximize') {
        window.maximize();
      }
      if (what === 'restore') {
        window.restore();
      }
      if (what === 'cover') {
        new BrowserWindow({ title: 'cover', x: 0, y: 690, height: 90 }).focus();
      } else if (what === 'uncover') {
        cover?.destroy();
      }
      if (what && what !== 'cover') {
        window.moveTop();
        window.focus();
      }
      const { x, y } = screen.dipToScreenRect(
        window,
        window.getContentBounds(),
      );
      return {
        x,
        y,
        scale: screen.getDisplayMatching(window.getBounds()).scaleFactor,
        maximized: window.isMaximized(),
        minimized: window.isMinimized(),
        focused: window.isFocused(),
        width: window.getBounds().width,
      };
    },
    [kind, action, NORMAL] as const,
  );

const pageOf = async (kind: Kind): Promise<Page> => {
  const find = () =>
    app
      .windows()
      .find((page) => page.url().endsWith('#viewer') === (kind === 'viewer'));
  await expect.poll(find).toBeDefined();
  const page = find();
  if (!page) {
    throw new Error(`${kind} のウィンドウが無い`);
  }
  return page;
};

/** バーのボタンすべての中心と、バーの空いている所を、画面の物理ピクセルで返す */
const pointsIn = async (kind: Kind) => {
  const window = await act(kind);
  if (!window) {
    throw new Error(`${kind} のウィンドウが見えない`);
  }
  const page = await pageOf(kind);
  const buttons = await page
    .locator('.window-drag .window-no-drag button:visible')
    .evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const icon = element.querySelector('svg')?.classList.value ?? '';
        return {
          name: /lucide-(\w+)/.exec(icon)?.[1] ?? 'other',
          x: x + width / 2,
          y: y + height / 2,
        };
      }),
    );
  // バーの左端。見出しの文字の上で、窓を動かせる
  return [...buttons, { name: 'title', x: 60, y: 26 }].map((point) => ({
    name: point.name,
    x: Math.round(window.x + point.x * window.scale),
    y: Math.round(window.y + point.y * window.scale),
  }));
};

/** 画面の大きさを変えた直後は、ボタンの位置も窓を動かす場所も少し遅れて届くので、揃うまで測り直す */
const expectButtonsReachable = (kind: Kind): Promise<void> =>
  expect(async () => {
    const points = await pointsIn(kind);
    const hits = mouse(...points.map(({ x, y }) => `HitTest(${x}, ${y})`));
    const seen = points.map(({ name }, i) => [name, Number(hits[i])]);
    expect(seen).toEqual(
      points.map(({ name }) => [
        name,
        name === 'title' ? HIT.drag : HIT.content,
      ]),
    );
    expect(points.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['minus', 'square', 'x']),
    );
  }).toPass({ timeout: 10_000 });

const click = async (kind: Kind, name: string): Promise<void> => {
  const point = (await pointsIn(kind)).findLast((p) => p.name === name);
  if (!point) {
    throw new Error(`${kind} に ${name} のボタンが無い`);
  }
  mouse(`Click(${point.x}, ${point.y})`);
};

/** 最大化のボタンを押して切り替わるのを待ち、通常の大きさへ戻す */
const toggleMaximize = async (kind: Kind, to: boolean): Promise<void> => {
  await expectButtonsReachable(kind);
  await click(kind, 'square');
  await expect.poll(async () => (await act(kind))?.maximized).toBe(to);
  await act(kind, 'normal');
};

const checkEveryState = async (kind: Kind): Promise<void> => {
  const page = await pageOf(kind);
  await page.locator('.window-drag').first().waitFor();
  await act(kind, 'normal');
  await test.step('通常', () => toggleMaximize(kind, true));
  await test.step('最大化', async () => {
    await act(kind, 'maximize');
    await toggleMaximize(kind, false);
  });
  for (const side of ['left', 'right'] as const) {
    await test.step(`画面の端（${side}）`, async () => {
      mouse(`Snap(${ARROW[side]})`);
      await act(kind, 'focus');
      const snapped = await act(kind);
      expect(snapped).not.toBeNull();
      expect(snapped?.width).not.toBe(NORMAL.width);
      await toggleMaximize(kind, true);
    });
  }
  await test.step('ほかのウィンドウを使っている所から', async () => {
    await act(kind, 'cover');
    await expect.poll(async () => (await act(kind))?.focused).toBe(false);
    await toggleMaximize(kind, true);
    await act(kind, 'uncover');
  });
  await test.step('最小化', async () => {
    await click(kind, 'minus');
    await expect.poll(async () => (await act(kind))?.minimized).toBe(true);
    await act(kind, 'restore');
    await expectButtonsReachable(kind);
  });
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await prepare();
  app = await _electron.launch({
    args: [`--user-data-dir=${path.join(work, 'data')}`, repo],
    env: {
      ...process.env,
      NODE_OPTIONS: '',
      NODE_ENV: 'development',
      PORT: '3000',
    },
  });
  const page = await app.firstWindow();
  await page.getByTestId('gallery-day').first().waitFor({ timeout: 60_000 });
});

test.afterAll(async () => {
  await app?.close();
  if (work) {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('一覧のボタンを押せる', async () => {
  test.setTimeout(180_000);
  await checkEveryState('list');
  await click('list', 'settings');
  const page = await pageOf('list');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('写真のウィンドウのボタンを押せる', async () => {
  test.setTimeout(180_000);
  await (
    await pageOf('list')
  )
    .getByTestId('gallery-scroll')
    .locator('img')
    .last()
    .click();
  await checkEveryState('viewer');
  await click('viewer', 'x');
  await expect.poll(() => act('viewer')).toBeNull();
});

test('閉じるボタンで一覧が閉じる', async () => {
  await act('list', 'focus');
  await click('list', 'x');
  await expect
    .poll(() => act('list').catch(() => null), { timeout: 15_000 })
    .toBeNull();
});
