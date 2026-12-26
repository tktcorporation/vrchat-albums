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
test.describe.configure({ mode: 'default', retries: 0, timeout: 300_000 });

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


const out = process.env.DIAG_DIR ?? '';
for (const [index, delayMs] of [0, 0, 0, 20, 50, 100, 200, 400].entries()) {
  test(`race ${index} ${delayMs}`, async () => {
    await openOldWithUpdateReady();
    const port = 9400 + index;
    const start = startAppCommand.replace(String(DEBUG_PORT), String(port));
    powershell(
      `(Get-Process VRChatAlbums | Where-Object MainWindowHandle -ne 0).CloseMainWindow(); while (Get-Process VRChatAlbums -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 5 }; Start-Sleep -Milliseconds ${delayMs}; ${start}`,
    );
    await expect.poll(runningPids, { timeout: 30_000 }).not.toBe('');
    const opened = runningPids();
    await wait(8_000);
    const http9 = powershell(`try { (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:${port}/json/version -TimeoutSec 5).Content } catch { "ERR $_" }`);
    const procs = powershell(`Get-CimInstance Win32_Process -Filter "Name='VRChatAlbums.exe'" | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.ExecutablePath) $($_.CommandLine.Substring(0,[Math]::Min(260,$_.CommandLine.Length)))" }; Get-Process VRChatAlbums | Where-Object MainWindowHandle -ne 0 | ForEach-Object { "TITLE [$($_.MainWindowTitle)]" }`);
    powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $m=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($m).CopyFromScreen(0,0,0,0,$m.Size); $m.Save('${out}\\race${index}.png')`);
    console.log(`RACE ${index} delay=${delayMs} same=${opened === runningPids()} installed=${installedVersion()} dirs=${['', '.next', '.old'].map((x) => `${x}:${fs.existsSync(installDir + x)}`).join(',')}\nHTTP ${http9.replaceAll('\n', ' ')}\n${procs}`);
  });
}
