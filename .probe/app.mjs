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
const COUNT = Number(process.env.PHOTOS ?? 16);
const DAYS = Number(process.env.DAYS ?? 6);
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
  colorScheme: 'no-override',
  executablePath: require('electron'),
  args: ['--ignore-gpu-blocklist', `--user-data-dir=${data}`, repo],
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
const shot = (name) => {
  execFileSync('screencapture', ['-x', path.join(out, `${name}.png`)]);
};
const js = (theme, css, panel) =>
  page.evaluate(
    ([c, p]) => {
      document.querySelector('#probe')?.remove();
      const st = document.createElement('style');
      st.id = 'probe';
      st.textContent = c;
      document.head.append(st);
      document.querySelector('#panel')?.remove();
      if (p) {
        const d = document.createElement('div');
        d.id = 'panel';
        d.style.cssText =
          'position:fixed;left:218px;top:52px;right:0;bottom:0;z-index:-1;border-top-left-radius:12px;background:hsl(var(--background));';
        document.body.prepend(d);
      }
    },
    [css, panel],
  );
await inMain(({ nativeTheme, app: a }) => {
  console.log(a.getVersion());
  return nativeTheme.prefersReducedTransparency;
}).then((r) => console.log('reduced', r));
const PHOTO = fs
  .readFileSync(path.join(repo, 'src/design/visit-1.webp'))
  .toString('base64');
const backs = {
  photo: `url(data:image/webp;base64,${PHOTO}) center/cover`,
  color:
    'radial-gradient(circle at 20% 20%,#ff5f6d,transparent 40%),radial-gradient(circle at 80% 30%,#24c6dc,transparent 45%),radial-gradient(circle at 50% 90%,#ffc371,transparent 45%),#514a9d',
  black: '#000',
  white: '#fff',
};
const back = (css) =>
  inMain(async ({ BrowserWindow, screen }, c) => {
    globalThis.backdrop?.destroy();
    const b = new BrowserWindow({
      ...screen.getPrimaryDisplay().bounds,
      frame: false,
      show: false,
      roundedCorners: false,
      hasShadow: false,
      enableLargerThanScreen: true,
    });
    globalThis.backdrop = b;
    await b.loadURL(
      `data:text/html,${encodeURIComponent(`<body style="margin:0;height:100vh;background:${c}">`)}`,
    );
    b.showInactive();
    const w = BrowserWindow.getAllWindows().toSorted((p, q) => p.id - q.id)[0];
    w.setBounds({ x: 80, y: 70, width: 860, height: 600 });
    w.moveTop();
    w.focus();
  }, css);
const theme = async (t) => {
  await page.evaluate((x) => {
    localStorage.setItem('theme', x);
  }, t);
  await page.reload();
  await page.waitForSelector('[data-testid="gallery-day"]');
  await inMain(({ nativeTheme }, x) => {
    nativeTheme.themeSource = x;
  }, t);
  await wait(2500);
};

console.log(
  JSON.stringify(await inMain(({ app: a }) => a.getGPUFeatureStatus())),
);
export const cpu = () =>
  execFileSync('ps', ['-Ao', 'time,comm'], { encoding: 'utf8' })
    .split('\n')
    .filter((l) => /WindowServer|Electron/.test(l))
    .reduce(
      (o, l) => {
        const [, m, sec] = /(\d+):([\d.]+)/.exec(l);
        o[/WindowServer/.test(l) ? 'ws' : 'app'] +=
          Number(m) * 60 + Number(sec);
        return o;
      },
      { ws: 0, app: 0 },
    );
export const scroll = () =>
  page.evaluate(
    () =>
      new Promise((done) => {
        const s = document.querySelector('[data-testid="gallery-scroll"]');
        const start = performance.now();
        let y = 0;
        let v = 12;
        const f = () => {
          y += v;
          if (y > s.scrollHeight - s.clientHeight || y < 0) v = -v;
          s.scrollTop = y;
          if (performance.now() - start < 6000) requestAnimationFrame(f);
          else done(0);
        };
        f();
      }),
  );

