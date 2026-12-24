// 使い方: node run.mjs <appDir> <profileDir> <label> <scenario,...>   環境変数 LIB = 写真とログの場所
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const [appDir, profile, label, scen] = process.argv.slice(2);
const LIB = path.resolve(process.env.LIB);
const WIN = process.platform === 'win32';
const { _electron } = createRequire(path.join(appDir, 'package.json'))(
  '@playwright/test',
);
const electronPath = createRequire(path.join(appDir, 'package.json'))(
  'electron',
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const data = path.join(profile, 'data');
const tmp = path.join(profile, 'tmp');
fs.mkdirSync(data, { recursive: true });
fs.mkdirSync(tmp, { recursive: true });
const thumbDirs = [
  path.join(tmp, 'vrchat-albums-thumbnails'),
  path.join(os.tmpdir(), 'vrchat-albums-thumbnails'),
  path.join(data, 'thumbnails'),
];
const listThumbs = () =>
  thumbDirs.flatMap((d) =>
    fs.existsSync(d) ? fs.readdirSync(d).map((n) => path.join(d, n)) : [],
  );

if (scen === 'age') {
  // 8 日使っていない状態にする。新しい版は更新日時を写真と比べるので、使った時刻だけを戻す
  const old = new Date(Date.now() - 8 * 864e5);
  for (const f of listThumbs())
    fs.utimesSync(f, old, f.startsWith(data) ? fs.statSync(f).mtime : old);
  process.exit(0);
}

const root = path.join(appDir, 'src/out');
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
};
const PORT = 3100 + Math.floor(Math.random() * 800);
const srv = http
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
const cfg = path.join(data, 'v0-settings.json');
const ver = /'([^']+)'/.exec(
  fs
    .readFileSync(
      path.join(appDir, 'src/v2/constants/terms/version.ts'),
      'utf8',
    )
    .split('TERMS_VERSION')[1],
)[1];
if (!fs.existsSync(cfg))
  fs.writeFileSync(
    cfg,
    JSON.stringify({
      termsAccepted: true,
      termsVersion: ver,
      logFilesDir: path.join(LIB, 'logs'),
      vrchatPhotoDir: path.join(LIB, 'photos', 'VRChat'),
      migrationNoticeShown: true,
      windowBounds: { x: 0, y: 0, width: 1600, height: 1000 },
    }),
  );
const env = {
  ...process.env,
  PORT: String(PORT),
  PLAYWRIGHT_TEST: 'true',
  TMPDIR: tmp,
  TMP: tmp,
  TEMP: tmp,
  SENTRY_DSN: '',
};
for (const k of Object.keys(env)) if (/proxy/i.test(k)) delete env[k];
const extra =
  process.platform === 'linux'
    ? ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
    : ['--use-mock-keychain'];
const T0 = Date.now();
const app = await _electron.launch({
  executablePath: electronPath,
  args: [
    ...extra,
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost',
    `--user-data-dir=${data}`,
    path.join(appDir, 'main/index.cjs'),
  ],
  env,
});

