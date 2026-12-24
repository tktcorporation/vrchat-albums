// 使い方: node gpu.mjs <appDir> <profile> <variant>   描画の回数と、止まっている間に動いているアニメーションを数える
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
const WIN = process.platform === 'win32';
const [appDir, profile, variant = 'base'] = process.argv.slice(2);
const req = createRequire(path.join(appDir, 'package.json'));
const { chromium } = req('@playwright/test');
const electronPath = req('electron');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = path.join(appDir, 'src/out');
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
};
const PORT = 3100 + Math.floor(Math.random() * 800);
http
  .createServer((q, r) => {
    const u = q.url.split('?')[0];
    const p = path.join(root, u === '/' ? 'index.html' : decodeURIComponent(u));
    fs.readFile(p, (e, d) => {
      if (e) {
        r.writeHead(404);
        r.end();
      } else {
        r.writeHead(200, {
          'content-type': mime[path.extname(p)] ?? 'application/octet-stream',
        });
        r.end(d);
      }
    });
  })
  .listen(PORT);
const env = {
  ...process.env,
  PORT: String(PORT),
  PLAYWRIGHT_TEST: 'true',
  SENTRY_DSN: '',
  TMPDIR: path.join(profile, 'tmp'),
  TMP: path.join(profile, 'tmp'),
  TEMP: path.join(profile, 'tmp'),
};
for (const k of Object.keys(env)) if (/proxy/i.test(k)) delete env[k];
const DP = 9300 + Math.floor(Math.random() * 500);
const child = spawn(
  electronPath,
  [
    ...(WIN
      ? []
      : [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--ignore-gpu-blocklist',
        ]),
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost',
    `--remote-debugging-port=${DP}`,
    `--user-data-dir=${path.join(profile, 'data')}`,
    path.join(appDir, 'main/index.cjs'),
  ],
  { env, stdio: 'ignore' },
);
let b;
for (let i = 0; i < 60; i++) {
  try {
    b = await chromium.connectOverCDP(`http://127.0.0.1:${DP}`);
    break;
  } catch {
    await sleep(500);
  }
}
let page;
for (let i = 0; i < 60 && !page; i++) {
  page = b
    .contexts()[0]
    .pages()
    .find((p) => p.url().includes(String(PORT)));
  await sleep(300);
}
await page.waitForSelector('[data-testid=photo-tile] img', { timeout: 90000 });
await sleep(8000);
const css = { noblur: '*,*::before,*::after{backdrop-filter:none!important}' }[
  variant
];
if (css) await page.addStyleTag({ content: css });
const bs = await b.newBrowserCDPSession();
const PS = `$n=@{};Get-CimInstance Win32_Process -Filter "Name='electron.exe'"|%{$n[[int]$_.ProcessId]=$_.CommandLine};Get-Process electron,dwm,MsMpEng -EA SilentlyContinue|%{"$($_.Name)|$($_.Id)|$($_.CPU)|$($n[[int]$_.Id])"};exit 0`;
const winProcs = () =>
  execFileSync('powershell', ['-NoProfile', '-Command', PS], {
    encoding: 'utf8',
  })
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [n, id, cpu, ...c] = l.split('|');
      return {
        k:
          n === 'electron'
            ? (/--type=([\w-]+)/.exec(c.join('|'))?.[1] ?? 'main')
            : n,
        id,
        cpu: +cpu || 0,
      };
    });
