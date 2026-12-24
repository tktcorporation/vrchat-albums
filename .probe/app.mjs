// 使い方: node .probe/app.mjs <アプリのリポジトリ> <画像の出力先> <名前の頭>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const [repo, out, tag] = process.argv
  .slice(2)
  .map((a, i) => (i < 2 ? path.resolve(a) : a));
const require = createRequire(path.join(repo, 'package.json'));
const { _electron } = require('@playwright/test');
const { Transformer } = require('@napi-rs/image');
const wait = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
fs.mkdirSync(out, { recursive: true });

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'albums-'));
const photos = path.join(work, 'photos');
const logs = path.join(work, 'logs');
const data = path.join(work, 'data');
for (const d of [logs, data, photos]) fs.mkdirSync(d, { recursive: true });
const pad = (n) => String(n).padStart(2, '0');
const worlds = [
  '夜のカフェテラス',
  '星見の丘',
  '雨音の図書室',
  '海辺のアトリエ',
  '金木犀の庭',
];
const art = ['library', 'visit-0', 'visit-1', 'visit-2'].map((n) =>
  fs.readFileSync(path.join(repo, `src/design/${n}.webp`)),
);
const COUNT = Number(process.env.PHOTOS ?? 8);
const DAYS = Number(process.env.DAYS ?? 3);
const pngs = [];
for (const [i, webp] of art.entries())
  pngs.push(
    await new Transformer(webp).resize(1280, i === 0 ? 960 : 720).png(),
  );
for (let day = 0; day < DAYS; day++) {
  const date = new Date(2026, 11, 20 - day);
  const ymd = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const dot = ymd.replaceAll('-', '.');
  const lines = [];
  for (let v = 0; v < 3; v++) {
    const world = (day + v) % worlds.length;
    const t = `${dot} ${pad(20 + v)}:00:05 Log        -  [Behaviour]`;
    lines.push(
      `${t} Joining wrld_00000000-0000-4000-8000-00000000000${world}:1234${v}~hidden(usr_00000000-0000-4000-8000-000000000001)~region(jp)`,
      `${t} Joining or Creating Room: ${worlds[world]}`,
      `${t} OnPlayerJoined sample_user (usr_00000000-0000-4000-8000-000000000001)`,
    );
    const dir = path.join(photos, ymd.slice(0, 7));
    fs.mkdirSync(dir, { recursive: true });
    for (let p = 0; p < COUNT / 2; p++) {
      const pick = (day + v + p) % 4;
      fs.writeFileSync(
        path.join(
          dir,
          `VRChat_${ymd}_${pad(20 + v)}-${pad(10 + p)}-00.000_1280x${pick === 0 ? 960 : 720}.png`,
        ),
        pngs[pick],
      );
    }
  }
  fs.writeFileSync(
    path.join(logs, `output_log_${ymd}_20-00-00.txt`),
    `${lines.join('\n\n\n')}\n`,
  );
}
const version = /'([\d.]+)'/.exec(
  fs.readFileSync(path.join(repo, 'src/v2/constants/terms/version.ts'), 'utf8'),
)[1];
fs.writeFileSync(
  path.join(data, 'v0-settings.json'),
  JSON.stringify({
    termsAccepted: true,
    termsVersion: version,
    logFilesDir: logs,
    vrchatPhotoDir: photos,
    migrationNoticeShown: true,
  }),
);

const root = path.join(repo, 'src/out');
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
};
const server = http
  .createServer((q, s) => {
    const f = path.join(
      root,
      q.url === '/'
        ? 'index.html'
        : decodeURIComponent(new URL(q.url, 'http://x').pathname),
    );
    if (!f.startsWith(root) || !fs.existsSync(f)) {
      s.writeHead(404).end();
      return;
    }
    s.writeHead(200, {
      'content-type': types[path.extname(f)] ?? 'application/octet-stream',
    }).end(fs.readFileSync(f));
  })
  .listen(3000);