// CPU 時間とメモリは Electron の集計を使う（どの OS でも同じ取り方になる）
const snap = async () => {
  const m = await app.evaluate(({ app: a }) =>
    a.getAppMetrics().map((x) => ({
      kind:
        x.type === 'Utility' ? (x.serviceName ?? x.name ?? 'Utility') : x.type,
      cpu: x.cpu.cumulativeCPUUsage ?? 0,
      mb: x.memory.workingSetSize / 1024,
    })),
  );
  const o = { t: Date.now(), cpu: {}, mb: {} };
  for (const x of m) {
    const k = /node/i.test(x.kind) ? 'backend' : x.kind;
    o.cpu[k] = (o.cpu[k] ?? 0) + x.cpu;
    o.mb[k] = (o.mb[k] ?? 0) + x.mb;
  }
  const c = os.cpus();
  o.sys =
    c.reduce((a, { times: t }) => a + t.user + t.sys + t.irq + t.nice, 0) /
    1000;
  return o;
};
const defenderCpu = () => {
  if (!WIN) return 0;
  try {
    return (
      +execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          '(Get-Process MsMpEng -ErrorAction SilentlyContinue | Measure-Object -Property CPU -Sum).Sum',
        ],
        { encoding: 'utf8' },
      ).trim() || 0
    );
  } catch {
    return 0;
  }
};
const tot = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const measure = async (name, fn, zero) => {
  const th = listThumbs().length;
  const d0 = defenderCpu();
  const a = zero ? { ...(await snap()), cpu: {}, t: T0 } : await snap();
  let peak = {};
  let on = true;
  const watch = (async () => {
    while (on) {
      const s = await snap().catch(() => null);
      if (s && (s.mb.backend ?? 0) > (peak.backend ?? 0)) peak = s.mb;
      await sleep(500);
    }
  })();
  const extraResult = await fn();
  const b = await snap();
  on = false;
  await watch;
  const cpu = Object.fromEntries(
    Object.entries(b.cpu).map(([k, v]) => [
      k,
      +(v - (a.cpu[k] ?? 0)).toFixed(1),
    ]),
  );
  console.log(
    'RESULT',
    JSON.stringify({
      label,
      name,
      sec: +((b.t - a.t) / 1000).toFixed(1),
      cpuSec: +tot(cpu).toFixed(1),
      sysCpu: +(b.sys - a.sys).toFixed(1),
      defender: +(defenderCpu() - d0).toFixed(1),
      ...extraResult,
      thumbs: listThumbs().length - th,
      backendMB: Math.round(peak.backend ?? 0),
      cpu,
    }),
  );
};
const idle = async (max = 60000, thr = 0.15, need = 2000) => {
  const s = Date.now();
  let q = 0;
  let l = await snap();
  while (Date.now() - s < max) {
    await sleep(500);
    const n = await snap();
    const c = (tot(n.cpu) - tot(l.cpu)) / ((n.t - l.t) / 1000);
    q = c < thr ? q + (n.t - l.t) : 0;
    l = n;
    if (q >= need) return +((Date.now() - s - q) / 1000).toFixed(1);
  }
  return `>${max / 1000}`;
};
const page = await app.firstWindow({ timeout: 60000 });
const visible = () =>
  page.evaluate(() => {
    let n = 0;
    let ok = 0;
    for (const t of document.querySelectorAll('[data-testid=photo-tile]')) {
      const r = t.getBoundingClientRect();
      if (r.bottom > 60 && r.top < innerHeight) {
        n++;
        const i = t.querySelector('button img');
        if (i && i.complete && i.naturalWidth) ok++;
      }
    }
    return { n, ok };
  });
const S = {
  startup: () =>
    measure(
      'startup',
      async () => {
        await page.waitForSelector('[data-testid=gallery-day]', {
          timeout: 300000,
        });
        const ready = (Date.now() - T0) / 1000;
        await page
          .waitForSelector('[data-testid=photo-tile] img', { timeout: 60000 })
          .catch(() => {});
        return { ready, settle: await idle(120000) };
      },
      true,
    ),
  scrollFast: () =>
    measure('scrollFast', async () => {
      await page.mouse.move(900, 500);
      for (let i = 0; i < 100; i++) {
        await page.mouse.wheel(0, 1500);
        await sleep(50);
      }
      const s = Date.now();
      let v;
      do {
        v = await visible();
        if (v.n > 0 && v.n === v.ok) break;
        await sleep(50);
      } while (Date.now() - s < 60000);
      const shown =
        v.n === v.ok ? +((Date.now() - s) / 1000).toFixed(2) : '>60';
      const rest = await idle(400000);
      return {
        shown,
        settle:
          typeof rest === 'number'
            ? +(rest + (typeof shown === 'number' ? shown : 60)).toFixed(1)
            : rest,
        top: await page.evaluate(
          () =>
            document.querySelector(
              '[data-testid=gallery-scroll],.scrollbar-none.min-h-0.overflow-y-auto',
            ).scrollTop,
        ),
      };
    }),
  shot: () => page.screenshot({ path: path.join(profile, 'shot.png') }),
};
try {
  for (const s of scen.split(',')) await S[s]();
} catch (e) {
  console.error('ERROR', label, e);
  await page
    .screenshot({ path: path.join(profile, 'err.png') })
    .catch(() => {});
}
await Promise.race([app.close(), sleep(8000)]);
srv.close();
process.exit(0);