const cpuOf = () => {
  const m = {};
  if (WIN) {
    for (const p of winProcs()) m[p.k] = (m[p.k] ?? 0) + p.cpu;
    return m;
  }
  for (const d of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      const c = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8');
      if (
        (!c.includes(profile) ||
          +d === process.pid ||
          c.startsWith('timeout')) &&
        +d !== child.pid
      )
        continue;
      const st = fs
        .readFileSync(`/proc/${d}/stat`, 'utf8')
        .split(') ')[1]
        .split(' ');
      const k = /--type=([\w-]+)/.exec(c)?.[1] ?? 'main';
      m[k] = (m[k] ?? 0) + (+st[11] + +st[12]) / 100;
    } catch {}
  }
  return m;
};
const trace = async (name, ms, fn) => {
  const ev = [];
  const on = (e) => ev.push(...e.value);
  bs.on('Tracing.dataCollected', on);
  await bs.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: {
      includedCategories: [
        'cc',
        'viz',
        'gpu',
        'benchmark',
        'devtools.timeline',
        'blink.animations',
      ],
    },
  });
  const c0 = cpuOf();
  const t = Date.now();
  if (fn) await fn();
  const left = ms - (Date.now() - t);
  if (left > 0) await sleep(left);
  const sec = (Date.now() - t) / 1000;
  const c1 = cpuOf();
  const done = new Promise((r) => bs.once('Tracing.tracingComplete', r));
  await bs.send('Tracing.end');
  await done;
  bs.off('Tracing.dataCollected', on);
  const n = (re) => ev.filter((e) => re.test(e.name) && e.ph !== 'E').length;
  const cpu = Object.fromEntries(
    Object.entries(c1).map(([k, v]) => [
      k,
      +((v - (c0[k] ?? 0)) / sec).toFixed(3),
    ]),
  );
  console.log(
    'GPU',
    variant,
    name,
    JSON.stringify({
      sec: +sec.toFixed(1),
      swap: n(/^Display::DrawAndSwap$/),
      draw: n(/^DrawFrame$/),
      paint: n(/^Paint$/),
      raster: n(/^RasterTask$/),
      'cpu/s': cpu,
    }),
  );
};
const anim = () =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === 'running')
      .map(
        (a) =>
          `${a.animationName ?? a.transitionProperty}@${(a.effect?.target?.className || '').toString().slice(0, 40)}`,
      ),
  );
console.log(
  'GPU',
  variant,
  'gpu',
  JSON.stringify(
    await page.evaluate(() => {
      const g = document.createElement('canvas').getContext('webgl');
      return (
        g &&
        g.getParameter(
          g.getExtension('WEBGL_debug_renderer_info')
            ?.UNMASKED_RENDERER_WEBGL ?? g.RENDERER,
        )
      );
    }),
  ),
  'anim',
  JSON.stringify(await anim()),
);
await trace('idle', 15000);
await page.mouse.move(700, 400);
await sleep(500);
await trace('mouse still on photo', 8000);
await trace('slow scroll', 6000, async () => {
  for (let i = 0; i < 60; i++) {
    await page.mouse.wheel(0, 60);
    await sleep(100);
  }
});
await sleep(6000);
console.log('GPU', variant, 'after scroll anim', JSON.stringify(await anim()));
await trace('idle after scroll', 10000);
await page.keyboard.press('Control+k').catch(() => {});
await sleep(1500);
await trace('after ctrl+k', 5000);
await page.keyboard.press('Escape');
await sleep(800);
await page
  .locator('[data-testid=photo-tile] button')
  .nth(0)
  .click()
  .catch(() => {});
await sleep(5000);
console.log('GPU', variant, 'pages', b.contexts()[0].pages().length);
const vp = b
  .contexts()[0]
  .pages()
  .find((p) => p !== page);
if (vp) {
  console.log(
    'GPU',
    variant,
    'viewer',
    vp.url().split('#')[1],
    JSON.stringify(await vp.evaluate(() => document.getAnimations().length)),
  );
}
await trace('viewer open idle', 8000);
if (vp) {
  await trace('viewer next x10', 8000, async () => {
    for (let i = 0; i < 10; i++) {
      await vp.keyboard.press('ArrowRight');
      await sleep(700);
    }
  });
  await sleep(3000);
  await trace('viewer idle after next', 6000);
}
await b.close();
child.kill();
await sleep(1500);
process.exit(0);
