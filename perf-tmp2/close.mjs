// 使い方: node gpu.mjs <appDir> <profile> <variant>   ウィンドウを閉じた後に、プロセスと CPU の使用が残るかを見る
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
const WIN = process.platform === 'win32';
const [appDir, profile, label, scene, bg] = process.argv.slice(2); // scene: idle | scroll | early,  bg: on | off
const LIB = path.resolve(process.env.LIB);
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
fs.mkdirSync(path.join(profile, 'data'), { recursive: true });
fs.mkdirSync(path.join(profile, 'tmp'), { recursive: true });
const cfg = path.join(profile, 'data', 'v0-settings.json');
const ver = /'([^']+)'/.exec(
  fs
    .readFileSync(
      path.join(appDir, 'src/v2/constants/terms/version.ts'),
      'utf8',
    )
    .split('TERMS_VERSION')[1],
)[1];
const cur = fs.existsSync(cfg)
  ? JSON.parse(fs.readFileSync(cfg, 'utf8'))
  : {
      termsAccepted: true,
      termsVersion: ver,
      logFilesDir: path.join(LIB, 'logs'),
      vrchatPhotoDir: path.join(LIB, 'photos', 'VRChat'),
      migrationNoticeShown: true,
      windowBounds: { x: 0, y: 0, width: 1600, height: 1000 },
    };
fs.writeFileSync(
  cfg,
  JSON.stringify({ ...cur, backgroundFileCreateFlag: bg === 'on' }),
);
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

if (scene !== 'early') {
  await page.waitForSelector('[data-testid=photo-tile] img', {
    timeout: 200000,
  });
  await sleep(scene === 'idle' ? 10000 : 6000);
} else {
  await page.waitForSelector('body');
  await sleep(2500);
}
if (scene === 'scroll') {
  await page.mouse.move(900, 500);
  for (let i = 0; i < 100; i++) {
    await page.mouse.wheel(0, 1500);
    await sleep(50);
  }
}
const thumbs = () =>
  [
    path.join(profile, 'tmp', 'vrchat-albums-thumbnails'),
    path.join(profile, 'data', 'thumbnails'),
  ].reduce((a, d) => a + (fs.existsSync(d) ? fs.readdirSync(d).length : 0), 0);
let c0 = cpuOf();
const n0 = thumbs();
const t0 = Date.now();
if (WIN)
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `(Get-Process -Id ${child.pid}).CloseMainWindow()`,
  ]);
else await page.close().catch(() => {});
let exited = null;
child.on('exit', (code) => {
  exited = [code, +((Date.now() - t0) / 1000).toFixed(1)];
});
const rows = [];
const T = bg === 'on' ? 90 : 30;
let last = t0;
for (;;) {
  await sleep(2500);
  const c1 = cpuOf();
  const now = Date.now();
  const ours = Object.keys(c1).filter((k) => !['dwm', 'MsMpEng'].includes(k));
  rows.push(
    `${((now - t0) / 1000).toFixed(0)}s:${ours.map((k) => `${k}=${Math.max(0, (c1[k] - (c0[k] ?? 0)) / ((now - last) / 1000)).toFixed(2)}`).join(',') || 'なし'}${WIN ? `,def=${((c1.MsMpEng - (c0.MsMpEng ?? 0)) / ((now - last) / 1000)).toFixed(2)}` : ''}`,
  );
  c0 = c1;
  last = now;
  if (now - t0 > T * 1000 || (!ours.length && rows.length > 2)) break;
}
console.log(
  'CLOSE',
  label,
  scene,
  `常駐${bg}`,
  'main の終了',
  JSON.stringify(exited),
  '閉じた後のサムネイル',
  thumbs() - n0,
  rows.join(' '),
);
await b.close().catch(() => {});
try {
  child.kill();
} catch {}
await sleep(1500);
if (WIN)
  for (const p of winProcs().filter((x) => !['dwm', 'MsMpEng'].includes(x.k)))
    try {
      process.kill(+p.id);
    } catch {}
process.exit(0);
