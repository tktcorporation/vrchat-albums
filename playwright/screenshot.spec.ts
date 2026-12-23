import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron, expect, type Page, test } from '@playwright/test';
import consola from 'consola';

// ESモジュール環境で__dirnameの代わりに使用
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Constants
const XVFB_STARTUP_DELAY_MS = 1000; // Xvfb起動待機時間
const SERVER_CHECK_INTERVAL_MS = 1000; // サーバーチェック間隔
const SERVER_MAX_ATTEMPTS = 10; // サーバーチェック最大試行回数
const MEMORY_LIMIT_MB = process.env.PLAYWRIGHT_MAX_MEMORY ?? '4096'; // メモリ上限設定

const launchElectronApp = async () => {
  // Start Xvfb if not running
  const { execSync } = await import('node:child_process');
  try {
    execSync('pidof Xvfb', { stdio: 'ignore' });
    console.log('Xvfb is already running');
  } catch {
    console.log('Starting Xvfb...');
    execSync('Xvfb :99 -screen 0 1024x768x24 > /dev/null 2>&1 &', {
      shell: '/bin/bash',
    });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, XVFB_STARTUP_DELAY_MS);
    }); // Wait for Xvfb to start
  }

  // 開発サーバーが起動するまで待つ（Playwrightのwebserver設定が処理する）
  // ただし、念のため確認する
  const waitForServer = async (
    url: string,
    maxAttempts = SERVER_MAX_ATTEMPTS,
  ) => {
    console.log('Checking if development server is ready...');
    for (let i = 0; i < maxAttempts; i++) {
      try {
        const response = await fetch(url);
        if (response.ok || response.status === 304) {
          console.log('Development server is ready');
          return true;
        }
      } catch {
        // サーバーがまだ起動していない
        console.log(`Waiting for server... (attempt ${i + 1}/${maxAttempts})`);
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, SERVER_CHECK_INTERVAL_MS);
      });
    }
    // webServerの設定があるので、サーバーは起動しているはず
    console.warn('Could not verify development server, but proceeding anyway');
    return true;
  };

  // 開発サーバーの起動を確認（オプショナル）
  await waitForServer('http://localhost:3000');

  // Launch Electron app with increased memory
  const electronApp = await _electron.launch({
    args: [
      '--no-sandbox',
      `--max-old-space-size=${MEMORY_LIMIT_MB}`,
      `--js-flags=--max-old-space-size=${MEMORY_LIMIT_MB}`,
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--enable-logging',
      '--log-level=0',
      // Disable crash reporter to prevent GLib-GObject errors from killing the process
      '--disable-breakpad',
      path.join(__dirname, '../main/index.cjs'),
    ],
    env: {
      ...process.env,
      PLAYWRIGHT_TEST: 'true',
      PLAYWRIGHT_STORE_HASH: Date.now().toString(),
      NODE_ENV: 'development', // 開発モードを強制
      PORT: '3000', // 開発サーバーのポート
      NODE_OPTIONS: `--max-old-space-size=${MEMORY_LIMIT_MB}`, // Node.js環境変数でもメモリ制限を設定
      ELECTRON_ENABLE_LOGGING: '1', // Enable Electron logging
      G_SLICE: 'always-malloc', // Fix GLib memory issues
      G_DEBUG: '', // Suppress GLib debug output
      GDK_BACKEND: 'x11', // Force X11 backend
      GTK_THEME: 'Adwaita', // Set a default GTK theme
      LIBGL_ALWAYS_SOFTWARE: '1', // Force software rendering
      DISPLAY: ':99', // Virtual display
      // Prevent Electron from creating native dialogs that may cause GTK issues
      ELECTRON_NO_ATTACH_CONSOLE: '1',
      // Disable hardware acceleration to avoid GPU-related crashes
      ELECTRON_DISABLE_GPU: '1',
      // Force libvips to use single thread to avoid GObject conflicts with GTK
      VIPS_CONCURRENCY: '1',
      // Disable GTK accessibility to prevent D-Bus issues
      GTK_A11Y: 'none',
      NO_AT_BRIDGE: '1',
      // Prevent Glib extra module loading
      GIO_EXTRA_MODULES: '',
      // Suppress GTK warning messages
      GTK_DEBUG: 'no-css-validation',
      // libvips settings to avoid GLib-GObject conflicts
      VIPS_MAX_THREADS: '1',
      VIPS_NOVECTOR: '1',
      // Force Sharp to use bundled libvips (avoids system libvips/GTK conflicts)
      SHARP_IGNORE_GLOBAL_LIBVIPS: '1',
    },
  });

  // Capture process output
  electronApp.process().stdout?.on('data', (data) => {
    console.log(`[Electron stdout] ${data}`);
  });

  electronApp.process().stderr?.on('data', (data) => {
    console.error(`[Electron stderr] ${data}`);
  });

  return electronApp;
};

