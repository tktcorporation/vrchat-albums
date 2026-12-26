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

test.skip(
  process.platform !== 'win32' || fixtures === '',
  'インストーラを用意した Windows の CI だけで走らせるテスト',
);
test.describe.configure({ mode: 'default', retries: 0, timeout: 120_000 });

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

/** 開いたアプリの画面につなぐ番号。終わった直後のアプリの番号は使えないことがあるので、開くたびに変える */
let debugPort = 9333;

/**
 * 利用者がアイコンから開いたときと同じく、テストやインストーラの子ではないプロセスとして始める。
 * ショートカットから開くと、現在のフォルダはインストール先になる。スタートアップや更新の後の開き直しでは別の場所になる
 */
const startAppCommand = (directory = installDir): string => {
  debugPort += 1;
  return `Start-Process '${exe}' -WorkingDirectory '${directory}' -ArgumentList '--remote-debugging-port=${debugPort}'`;
};

const startApp = (directory = installDir): void => {
  powershell(startAppCommand(directory));
};

/** アプリの画面につなぐ。閉じるのは接続だけで、アプリは動き続ける */
const withPage = async (run: (page: Page) => Promise<void>): Promise<void> => {
  let browser: Browser | undefined;
  await expect(async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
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

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const file = path.join(
      fixtures,
      'new',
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
const openOldWithUpdateReady = async (
  directory = installDir,
): Promise<void> => {
  await closeApp();
  // 閉じたアプリの切り替えが動いている間は、別のインストーラは何もせずに終わる
  await expect.poll(installerCount, { timeout: 30_000 }).toBe(0);
  installOld();
  startApp(directory);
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


for (let index = 0; index < 10; index += 1) {
  const spin = index * 5;
  test(`race ${index} +${spin}ms`, async () => {
    await openOldWithUpdateReady();
    powershell(
      `(Get-Process VRChatAlbums | Where-Object MainWindowHandle -ne 0).CloseMainWindow(); while (-not (Get-Process VRChatAlbums-Setup* -ErrorAction SilentlyContinue)) { }; $s=[Diagnostics.Stopwatch]::StartNew(); while ((Test-Path '${installDir}.next') -and -not (Test-Path '${installDir}.next\\switching-*')) { }; $t=[Diagnostics.Stopwatch]::StartNew(); while ($t.ElapsedMilliseconds -lt ${spin}) {}; $p=[Diagnostics.Process]::new(); $p.StartInfo.FileName='${exe}'; $p.StartInfo.UseShellExecute=$true; $p.StartInfo.WorkingDirectory='${os.tmpdir()}'; $p.StartInfo.Arguments='--remote-debugging-port=${(debugPort += 1)}'; for ($i=0; $i -lt 200; $i++) { try { [void]$p.Start(); break } catch { Start-Sleep -Milliseconds 1 } }; "misses=$i"`,
    );
    await expect.poll(runningPids, { timeout: 30_000 }).not.toBe('');
    const opened = runningPids();
    await wait(7_000);
    const same = opened === runningPids();
    const version = same ? await runningVersion() : 'GONE';
    console.log(`RACE ${index} spin=${spin} same=${same} running=${version} installed=${installedVersion()} dirs=${['', '.next', '.old'].map((x) => `${x}:${fs.existsSync(installDir + x)}`).join(',')}`);
    expect(installedVersion()).toContain(version);
  });
}
