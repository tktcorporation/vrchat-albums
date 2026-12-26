import { execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type Browser,
  chromium,
  expect,
  type Page,
  test,
} from '@playwright/test';

/**
 * インストールした Windows のアプリで、更新の前後にアプリがいつ終わり、いつ開くかを確かめる。
 *
 * インストーラは動いているアプリを終わらせてから入れ替えるので、入れ替えを始める時機を誤ると、
 * 利用者が開いたアプリが黙って消える。インストーラと本物のプロセスが無いと再現しない。
 *
 * `WINDOWS_UPDATE_DIR` に、`old/` と `new/` の 2 つの版のインストーラと `latest.yml` を置いて走らせる
 * （.github/workflows/windows-update.yml）。利用者の設定とインストール先を書き換えるので、CI だけで走らせる。
 */

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = process.env.WINDOWS_UPDATE_DIR ?? '';
const installDir = path.join(
  process.env.LOCALAPPDATA ?? '',
  'Programs/vrchat-albums',
);
const exe = path.join(installDir, 'VRChatAlbums.exe');
const DEBUG_PORT = 9333;

test.skip(
  process.platform !== 'win32' || fixtures === '',
  'インストーラを用意した Windows の CI だけで走らせるテスト',
);
test.describe.configure({ mode: 'serial', retries: 0, timeout: 300_000 });

const powershell = (command: string): string =>
  execFileSync('powershell', ['-NoProfile', '-Command', command], {
    encoding: 'utf8',
    timeout: 60_000,
  }).trim();

const installer = (dir: 'old' | 'new'): string => {
  const name = fs
    .readdirSync(path.join(fixtures, dir))
    .find((file) => file.endsWith('.exe'));
  if (!name) {
    throw new Error(`No installer in ${dir}`);
  }
  return path.join(fixtures, dir, name);
};

const versionOf = (dir: 'old' | 'new'): string =>
  /^version: (.+)$/m.exec(
    fs.readFileSync(path.join(fixtures, dir, 'latest.yml'), 'utf8'),
  )?.[1] ?? '';

/** インストールされている版。入れ替えの途中でファイルが無い間は空 */
const installedVersion = (): string =>
  powershell(
    `(Get-Item '${exe}' -ErrorAction SilentlyContinue).VersionInfo.FileVersion`,
  );

/** 動いているアプリの、画面を持つプロセスの ID。無ければ空 */
const runningPids = (): string =>
  powershell(
    `(Get-Process VRChatAlbums -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0).Id -join ','`,
  );

const installerCount = (): number =>
  Number(
    powershell(
      `@(Get-Process | Where-Object ProcessName -match 'VRChatAlbums.Setup|old-uninstaller').Count`,
    ),
  );

/** 利用者がアイコンから開いたときと同じく、テストやインストーラの子ではないプロセスとして始める */
// ショートカットと同じに、現在のフォルダをインストール先にして開く
const startAppCommand = `Start-Process '${exe}' -WorkingDirectory '${installDir}' -ArgumentList '--remote-debugging-port=${DEBUG_PORT}'`;

const startApp = (): void => {
  powershell(startAppCommand);
};

/** アプリの画面につなぐ。閉じるのは接続だけで、アプリは動き続ける */
const withPage = async (run: (page: Page) => Promise<void>): Promise<void> => {
  let browser: Browser | undefined;
  await expect(async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`);
    expect(browser.contexts()[0]?.pages().length).toBeGreaterThan(0);
  }).toPass({ timeout: 60_000 });
  const page = browser?.contexts()[0]?.pages()[0];
  if (!browser || !page) {
    throw new Error('The app has no window');
  }
  await run(page);
  await browser.close();
};

const restartButton = (page: Page) =>
  page
    .getByRole('button', { name: /再起動して更新|Restart to update/ })
    .first();

/** 利用者がウィンドウを閉じたときと同じ要求を送り、アプリが終わるのを待つ */
const closeApp = async (): Promise<void> => {
  powershell(
    `Get-Process VRChatAlbums -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | ForEach-Object { $_.CloseMainWindow() }; exit 0`,
  );
  await expect
    .poll(
      () =>
        powershell(
          '@(Get-Process VRChatAlbums -ErrorAction SilentlyContinue).Count',
        ),
      { timeout: 30_000 },
    )
    .toBe('0');
};

const installOld = (): void => {
  execFileSync(installer('old'), ['/S']);
  // 更新の配布元を、このテストが立てるサーバーに替える
  const { port } = server.address() as AddressInfo;
  fs.writeFileSync(
    path.join(installDir, 'resources/app-update.yml'),
    `provider: generic\nurl: http://127.0.0.1:${port}/\nupdaterCacheDirName: vrchat-albums-updater\n`,
  );
};

