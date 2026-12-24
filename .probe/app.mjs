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

const inMain = (fn, arg) => app.evaluate(fn, arg);
const ps = (body) =>
  execFileSync('powershell', ['-NoProfile', '-Command', body], {
    encoding: 'utf8',
  });
const shot = (name) => {
  const f = path.join(out, `${name}.png`);
  ps(
    `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${f}')`,
  );
};
const U = `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte a, byte b, uint c, UIntPtr d); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);'; $z=[UIntPtr]::Zero;`;
const winKey = (vk) =>
  ps(
    `${U} [W.U]::keybd_event(0x5B,0,1,$z); [W.U]::keybd_event(${vk},0,1,$z); [W.U]::keybd_event(${vk},0,3,$z); [W.U]::keybd_event(0x5B,0,3,$z)`,
  );
const dbl = (x, y) =>
  ps(
    `${U} [W.U]::SetCursorPos(${x},${y}); Start-Sleep -m 200; 1..2 | %{ [W.U]::mouse_event(2,0,0,0,$z); [W.U]::mouse_event(4,0,0,0,$z); Start-Sleep -m 60 }`,
  );
const drag = (x0, y0, x1, y1) =>
  ps(
    `${U} [W.U]::SetCursorPos(${x0},${y0}); Start-Sleep -m 300; [W.U]::mouse_event(2,0,0,0,$z); foreach($i in 0..20){ [W.U]::SetCursorPos([int](${x0}+(${x1}-${x0})*$i/20),[int](${y0}+(${y1}-${y0})*$i/20)); Start-Sleep -m 25 }; Start-Sleep -m 400; [W.U]::mouse_event(4,0,0,0,$z)`,
  );
export const js = (theme, css, panel) =>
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

const main = (fn, arg) =>
  app.evaluate(
    ({ BrowserWindow }, [f, a]) =>
      // eslint-disable-next-line no-eval
      eval(f)(
        BrowserWindow.getAllWindows()
          .filter((w) => w !== globalThis.backdrop)
          .toSorted((p, q) => p.id - q.id)[0],
        a,
      ),
    [String(fn), arg],
  );
const state = async (name) =>
  console.log(
    tag,
    name,
    JSON.stringify(
      await main((w) => ({
        max: w.isMaximized(),
        full: w.isFullScreen(),
        b: w.getBounds(),
        n: w.getNormalBounds(),
      })),
    ),
  );
const top = (y) =>
  page.evaluate((v) => {
    document.querySelector('[data-testid="gallery-scroll"]').scrollTop = v;
  }, y);
const cpu = () => {
  const [dwm, el] = ps(
    '(Get-Process dwm | Measure-Object -Sum -Property CPU).Sum; (Get-Process electron | Measure-Object -Sum -Property CPU).Sum',
  )
    .trim()
    .split(/\s+/)
    .map(Number);
  return { dwm, el };
};
const scroll = () =>
  page.evaluate(
    () =>
      new Promise((done) => {
        const e = document.querySelector('[data-testid="gallery-scroll"]');
        const start = performance.now();
        let y = 0;
        let v = 12;
        const f = () => {
          y += v;
          if (y > e.scrollHeight - e.clientHeight || y < 0) v = -v;
          e.scrollTop = y;
          if (performance.now() - start < 6000) requestAnimationFrame(f);
          else done(0);
        };
        f();
      }),
  );
const measure = async (name) => {
  for (let round = 0; round < 5; round++) {
    const p = cpu();
    await scroll();
    const q = cpu();
    if (round > 0)
      console.log(
        'load',
        name,
        (q.dwm - p.dwm).toFixed(2),
        (q.el - p.el).toFixed(2),
      );
  }
};
const ver = os.release();
console.log(
  ver,
  'glass',
  await page.evaluate(() =>
    [
      window.Main?.isGlass,
      document.documentElement.outerHTML.slice(0, 80),
    ].join(' '),
  ),
);
console.log(
  JSON.stringify(await inMain(({ app: a }) => a.getGPUFeatureStatus())),
);
await js('', '', false);
for (const t of ['dark', 'light']) {
  await theme(t);
  for (const bn of ['photo', 'black', 'white']) {
    await back(backs[bn]);
    await top(0);
    await wait(5000);
    shot(`${tag}-${t}-${bn}`);
    if (tag === 'after' && t === 'dark' && bn === 'photo') {
      for (const m of ['mica', 'tabbed']) {
        await main((w, x) => w.setBackgroundMaterial(x), m);
        await wait(1500);
        shot(`${tag}-${t}-${bn}-${m}`);
      }
      await main((w) => w.setBackgroundMaterial('acrylic'));
    }
  }
}
await theme('dark');
await back(backs.photo);
await wait(3000);
await measure(`${tag}`);
if (tag === 'after') {
  await main((w) => w.setBackgroundMaterial('mica'));
  await measure('after-mica');
  await main((w) => {
    w.setBackgroundMaterial('none');
    w.setBackgroundColor('#141415');
  });
  await measure('after-opaque');
  await main((w) => w.setBackgroundMaterial('acrylic'));
  await wait(1000);
  await measure('after-again');
}
if (tag === 'after') {
  const step = async (name, act) => {
    await act();
    await wait(1800);
    await state(name);
    shot(`${tag}-${name}`);
  };
  await step('01-api-max', () => main((w) => w.maximize()));
  await step('02-api-restore', () => main((w) => w.unmaximize()));
  await step('03-dbl-max', () => dbl(420, 90));
  await step('04-dbl-restore', () => dbl(420, 20));
  await step('05-drag-max', () => drag(420, 90, 500, 0));
  await step('06-drag-restore', () => drag(420, 20, 480, 160));
  await main((w) => w.setBounds({ x: 80, y: 70, width: 860, height: 600 }));
  await step('07-api-max-drag-restore', async () => {
    await main((w) => w.maximize());
    await wait(1200);
    drag(420, 20, 480, 160);
  });
  await main((w) => w.setBounds({ x: 80, y: 70, width: 860, height: 600 }));
  await step('08-full', () => main((w) => w.setFullScreen(true)));
  await step('09-full-leave', () => main((w) => w.setFullScreen(false)));
  await step('10-max-full', async () => {
    await main((w) => w.maximize());
    await wait(1000);
    await main((w) => w.setFullScreen(true));
  });
  await step('11-max-full-leave', () => main((w) => w.setFullScreen(false)));
  await step('12-restore', () => main((w) => w.unmaximize()));
  await step('13-min-restore', async () => {
    await main((w) => w.minimize());
    await wait(1000);
    await main((w) => w.restore());
  });
  await step('14-snap', () => winKey(0x25));
  await step('15-unsnap', () => drag(300, 20, 480, 160));
  await main((w) => w.setBounds({ x: 80, y: 70, width: 860, height: 600 }));
  await step('16-resize', () => drag(938, 668, 990, 700));
  await step('17-inactive', () =>
    inMain(() => {
      globalThis.backdrop.focus();
    }),
  );
  await step('18-active', () => main((w) => w.focus()));
}
await app.close().catch(() => {});
server.close();
process.exit(0);