const screenshotPath = (title: string, suffix: string) => {
  return path.join(__dirname, './previews', `${title}-${suffix}.png`);
};

// スクリーンショット撮影の成功を追跡（テストごとにリセット）
let screenshotsTaken: Set<string>;

const screenshot = async (page: Page, title: string, suffix: string) => {
  const filePath = screenshotPath(title, suffix);
  try {
    await page.screenshot({ path: filePath });
    const now = new Date().toISOString().split('T')[1].split('.')[0];
    consola.log(`[${now}]: screenshot: ${filePath}`);
    screenshotsTaken.add(suffix);
  } catch (error) {
    console.error(`Failed to take screenshot ${suffix}:`, error);
    throw new Error(`Screenshot failed: ${suffix}`, { cause: error });
  }
};

/**
 * 設定モーダルを開いて表示タブとフォルダタブのスクショを撮り、モーダルを閉じる。
 * JA ロケール前提 (AppHeader の aria-label が t('common.settings') で "設定")。
 * モーダル内スコープ ([role="dialog"]) でセレクタを限定することで、
 * セットアップ画面の同名セレクタとの誤マッチを防ぐ。
 */
const captureSettingsPaths = async (page: Page, title: string) => {
  const settingsButton = await page.waitForSelector('[aria-label="設定"]', {
    timeout: 5000,
  });
  await settingsButton.click();
  await page.waitForSelector('[role="dialog"] nav button', { timeout: 5000 });
  await page.waitForTimeout(300);
  await screenshot(page, title, 'settings-display');
  await page
    .locator('[role="dialog"] nav button', { hasText: 'フォルダ' })
    .click();
  // Radix Dialog のフェードイン完了とパス設定要素の表示を待つ
  const dialogPhotoInput =
    '[role="dialog"] [aria-label="input-写真ディレクトリ"]';
  await page.waitForSelector(dialogPhotoInput, {
    timeout: 5000,
    state: 'visible',
  });
  await screenshot(page, title, 'settings-paths');
  // 後続の操作に副作用を残さないためモーダルを確実に閉じる
  await page.keyboard.press('Escape');
  await page.waitForSelector(dialogPhotoInput, {
    state: 'hidden',
    timeout: 5000,
  });
};

const TIMEOUT = 60000; // Increased timeout to 60 seconds

test.setTimeout(TIMEOUT);

