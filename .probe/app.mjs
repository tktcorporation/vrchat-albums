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
const shot = (name) => {
  const f = path.join(out, `${tag}-${name}.png`);
  if (process.platform === 'darwin') execFileSync('screencapture', ['-x', f]);
  else if (process.platform === 'win32')
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${f}')`,
    ]);
  else execFileSync('import', ['-window', 'root', f]);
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
const photoUrl = `data:image/png;base64,${pngs[1].toString('base64')}`;
/** 後ろに 1 色か写真の面を敷く */
const backdrop = (css) =>
  inMain(async ({ BrowserWindow, screen }, style) => {
    globalThis.backdrop?.destroy();
    const { bounds } = screen.getPrimaryDisplay();
    const w = new BrowserWindow({
      ...bounds,
      frame: false,
      show: false,
      roundedCorners: false,
      hasShadow: false,
      backgroundColor: '#000000',
    });
    await w.loadURL(
      'data:text/html,<body style="margin:0;height:100vh"></body>',
    );
    await w.webContents.executeJavaScript(
      `document.body.style.background=${JSON.stringify(style)}`,
    );
    w.show();
    globalThis.backdrop = w;
  }, css);
const front = (index) =>
  inMain(({ BrowserWindow, screen }, i) => {
    const wins = BrowserWindow.getAllWindows()
      .filter((w) => w !== globalThis.backdrop)
      .sort((a, b) => a.id - b.id);
    const w = wins[i];
    for (const o of wins) if (o !== w) o.hide();
    const { workArea } = screen.getPrimaryDisplay();
    w.setBounds({
      x: workArea.x + 50,
      y: workArea.y + 30,
      width: Math.min(900, workArea.width - 100),
      height: Math.min(640, workArea.height - 60),
    });
    w.show();
    w.moveTop();
    w.focus();
  }, index);
const setTheme = async (theme) => {
  await page.evaluate((t) => {
    localStorage.setItem('theme', t);
  }, theme);
  await page.reload();
  await page.waitForSelector('[data-testid="gallery-day"]');
  await wait(1500);
};
const covers = [
  ['black', '#000'],
  ['white', '#fff'],
  ['photo', `url(${photoUrl}) center/cover`],
];
if (process.env.MEASURE) {
  await front(0);
  await wait(1000);
  const cpu = () =>
    inMain(({ app: a }) =>
      a.getAppMetrics().map((m) => ({
        type: m.type,
        cpu: m.cpu.cumulativeCPUUsage ?? 0,
        mem: m.memory.workingSetSize,
      })),
    );
  for (const round of [1, 2, 3]) {
    const a = await cpu();
    const frames = await page.evaluate(async () => {
      const el = document.querySelector('[data-under-toolbar]');
      let n = 0;
      const t0 = performance.now();
      return new Promise((r) => {
        const step = () => {
          n++;
          const t = performance.now() - t0;
          el.scrollTop =
            ((Math.sin(t / 600) + 1) / 2) * (el.scrollHeight - el.clientHeight);
          if (t > 8000) r(n);
          else requestAnimationFrame(step);
        };
        step();
      });
    });
    const b = await cpu();
    const by = {};
    for (const m of b) by[m.type] = (by[m.type] ?? 0) + m.cpu;
    for (const m of a) by[m.type] -= m.cpu;
    console.log(
      tag,
      round,
      'frames',
      frames,
      'cpu-s',
      JSON.stringify(
        Object.fromEntries(
          Object.entries(by).map(([k, v]) => [k, +v.toFixed(2)]),
        ),
      ),
      'gpu-mem-MB',
      Math.round((b.find((m) => m.type === 'GPU')?.mem ?? 0) / 1024),
    );
  }
} else {
  for (const theme of ['dark', 'light']) {
    await setTheme(theme);
    for (const [name, css] of covers) {
      await backdrop(css);
      await front(0);
      await wait(1200);
      shot(`${theme}-${name}`);
    }
  }
  await setTheme('dark');
  await backdrop('#000');
  await front(0);
  await page.locator('[data-testid="gallery-day"] img').first().click();
  await wait(3000);
  for (const [name, css] of covers) {
    await backdrop(css);
    await front(1);
    await wait(1500);
    shot(`viewer-${name}`);
  }
  await front(0);
  // 明るいテーマでも、写真のウィンドウは暗いまま
  await inMain(() => 0);
  await page.evaluate(() => {
    localStorage.setItem('theme', 'light');
  });
  await page.reload();
  await wait(2500);
  await backdrop('#000');
  await front(1);
  await wait(1500);
  shot('viewer-lighttheme-black');
  await setTheme('dark');
  await front(0);
  const state = () =>
    inMain(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()
        .filter((x) => x !== globalThis.backdrop)
        .sort((p, q) => p.id - q.id)[0];
      return { max: w.isMaximized(), bounds: w.getBounds() };
    });
  if (process.platform === 'win32') {
    const keys = `Add-Type -Namespace K -Name B -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte a, byte b, uint c, UIntPtr d);'; [K.B]::keybd_event(0x5B,0,1,[UIntPtr]::Zero); [K.B]::keybd_event(0x25,0,1,[UIntPtr]::Zero); Start-Sleep -Milliseconds 80; [K.B]::keybd_event(0x25,0,3,[UIntPtr]::Zero); [K.B]::keybd_event(0x5B,0,3,[UIntPtr]::Zero)`;
    execFileSync('powershell', [
      '-NoProfile',
      '-EncodedCommand',
      Buffer.from(keys, 'utf16le').toString('base64'),
    ]);
    await wait(2000);
    shot('snapped');
    console.log(tag, 'snap', JSON.stringify(await state()));
    await page.keyboard.press('Escape');
    await front(0);
    await wait(500);
  }
  await page.evaluate(() => window.Main.Maximize());
  await wait(1500);
  shot('maximized');
  console.log(tag, JSON.stringify(await state()));
  await page.evaluate(() => window.Main.Maximize());
  await wait(1500);
  shot('restored');
  console.log(tag, JSON.stringify(await state()));
  await page.evaluate(() => window.Main.Maximize());
  await wait(1000);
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