let server: http.Server;
let serving: 'old' | 'new' = 'old';

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const file = path.join(
      fixtures,
      serving,
      path.basename(decodeURIComponent(request.url?.split('?')[0] ?? '')),
    );
    if (!fs.existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-length': fs.statSync(file).size });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'windows-update-'));
  const [, termsVersion] =
    /'([\d.]+)'/.exec(
      fs.readFileSync(
        path.join(repo, 'src/v2/constants/terms/version.ts'),
        'utf8',
      ),
    ) ?? [];
  const userData = path.join(process.env.APPDATA ?? '', 'VRChatAlbums');
  for (const dir of [
    userData,
    path.join(work, 'logs'),
    path.join(work, 'photos'),
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(
    path.join(userData, 'v0-settings.json'),
    JSON.stringify({
      termsAccepted: true,
      termsVersion,
      logFilesDir: path.join(work, 'logs'),
      vrchatPhotoDir: path.join(work, 'photos'),
      migrationNoticeShown: true,
    }),
  );
  installOld();
});

test.afterAll(() => {
  server.close();
});

/** 古い版を入れ直して開き、新しい版の用意が済むまで待つ */
const openOldWithUpdateReady = async (): Promise<void> => {
  await closeApp();
  // 閉じたアプリの切り替えが動いている間は、別のインストーラは何もせずに終わる
  await expect.poll(installerCount, { timeout: 30_000 }).toBe(0);
  installOld();
  startApp();
  await withPage((page) =>
    expect(restartButton(page)).toBeVisible({ timeout: 120_000 }),
  );
  expect(installedVersion()).toContain(versionOf('old'));
};

/** 動いているアプリの版。アプリが自分で名乗る User-Agent から読む */
const runningVersion = async (): Promise<string> => {
  let version = '';
  await withPage(async (page) => {
    version = await page.evaluate(() => navigator.userAgent);
  });
  return /vrchat-?albums\/([\d.]+)/i.exec(version)?.[1] ?? version;
};

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });


const state = () => ({
  shortcuts: powershell(`$w=New-Object -ComObject WScript.Shell; Get-ChildItem "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs","$([Environment]::GetFolderPath('Desktop'))" -Filter *VRChatAlbums*.lnk -Recurse | ForEach-Object { $l=$w.CreateShortcut($_.FullName); "$($_.Name) -> $($l.TargetPath) exists=$(Test-Path $l.TargetPath) cwd=$($l.WorkingDirectory)" }`),
  settings: fs.readFileSync(path.join(process.env.APPDATA ?? '', 'VRChatAlbums/v0-settings.json'), 'utf8').length,
  userData: fs.readdirSync(path.join(process.env.APPDATA ?? '', 'VRChatAlbums')).join(' '),
  uninstall: powershell(`Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* | Where-Object DisplayName -like 'VRChatAlbums*' | ForEach-Object { "$($_.DisplayName) $($_.DisplayVersion) $($_.UninstallString)" }`),
  installed: installedVersion(),
});

test('公開版 0.36.1 から上がり、その次からは閉じるだけで切り替わる', async () => {
  await closeApp();
  await expect.poll(installerCount, { timeout: 60_000 }).toBe(0);
  execFileSync(path.join(process.env.PUBLIC_DIR ?? '', 'public.exe'), ['/S']);
  const { port } = server.address() as AddressInfo;
  const point = () => fs.writeFileSync(path.join(installDir, 'resources/app-update.yml'), `provider: generic\nurl: http://127.0.0.1:${port}/\nupdaterCacheDirName: vrchat-albums-updater\n`);
  point();
  console.log('A', state());
  startApp();
  await withPage((page) => expect(restartButton(page)).toBeVisible({ timeout: 120_000 }));
  const t = Date.now();
  await withPage((page) => restartButton(page).click());
  await expect.poll(installedVersion, { timeout: 120_000 }).toContain(versionOf('old'));
  await expect.poll(runningPids, { timeout: 60_000 }).not.toBe('');
  console.log('public -> staged build', Date.now() - t, 'ms');
  console.log('B', state());
  await closeApp();
  await expect.poll(installerCount, { timeout: 60_000 }).toBe(0);
  serving = 'new';
  point();
  startApp();
  await withPage((page) => expect(restartButton(page)).toBeVisible({ timeout: 120_000 }));
  await closeApp();
  await expect.poll(installedVersion, { timeout: 15_000 }).toContain(versionOf('new'));
  startApp();
  await expect.poll(runningVersion, { timeout: 60_000 }).toBe(versionOf('new'));
  console.log('C', state());
  await closeApp();
});
