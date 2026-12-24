import { execFileSync } from 'node:child_process';
// 使い方: node harness.mjs <appDir> <profileDir> <scenario,...> [out.json]
import { createRequire } from 'node:module';
import os from 'node:os';
const MAC = process.platform === 'darwin';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const [appDir, profile, scen, out] = process.argv.slice(2);
const require = createRequire(path.join(appDir, 'package.json'));
const { _electron } = require('@playwright/test');
const LIB = process.env.LIB ?? '/tmp/perf/lib';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 3100 + Math.floor(Math.random() * 800);
const root = path.join(appDir, 'src/out');
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
};
const srv = http
  .createServer((q, r) => {
    const p = path.join(
      root,
      q.url.split('?')[0] === '/'
        ? 'index.html'
        : decodeURIComponent(q.url.split('?')[0]),
    );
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
fs.mkdirSync(profile + '/data', { recursive: true });
fs.mkdirSync(profile + '/tmp', { recursive: true });
const cfg = profile + '/data/v0-settings.json';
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
      logFilesDir: LIB + '/logs',
      vrchatPhotoDir: LIB + '/photos/VRChat',
      migrationNoticeShown: true,
      windowBounds: { x: 0, y: 0, width: 1600, height: 1000 },
    }),
  );
const env = {
  ...process.env,
  DISPLAY: process.env.DISPLAY,
  PORT: String(PORT),
  PLAYWRIGHT_TEST: 'true',
  TMPDIR: profile + '/tmp',
  SENTRY_DSN: '',
};
for (const k of Object.keys(env)) if (/proxy/i.test(k)) delete env[k];
const T0 = Date.now();
const app = await _electron.launch({
  executablePath: require('electron'),
  args: [
    ...(MAC
      ? ['--use-mock-keychain']
      : ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']),
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost',
    `--user-data-dir=${profile}/data`,
    path.join(appDir, 'main/index.cjs'),
  ],
  env,
});
const mainPid = app.process().pid;
const HZ = 100;
const procs = () => {
  // 子孫プロセスを種別ごとに集める
  const all = {};
  const cmd = {};
  if (MAC) {
    for (const l of execFileSync(
      'ps',
      ['-axo', 'pid=,ppid=,time=,rss=,command='],
      { encoding: 'utf8', maxBuffer: 1 << 26 },
    ).split('\n')) {
      const m =
        /^\s*(\d+)\s+(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):([\d.]+)\s+(\d+)\s+(.*)$/.exec(
          l,
        );
      if (m) {
        all[m[1]] = {
          ppid: m[2],
          cpu: (+(m[3] ?? 0) * 24 + +(m[4] ?? 0)) * 3600 + +m[5] * 60 + +m[6],
          rss: +m[7] / 1024,
        };
        cmd[m[1]] = m[8];
      }
    }
  } else
    for (const d of fs.readdirSync('/proc'))
      if (/^\d+$/.test(d))
        try {
          const s = fs.readFileSync(`/proc/${d}/stat`, 'utf8');
          const a = s.slice(s.lastIndexOf(')') + 2).split(' ');
          all[d] = {
            ppid: a[1],
            cpu: (+a[11] + +a[12]) / HZ,
            rss: (+a[21] * 4096) / 1048576,
          };
        } catch {}
  const isDesc = (p) => {
    while (p && p !== '0') {
      if (p === String(mainPid)) return true;
      p = all[p]?.ppid;
    }
    return false;
  };
  const res = [];
  for (const p of Object.keys(all))
    if (isDesc(p)) {
      let c = cmd[p] ?? '';
      if (!MAC)
        try {
          c = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8');
        } catch {}
      const ty = /--type=([\w-]+)/.exec(c)?.[1];
      const kind = !ty
        ? 'main'
        : ty === 'utility'
          ? /node\.mojom/.test(c)
            ? 'backend'
            : 'net'
          : ty;
      let rd = 0;
      if (!MAC)
        try {
          rd = +/rchar: (\d+)/.exec(
            fs.readFileSync(`/proc/${p}/io`, 'utf8'),
          )[1];
        } catch {}
      res.push({ p, kind, ...all[p], rd });
    }
  return res;
};
const snap = () => {
  const o = { t: Date.now(), cpu: {}, rss: {}, rd: {} };
  for (const x of procs()) {
    o.cpu[x.kind] = (o.cpu[x.kind] ?? 0) + x.cpu;
    o.rss[x.kind] = (o.rss[x.kind] ?? 0) + x.rss;
    o.rd[x.kind] = (o.rd[x.kind] ?? 0) + x.rd;
  }
  return o;
};
const thumbs = () =>
  [
    profile + '/tmp/vrchat-albums-thumbnails',
    os.tmpdir() + '/vrchat-albums-thumbnails',
    profile + '/data/thumbnails',
  ].reduce((n, d) => {
    try {
      return n + fs.readdirSync(d).length;
    } catch {
      return n;
    }
  }, 0);
const results = [];
const tot = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const measure = async (name, fn) => {
  const th = thumbs();
  const a = snap();
  let peak = 0,
    pk = {},
    maxc = 0;
  let last = a;
  const iv = setInterval(() => {
    const s = snap();
    const r = tot(s.rss);
    if (r > peak) {
      peak = r;
      pk = s.rss;
    }
    const c = (tot(s.cpu) - tot(last.cpu)) / ((s.t - last.t) / 1000);
    if (c > maxc) maxc = c;
    last = s;
  }, 500);
  const extra = await fn();
  const b = snap();
  clearInterval(iv);
  const sec = (b.t - a.t) / 1000;
  const cpu = {};
  for (const k in b.cpu) cpu[k] = +(b.cpu[k] - (a.cpu[k] ?? 0)).toFixed(2);
  const r = {
    name,
    sec: +sec.toFixed(1),
    cpuSec: +tot(cpu).toFixed(1),
    avgCores: +(tot(cpu) / sec).toFixed(2),
    peakCores: +maxc.toFixed(2),
    cpu,
    readMB: Math.round(((b.rd.backend ?? 0) - (a.rd.backend ?? 0)) / 1e6),
    thumbs: thumbs() - th,
    peakRssMB: Math.round(peak),
    rss: Object.fromEntries(
      Object.entries(pk).map(([k, v]) => [k, Math.round(v)]),
    ),
    ...extra,
  };
  results.push(r);
  console.log(JSON.stringify(r));
  return r;
};
const idle = async (max = 90000, thr = 0.15, need = 2000) => {
  const s = Date.now();
  let q = 0,
    l = snap();
  while (Date.now() - s < max) {
    await sleep(500);
    const n = snap();
    const c = (tot(n.cpu) - tot(l.cpu)) / ((n.t - l.t) / 1000);
    l = n;
    q = c < thr ? q + 500 : 0;
    if (q >= need)
      return { idleAfter: +((Date.now() - s - need) / 1000).toFixed(1) };
  }
  return { idleAfter: '>' + max / 1000 };
};
const page = await app.firstWindow({ timeout: 60000 });
page.on('pageerror', (e) => console.error('pageerror', e.message));
const OLD = process.env.OLD === '1';
const SEL = OLD
  ? {
      day: '.scrollbar-none.min-h-0.overflow-y-auto img',
      img: '.scrollbar-none.min-h-0.overflow-y-auto img',
    }
  : { day: '[data-testid=gallery-day]', img: '[data-testid=photo-tile] img' };
const visible = () =>
  page.evaluate(() => {
    const b = innerHeight;
    let n = 0,
      ok = 0;
    for (const t of document.querySelectorAll('[data-testid=photo-tile]')) {
      const r = t.getBoundingClientRect();
      if (r.bottom > 60 && r.top < b) {
        n++;
        const i = t.querySelector('button img');
        if (i && i.complete && i.naturalWidth) ok++;
      }
    }
    return { n, ok };
  });
const visibleReady = async (max = 60000) => {
  const s = Date.now();
  while (Date.now() - s < max) {
    const v = await visible();
    if (v.n > 0 && v.n === v.ok) return +((Date.now() - s) / 1000).toFixed(2);
    await sleep(50);
  }
  return '>' + max / 1000;
};
const S = {
  startup: () =>
    measure('startup', async () => {
      await page.waitForSelector(SEL.day, { timeout: 300000 });
      const ready = (Date.now() - T0) / 1000;
      await page.waitForSelector(SEL.img, { timeout: 60000 }).catch(() => {});
      return { ready, firstThumb: (Date.now() - T0) / 1000, ...(await idle()) };
    }),
  idle10: () =>
    measure('idle10', async () => {
      await sleep(10000);
    }),
  scrollSlow: () =>
    measure('scrollSlow', async () => {
      await page.mouse.move(900, 500);
      for (let i = 0; i < 50; i++) {
        await page.mouse.wheel(0, 240);
        await sleep(200);
        const v = await visible();
        S.b = (S.b ?? 0) + (v.n - v.ok);
        S.n = (S.n ?? 0) + v.n;
      }
      return {
        blankPct: +((100 * S.b) / S.n).toFixed(1),
        settle: (await idle()).idleAfter,
        top: await page.evaluate(
          () =>
            document.querySelector(
              '[data-testid=gallery-scroll],.scrollbar-none.min-h-0.overflow-y-auto',
            ).scrollTop,
        ),
      };
    }),
  scrollFast: () =>
    measure('scrollFast', async () => {
      await page.mouse.move(900, 500);
      for (let i = 0; i < 100; i++) {
        await page.mouse.wheel(0, 1500);
        await sleep(50);
      }
      const visibleReadySec = OLD ? null : await visibleReady();
      return {
        visibleReadySec,
        settle: (await idle(+(process.env.MAXIDLE ?? 60000))).idleAfter,
        top: await page.evaluate(
          () =>
            document.querySelector(
              '[data-testid=gallery-scroll],.scrollbar-none.min-h-0.overflow-y-auto',
            ).scrollTop,
        ),
      };
    }),
  scrollTop: async () => {
    await page.evaluate(() => {
      document.querySelector(
        '[data-testid=gallery-scroll],.scrollbar-none.min-h-0.overflow-y-auto',
      ).scrollTop = 0;
    });
    await idle();
  },
  scrollBack: () =>
    measure('scrollBack', async () => {
      await page.mouse.move(900, 500);
      for (let i = 0; i < 100; i++) {
        await page.mouse.wheel(0, -1500);
        await sleep(50);
      }
      return {
        settle: (await idle(+(process.env.MAXIDLE ?? 60000))).idleAfter,
      };
    }),
  refresh: () =>
    measure('refresh', async () => {
      await page.click('[aria-label="更新"]');
      await sleep(300);
      return idle();
    }),
  viewer: async () => {
    const [v] = await Promise.all([
      app.waitForEvent('window'),
      page.locator('[data-testid=photo-tile] button').first().click(),
    ]);
    await v.waitForSelector('[data-testid=photo-stage] img');
    await idle(20000);
    await measure('viewerNext20', async () => {
      for (let i = 0; i < 20; i++) {
        await v.keyboard.press('ArrowRight');
        await sleep(500);
      }
      return idle(20000);
    });
    await v.screenshot({ path: profile + '/viewer.png' });
  },
  shot: async () => {
    await page.screenshot({ path: profile + '/shot.png' });
  },
};
try {
  for (const s of scen.split(',')) await S[s]();
} catch (e) {
  console.error(e);
  await page.screenshot({ path: profile + '/err.png' }).catch(() => {});
}
if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1));
await Promise.race([app.close(), sleep(8000)]);
srv.close();
process.exit(0);
