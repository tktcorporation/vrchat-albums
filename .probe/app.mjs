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
  args: [`--user-data-dir=${data}`, repo],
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


const cs = fs.readFileSync(path.join(import.meta.dirname, 'win.cs'), 'utf8');
fs.writeFileSync(path.join(work, 'win.cs'), cs);
const ps = (body) =>
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Add-Type -Path '${path.join(work, 'win.cs')}'; [P]::Aware(); ${body}`,
    ],
    { encoding: 'utf8' },
  ).trim();
const shot = (name) =>
  ps(
    `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=New-Object System.Drawing.Rectangle 0,0,1920,1080; $i=New-Object System.Drawing.Bitmap 1920,1080; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0,0,0,0,$b.Size); $i.Save('${path.join(out, `${tag}-${name}.png`)}')`,
  );
const run = (kind, op, arg) =>
  app.evaluate(
    ({ BrowserWindow, screen }, [k, o, a]) => {
      const w = BrowserWindow.getAllWindows()
        .toSorted((p, q) => p.id - q.id)
        .find((x) => x.webContents.getURL().includes('#viewer') === (k === 'viewer'));
      if (!w) return { gone: true };
      if (o === 'focus') { w.show(); w.moveTop(); w.focus(); }
      if (o === 'bounds') w.setBounds(a);
      if (o === 'restore') w.restore();
      if (o === 'unmax') w.unmaximize();
      const b = w.getContentBounds();
      return {
        max: w.isMaximized(), min: w.isMinimized(), vis: w.isVisible(), foc: w.isFocused(),
        b, scale: screen.getPrimaryDisplay().scaleFactor,
        px: screen.dipToScreenRect(w, b),
      };
    },
    [kind, op, arg],
  );
const pages = () => ({
  list: app.windows().find((p) => !p.url().includes('#viewer')),
  viewer: app.windows().find((p) => p.url().includes('#viewer')),
});
/** ボタンの中心を、画面の物理ピクセルで返す */
const points = async (kind) => {
  const st = await run(kind);
  const rects = await pages()[kind].evaluate(() => {
    const at = (sel) => {
      const e = [...document.querySelectorAll(sel)].map((x) => x.closest('button')).filter(Boolean).at(-1);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    };
    return { min: at('.lucide-minus'), max: at('.lucide-square'), close: at('button > .lucide-x'), settings: at('.lucide-settings'), bar: [260, 26] };
  });
  return Object.fromEntries(
    Object.entries(rects).filter(([, r]) => r).map(([n, [x, y]]) => [n, [Math.round(st.px.x + x * st.scale), Math.round(st.px.y + y * st.scale)]]),
  );
};
const HT = { '-1': 'TRANSPARENT', 0: 'NOWHERE', 1: 'CLIENT', 2: 'CAPTION', 3: 'SYSMENU', 8: 'MINBUTTON', 9: 'MAXBUTTON', 12: 'TOP', 14: 'TOPRIGHT', 20: 'CLOSE', 11: 'RIGHT' };
const hits = async (kind, name) => {
  const p = await points(kind);
  const o = ps(Object.entries(p).map(([n, [x, y]]) => `'${n}=' + [P]::Hit(${x},${y})`).join('; '));
  console.log(tag, kind, name, 'HIT', o.split(/\s+/).map((l) => { const [n, v] = l.split('='); return `${n}:${HT[v] ?? v}`; }).join(' '));
  return p;
};
const click = async (kind, button) => {
  const p = await points(kind);
  ps(`[P]::Click(${p[button][0]},${p[button][1]})`);
  await wait(1200);
  return run(kind);
};
const check = (kind, name, ok) => console.log(tag, kind, name, ok ? 'OK' : 'NG');
const main = async (kind) => {
  await run(kind, 'focus');
  await run(kind, 'bounds', { x: 90, y: 60, width: 1000, height: 640 });
  await wait(1500);
  shot(`${kind}-normal`);
  await hits(kind, 'normal');
  check(kind, 'normal/maximize', (await click(kind, 'max')).max);
  await run(kind, 'focus');
  if (!(await run(kind)).max) await app.evaluate(({ BrowserWindow }, k) => { for (const w of BrowserWindow.getAllWindows()) if (w.webContents.getURL().includes('#viewer') === (k === 'viewer')) w.maximize(); }, kind);
  await wait(1200);
  shot(`${kind}-max`);
  await hits(kind, 'maximized');
  check(kind, 'maximized/restore', !(await click(kind, 'max')).max);
  await run(kind, 'unmax');
  await wait(800);
  check(kind, 'normal/minimize', (await click(kind, 'min')).min);
  await run(kind, 'restore');
  await run(kind, 'focus');
  await wait(1000);
  await hits(kind, 'after-minimize');
  for (const [side, vk] of [['left', 0x25], ['right', 0x27]]) {
    await run(kind, 'focus');
    ps(`[P]::Win(${vk})`);
    await wait(1500);
    ps('[P]::Key(0x1B)');
    await run(kind, 'focus');
    await wait(500);
    shot(`${kind}-snap-${side}`);
    console.log(tag, kind, side, JSON.stringify((await run(kind)).b));
    await hits(kind, `snap-${side}`);
    check(kind, `snap-${side}/maximize`, (await click(kind, 'max')).max);
    await run(kind, 'unmax');
    await run(kind, 'bounds', { x: 90, y: 60, width: 1000, height: 640 });
    await wait(800);
  }
  if (kind === 'list') {
    await click(kind, 'settings');
    check(kind, 'normal/settings', await pages().list.evaluate(() => Boolean(document.querySelector('[role=dialog]'))));
    await pages().list.keyboard.press('Escape');
    await wait(600);
  }
  // 別のウィンドウを使っている所から、いきなり押す（更新の後の起動で、後ろに開いたときも同じ形になる）
  ps("Start-Process notepad; Start-Sleep 2; [P]::Win(0x25)");
  await run(kind, 'bounds', { x: 90, y: 60, width: 1000, height: 640 });
  await app.evaluate(({ BrowserWindow }, k) => { for (const w of BrowserWindow.getAllWindows()) if (w.webContents.getURL().includes('#viewer') === (k === 'viewer')) { w.setAlwaysOnTop(true); w.setAlwaysOnTop(false); } }, kind);
  await wait(800);
  console.log(tag, kind, 'focused', (await run(kind)).foc);
  await hits(kind, 'inactive');
  check(kind, 'inactive/maximize', (await click(kind, 'max')).max);
  ps('Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force');
  await run(kind, 'unmax');
  await run(kind, 'focus');
  await run(kind, 'bounds', { x: 90, y: 60, width: 1000, height: 640 });
  await wait(1000);
};
console.log(os.release(), JSON.stringify(await run('list')));
await main('list');
await pages().list.locator('[data-testid="gallery-scroll"] img').nth(1).click({ timeout: 5000 });
await wait(4000);
await main('viewer');
const v = await click('viewer', 'close');
check('viewer', 'normal/close', v.gone || !v.vis);
await run('list', 'focus');
await wait(800);
const l = await click('list', 'close').catch(() => ({ gone: true }));
check('list', 'normal/close', l.gone || !l.vis);
await app.close().catch(() => {});
server.close();
process.exit(0);