test('各画面でスクショ', async () => {
  // スクリーンショット追跡をリセット
  screenshotsTaken = new Set();

  // Launch Electron app.
  console.log('Launching Electron app...');
  const electronApp = await launchElectronApp();
  console.log('Electron app launched, waiting for first window...');

  // Get the first window that the app opens, wait if necessary.
  const page = await electronApp.firstWindow({ timeout: 30000 });

  // 開発サーバーが完全に起動するまで待つ
  await page.waitForTimeout(5000);

  // Listen for critical errors only
  page.on('pageerror', (error) => {
    console.error('[Page Error]', error.message);
  });

  page.on('close', () => {
    console.error('[Page Closed] The page was closed unexpectedly');
  });

  page.on('crash', () => {
    console.error('[Page Crashed] The page crashed');
  });

  const title = await page.title();

  // Print the title.
  console.log(title);

  // await page.evaluate((routerPath) => {
  //   window.history.pushState({}, '', routerPath);
  //   window.location.href = `#${routerPath}`;
  // }, routerPath);

  // タイムアウト処理の調整
  const timeoutDecreaseTwo = TIMEOUT - 5000;
  void Promise.race([
    new Promise<void>((resolve) => {
      setTimeout(resolve, timeoutDecreaseTwo);
    }),
    new Promise((_resolve, reject) => {
      setTimeout(() => {
        void (async () => {
          await screenshot(page, title, 'timeout');
          reject(new Error('Timeout'));
        })();
      }, timeoutDecreaseTwo);
    }),
  ]);

  await screenshot(page, title, 'initial');

  // 「同意する」が表示されればクリック、表示されなければ次へ進む
  await page.waitForTimeout(1000);
  const isTermsButtonVisible = await page.isVisible('text=同意する');
  if (isTermsButtonVisible) {
    console.log('Terms button found, clicking...');
    await screenshot(page, title, 'terms');
    await page.click('text=同意する');
    await page.waitForTimeout(1000);
  } else {
    consola.log('「同意する」ボタンが表示されていません');
  }

  // 同意すると読み込みが始まり、終わると初期セットアップ画面かギャラリーが出る
  console.log('Waiting for setup or main screen...');
  await page
    .waitForSelector('input[type="text"], [data-testid="gallery-day"]', {
      timeout: 30_000,
    })
    .catch(() => {
      console.log('Neither setup nor main screen appeared within the timeout');
    });
  await screenshot(page, title, 'debug-current-state');

  // 入力フィールドがあるか確認
  const hasInput = (await page.locator('input[type="text"]').count()) > 0;
  if (hasInput) {
    console.log('Found input fields, assuming setup screen');
    await screenshot(page, title, 'setup');
  } else {
    // メイン画面の可能性
    const hasMainContent =
      (await page.locator('[data-testid="gallery-day"]').count()) > 0;
    if (hasMainContent) {
      console.log('Main screen already loaded, skipping setup');
      await screenshot(page, title, 'main-already-loaded');
      await captureSettingsPaths(page, title);
      // Exit app.
      await electronApp.close();
      return;
    }
  }

  // VRChatログファイルディレクトリの入力フィールドを選択
  try {
    const logFileInput = await page.waitForSelector(
      '[aria-label="input-VRChatログファイルディレクトリ"]',
      { timeout: 5000 },
    );
    await logFileInput.click();
    // まず全部消す
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Delete');
    // パスを入力
    await page.keyboard.type(path.join(__dirname, '../debug/logs'));
    const submitButton = await page.waitForSelector(
      '[aria-label="送信-VRChatログファイルディレクトリ"]',
    );
    await submitButton.click();

    // 写真ディレクトリも設定
    const photoFileInput = await page.waitForSelector(
      '[aria-label="input-写真ディレクトリ"]',
    );
    await photoFileInput.click();
    // まず全部消す
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Delete');
    // パスを入力
    await page.keyboard.type(path.join(__dirname, '../debug/photos/VRChat'));
    const photoSubmitButton = await page.waitForSelector(
      '[aria-label="送信-写真ディレクトリ"]',
    );
    await photoSubmitButton.click();

    const 設定を確認して続けるButton = await page.waitForSelector(
      'text=設定を確認して続ける',
    );

    // クリック前にページのクローズイベントをリッスン
    let pageClosedDuringSetup = false;
    page.once('close', () => {
      console.error(
        '[CRITICAL] Page closed immediately after clicking setup button',
      );
      pageClosedDuringSetup = true;
    });

    await 設定を確認して続けるButton.click();

    // 設定送信後の処理を待つ
    console.log('Waiting for setup to complete...');

    // ページがすぐに閉じた場合のチェック
    if (pageClosedDuringSetup) {
      throw new Error(
        'Page closed immediately after setup button click - likely a crash during initialization',
      );
    }

    // 短い待機でページの状態を確認
    await page.waitForTimeout(500);

    if (page.isClosed()) {
      throw new Error('Page closed during setup initialization');
    }

    await page.waitForTimeout(2500); // 残りの待機時間
  } catch (error) {
    console.log('Setup fields not found, app might be already configured');
    console.log('Error:', error);
  }

  // データ処理完了まで待機（一覧に 1 日分の区画が表示されるまで）
  try {
    console.log('Waiting for main content to load...');
    await page.waitForSelector(
      '[data-testid="gallery-day"]',
      { timeout: 30000 }, // タイムアウトを延長
    );
    await screenshot(page, title, 'logs-loaded');

    // 最後の状態をスクショ
    await page.waitForTimeout(500);
    await screenshot(page, title, 'finalized');

    // 設定モーダルを開いてパス設定画面をスクショ
    await captureSettingsPaths(page, title);
  } catch (error) {
    console.log('Failed to wait for main content, checking page status...');

    // ページがまだ開いているか確認
    const isPageClosed = page.isClosed();
    if (isPageClosed) {
      // ページがクローズされるのは異常
      throw new Error(
        'Page was unexpectedly closed during test execution (possibly due to memory issues)',
        { cause: error },
      );
    }
    // ページが開いているのにセレクタが見つからない場合もエラー
    throw new Error(
      `Failed to find main content selector after setup: ${error}`,
      { cause: error },
    );
  }

  // Exit app.
  try {
    await electronApp.close();
  } catch {
    console.log('App already closed');
  }

  // テスト終了時に必要なスクリーンショットがすべて撮影されたことを確認
  console.log('\n=== Verifying screenshots ===');
  const requiredScreenshots = [
    'initial',
    'terms',
    'debug-current-state',
    'setup',
    'logs-loaded',
    'finalized',
    'settings-display',
    'settings-paths',
  ];

  for (const name of requiredScreenshots) {
    if (!screenshotsTaken.has(name)) {
      throw new Error(`Required screenshot was not taken: ${name}`);
    }

    // ファイルも確認
    const screenshotFile = screenshotPath(title, name);
    const exists = fs.existsSync(screenshotFile);
    if (!exists) {
      throw new Error(
        `Screenshot file missing despite successful capture: ${name}`,
      );
    }
    const stats = fs.statSync(screenshotFile);
    expect(stats.size).toBeGreaterThan(0);
    console.log(`✅ ${name}: ${(stats.size / 1024).toFixed(1)} KB`);
  }

  console.log(
    `=== All ${requiredScreenshots.length} required screenshots successfully taken ===\n`,
  );
});