const log = [];
const print = console.log;
console.log = (...a) => {
  log.push(a.join(' '));
  fs.writeFileSync(path.join(out, `${tag}-log.txt`), log.join('\n'));
  print(...a);
};
const app = await _electron.launch({
  executablePath: require('electron'),
  args: [
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    `--user-data-dir=${data}`,
    repo,
  ],
  env: {
    ...process.env,
    NODE_OPTIONS: '',
    NODE_ENV: 'development',
    PORT: '3000',
  },
});
app.process().stderr?.on('data', (d) => {
  if (process.env.VERBOSE) console.error(String(d));
});
const page = await app.firstWindow();
page.on('console', (m) => {
  if (process.env.VERBOSE) console.log('[page]', m.text().slice(0, 300));
});
page.on('pageerror', (e) => {
  console.log('[pageerror]', e.message);
});
page.on('requestfailed', (r) => {
  console.log('[failed]', r.url().slice(0, 200));
});
await page.evaluate(() => {
  localStorage.setItem('theme', 'dark');
});
await page.reload();
await page
  .waitForSelector('[data-testid="gallery-day"]', {
    timeout: Number(process.env.WAIT ?? 60_000),
  })
  .catch(async (error) => {
    await page.screenshot({ path: path.join(out, `${tag}-failed.png`) });
    console.log(await page.evaluate(() => document.body.innerText));
    throw error;
  });
await wait(3000);
const inMain = (fn, arg) => app.evaluate(fn, arg);
const win = (action) =>
  inMain(({ BrowserWindow }, act) => {
    const w = BrowserWindow.getAllWindows().toSorted((p, q) => p.id - q.id)[0];
    const acts = {
      place: () => w.setBounds({ x: 120, y: 90, width: 850, height: 610 }),
      minimize: () => w.minimize(),
      restore: () => w.restore(),
      full: () => w.setFullScreen(true),
      leave: () => w.setFullScreen(false),
      read: () => 0,
    };
    acts[act]();
    return {
      max: w.isMaximized(),
      full: w.isFullScreen(),
      b: w.getBounds(),
      n: w.getNormalBounds(),
    };
  }, action);
await win('place');
await wait(800);
if (process.platform === 'win32') {
  const keys = `Add-Type -Namespace K -Name M -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);'; [K.M]::SetCursorPos(420,112); Start-Sleep -Milliseconds 200; foreach ($i in 1,2) { [K.M]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [K.M]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }`;
  for (const n of [1, 2]) {
    execFileSync('powershell', [
      '-NoProfile',
      '-EncodedCommand',
      Buffer.from(keys, 'utf16le').toString('base64'),
    ]);
    await wait(1500);
    console.log(tag, 'double click', n, JSON.stringify(await win('read')));
  }
  await page.evaluate(() => window.Main.Maximize());
  await wait(1000);
  console.log(tag, 'button', JSON.stringify(await win('read')));
}
await win('place');
await wait(800);
await page.evaluate(() => window.Main.Maximize());
await wait(1500);
await win('minimize');
await wait(1500);
await win('restore');
await wait(1500);
console.log(tag, 'after min/restore', JSON.stringify(await win('read')));
if (process.platform === 'darwin') {
  await win('full');
  await wait(3000);
  console.log(tag, 'full', JSON.stringify(await win('read')));
  await win('leave');
  await wait(3000);
  console.log(tag, 'left full', JSON.stringify(await win('read')));
}
await inMain(({ BrowserWindow, app: a }) => {
  globalThis.backdrop?.destroy();
  for (const w of BrowserWindow.getAllWindows()) w.close();
  setTimeout(() => a.quit(), 500);
}).catch(() => {});
await wait(3000);
console.log(
  tag,
  'saved',
  JSON.stringify(
    JSON.parse(fs.readFileSync(path.join(data, 'v0-settings.json'), 'utf8'))
      .windowBounds,
  ),
);
await app.close().catch(() => {});
server.close();
process.exit(0);