export const click = async (sel) => {
  await page.locator(sel).first().click();
  await wait(1500);
};
const loaded = () =>
  page
    .waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="gallery-scroll"] img')]
          .slice(0, 8)
          .every((m) => m.complete && m.naturalWidth > 0),
      null,
      { timeout: 15000 },
    )
    .catch((e) => console.log(e.message));
for (const t of ['dark', 'light']) {
  await theme(t);
  for (const bn of ['photo', 'black', 'white']) {
    await back(backs[bn]);
    if (tag === 'after') await js(t, '', false);
    await loaded();
    await wait(3000);
    shot(`${tag}-${t}-${bn}-b`);
    if (tag === 'after') {
      await js(t, '', 'A');
      await wait(1500);
      shot(`${tag}-${t}-${bn}-a`);
    }
  }
}
{
  await theme('dark');
  await back(backs.photo);
  await page
    .locator('[data-testid="gallery-scroll"] img')
    .nth(1)
    .click({ timeout: 3000 })
    .catch((e) => console.log(e.message));
  await wait(3500);
  shot(`${tag}-viewer`);
  await inMain(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows())
      if (w.webContents.getURL().includes('#viewer')) w.close();
  });
}

if (tag === 'after') {
  const list = (fn, arg) =>
    app.evaluate(
      ({ BrowserWindow }, [f, a]) =>
        // eslint-disable-next-line no-eval
        eval(f)(
          BrowserWindow.getAllWindows()
            .filter(
              (w) =>
                w.webContents.getURL().includes('index.html') ||
                w.webContents.getURL().includes('localhost'),
            )
            .toSorted((p, q) => p.id - q.id)[0],
          a,
        ),
      [String(fn), arg],
    );
  const pad = () =>
    page.evaluate(() =>
      [
        getComputedStyle(document.querySelector('.album-toolbar')).paddingLeft,
        getComputedStyle(document.body, '::after').backgroundSize,
        devicePixelRatio,
      ].join(' | '),
    );
  await theme('dark');
  await back(backs.black);
  await wait(2000);
  console.log('normal', await pad());
  await list((w) => w.webContents.setZoomFactor(0.8));
  await wait(1500);
  console.log('zoom 0.8', await pad());
  shot('after-zoom80');
  await list((w) => w.webContents.setZoomFactor(1.25));
  await wait(1500);
  console.log('zoom 1.25', await pad());
  shot('after-zoom125');
  await list((w) => w.webContents.setZoomFactor(1));
  await list((w) => w.setFullScreen(true));
  await wait(4000);
  console.log('fullscreen', await pad());
  shot('after-fullscreen');
  await list((w) => w.setFullScreen(false));
  await wait(4000);
  console.log('back', await pad());
  shot('after-fullscreen-back');
  await inMain(({ nativeTheme }) => {
    nativeTheme.themeSource = 'system';
  });
  await page
    .locator('[data-testid="gallery-scroll"] img')
    .nth(1)
    .click({ timeout: 3000 })
    .catch((e) => console.log(e.message));
  await wait(3500);
  shot('after-viewer-light-os');
  await list((w) => {
    w.focus();
  });
  await wait(1500);
  shot('after-viewer-light-os-inactive');
  await inMain(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows())
      if (w.webContents.getURL().includes('#viewer')) w.close();
  });
  execFileSync('osascript', [
    '-e',
    'tell application "System Events" to tell appearance preferences to set dark mode to true',
  ]);
  await page.evaluate(() => localStorage.setItem('theme', 'light'));
  await page.reload();
  await wait(4000);
  shot('after-light-on-dark-os');
  execFileSync('open', ['-a', 'Finder', '/']);
  await wait(2500);
  shot('after-light-on-dark-os-inactive');
}
await theme('dark');
await back(backs.photo);
await wait(1500);
for (let round = 0; round < 6; round++) {
  const p = cpu();
  await scroll();
  const q = cpu();
  console.log(
    tag,
    'scroll',
    (q.ws - p.ws).toFixed(2),
    (q.app - p.app).toFixed(2),
  );
  await wait(500);
}
await app.close().catch(() => {});
server.close();
process.exit(0);
