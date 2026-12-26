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

test('閉じるだけで、次に開くと新しい版になる', async () => {
  await openOldWithUpdateReady();
  await closeApp();

  await expect
    .poll(installedVersion, { timeout: 15_000 })
    .toContain(versionOf('new'));
  // 閉じたのに開くことはない
  await wait(5_000);
  expect(runningPids()).toBe('');

  startApp();
  await expect.poll(runningVersion, { timeout: 60_000 }).toBe(versionOf('new'));
});

for (const delayMs of [0, 300, 1_000]) {
  test(`閉じて ${delayMs} ミリ秒後に開き直しても、開いたアプリは終わらない`, async () => {
    await openOldWithUpdateReady();
    // 終わった直後に開き直せるよう、閉じるのも開くのも 1 回の PowerShell で済ませる
    powershell(
      `(Get-Process VRChatAlbums | Where-Object MainWindowHandle -ne 0).CloseMainWindow(); while (Get-Process VRChatAlbums -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 5 }; Start-Sleep -Milliseconds ${delayMs}; ${startAppCommand}`,
    );
    await expect.poll(runningPids, { timeout: 30_000 }).not.toBe('');
    const opened = runningPids();

    // 切り替えは、アプリが開いていれば 5 秒ほどで諦める
    await wait(15_000);
    expect(runningPids()).toBe(opened);
    expect(installerCount()).toBe(0);

    // 開き直しが先で切り替わらなかったときは、次に閉じたときに切り替わる
    console.log(`${delayMs} ms: ${await runningVersion()}`);
    await closeApp();
    await expect
      .poll(installedVersion, { timeout: 15_000 })
      .toContain(versionOf('new'));
  });
}

test('「再起動して更新」を押すと、新しい版で開き直す', async () => {
  await openOldWithUpdateReady();
  await withPage((page) => restartButton(page).click());

  await expect
    .poll(installedVersion, { timeout: 15_000 })
    .toContain(versionOf('new'));
  await expect.poll(runningPids, { timeout: 15_000 }).not.toBe('');
});

test('PC の終了などで切り替えずに終わっても、次に開くと新しい版になる', async () => {
  await openOldWithUpdateReady();
  powershell('Get-Process VRChatAlbums | Stop-Process -Force');
  await wait(3_000);
  expect(installedVersion()).toContain(versionOf('old'));

  startApp();
  await expect
    .poll(installedVersion, { timeout: 30_000 })
    .toContain(versionOf('new'));
  await expect.poll(runningPids, { timeout: 15_000 }).not.toBe('');
  await closeApp();
});

// 開き直したアプリを終わらせるのは、始めのうちは新しい版のインストーラ、その後は古い版のアンインストーラ
for (const [moment, awaited] of [
  ['インストーラが動く直前の', null],
  ['インストーラが動き始めた', 'VRChatAlbums-Setup*'],
  ['古い版を消し始める', 'old-uninstaller*'],
] as const) {
  test(`閉じたときに裏で入れ替える版から上がる途中、${moment}ときに開き直しても、入れ替えの後にアプリが開く`, async () => {
    installOld();
    if (awaited === null) {
      startApp();
    }
    // 利用者名に ' があると、インストーラの作業場所にも ' が入る
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "o'brien-"));
    // 0.36.1 までの版が、閉じたときに渡す引数
    spawn(installer('new'), ['--updated', '/S'], {
      detached: true,
      env: { ...process.env, TEMP: temp, TMP: temp },
      stdio: 'ignore',
    }).unref();
    if (awaited !== null) {
      // 1 回で済ませる。PowerShell を起動し直す間に、古い版の本体が消えることがある
      powershell(
        `while (-not (Get-Process '${awaited}' -ErrorAction SilentlyContinue)) { Start-Sleep -Milliseconds 50 }; ${startAppCommand}`,
      );
    }

    await expect
      .poll(() => (installerCount() === 0 ? installedVersion() : ''), {
        timeout: 120_000,
      })
      .toContain(versionOf('new'));
    await expect.poll(runningPids, { timeout: 60_000 }).not.toBe('');
    await closeApp();
  });
}

test('アンインストールすると、用意した版も残らない', async () => {
  await openOldWithUpdateReady();
  await closeApp();
  await expect
    .poll(installedVersion, { timeout: 15_000 })
    .toContain(versionOf('new'));
  expect(
    powershell(
      `(Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* | Where-Object DisplayName -like 'VRChatAlbums*').DisplayVersion`,
    ),
  ).toBe(versionOf('new'));

  execFileSync(path.join(installDir, 'Uninstall VRChatAlbums.exe'), ['/S']);
  await expect
    .poll(
      () =>
        ['', '.next', '.old'].filter((suffix) =>
          fs.existsSync(`${installDir}${suffix}`),
        ),
      { timeout: 60_000 },
    )
    .toEqual([]);
});
