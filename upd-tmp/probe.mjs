import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.resolve('shots');
fs.mkdirSync(out, { recursive: true });
const dir = path.join(process.env.LOCALAPPDATA, 'Programs', 'vrchat-albums');
const asar = fs.readFileSync(path.join(dir, 'resources', 'app.asar'), 'latin1');
const hosts = [
  ...new Set(asar.match(/[\w.-]+\.ingest[\w.-]*\.sentry\.io/g) ?? []),
];
console.log('blocked hosts', hosts.length);
fs.appendFileSync(
  'C:/Windows/System32/drivers/etc/hosts',
  '\n' + hosts.map((h) => `127.0.0.1 ${h}`).join('\n') + '\n',
);
// 写真 6 枚
const crcT = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (b) => {
  let c = ~0;
  for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
  return ~c >>> 0;
};
const chunk = (t, d) => {
  const b = Buffer.concat([Buffer.from(t), d]);
  const l = Buffer.alloc(4);
  l.writeUInt32BE(d.length);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(b));
  return Buffer.concat([l, b, c]);
};
const png = (r, g, b) => {
  const w = 960,
    h = 540;
  const row = Buffer.alloc(1 + w * 3);
  for (let i = 0; i < w; i++) {
    row[1 + i * 3] = r;
    row[2 + i * 3] = g;
    row[3 + i * 3] = b;
  }
  const ih = Buffer.alloc(13);
  ih.writeUInt32BE(w);
  ih.writeUInt32BE(h, 4);
  ih[8] = 8;
  ih[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ih),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};
const pd = path.join(process.env.RUNNER_TEMP, 'photos', 'VRChat', '2026-12');
fs.mkdirSync(pd, { recursive: true });
for (let i = 0; i < 8; i++)
  fs.writeFileSync(
    path.join(pd, `VRChat_2026-12-23_20-4${i}-10.000_960x540.png`),
    png(40 + i * 20, 120, 200 - i * 15),
  );
for (const n of ['vrchat-albums', 'VRChatAlbums']) {
  const d = path.join(process.env.APPDATA, n);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(
    path.join(d, 'v0-settings.json'),
    JSON.stringify({
      termsAccepted: true,
      termsVersion: '1.3',
      logFilesDir: path.resolve('upd-tmp/logs'),
      vrchatPhotoDir: path.dirname(pd),
      migrationNoticeShown: true,
      backgroundFileCreateFlag: process.env.DELAY === 'tray',
    }),
  );
}
const exe = path.join(
  dir,
  fs.readdirSync(dir).find((f) => /\.exe$/i.test(f) && !/uninst/i.test(f)),
);
console.log(exe);
spawn(
  'pwsh',
  ['-NoProfile', '-File', 'upd-tmp/trace.ps1', '-Out', out, '-Seconds', '300'],
  { stdio: 'inherit' },
);
spawn(
  'pwsh',
  [
    '-NoProfile',
    '-File',
    'upd-tmp/rec.ps1',
    '-Out',
    out,
    '-Seconds',
    process.env.REC ?? '190',
  ],
  { stdio: 'inherit' },
);
await sleep(4000);
const L = (...a) => {
  const s = Date.now() + ' ' + a.join(' ');
  console.log(s);
  fs.appendFileSync(out + '/node.txt', s + '\n');
};
if (process.env.FEED) {
  const http = await import('node:http');
  http
    .createServer((q, r) => {
      const f = path.join(
        process.env.FEED,
        decodeURIComponent(q.url.split('?')[0]),
      );
      if (!fs.existsSync(f)) {
        r.writeHead(404);
        r.end();
        return;
      }
      r.writeHead(200, { 'content-length': fs.statSync(f).size });
      fs.createReadStream(f).pipe(r);
    })
    .listen(8123);
  fs.writeFileSync(
    path.join(dir, 'resources', 'app-update.yml'),
    'provider: generic\nurl: http://127.0.0.1:8123/\nupdaterCacheDirName: vrchat-albums-updater\n',
  );
}
if (process.env.UNELEVATED === '1') {
  spawn(
    'runas',
    ['/trustlevel:0x20000', `"${exe}" --remote-debugging-port=9333`],
    { stdio: 'inherit', windowsVerbatimArguments: false },
  ).on('exit', (c) => L('runas', c));
} else {
  const app = spawn(exe, ['--remote-debugging-port=9333'], {
    detached: true,
    stdio: 'ignore',
  });
  app.on('exit', (c) => L('app exit', c));
}
L('start');
let ws;
for (let i = 0; i < 120 && !ws; i++) {
  await sleep(500);
  try {
    const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(
      (x) => x.type === 'page',
    );
    if (t) {
      ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r, j) => {
        ws.onopen = r;
        ws.onerror = j;
      });
    }
  } catch {
    ws = undefined;
  }
}
let id = 0;
const wait = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  wait.get(m.id)?.(m.result?.result?.value);
};
const ev = (x) =>
  Promise.race([
    new Promise((r) => {
      wait.set(++id, r);
      ws.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression: x },
        }),
      );
    }),
    sleep(3000),
  ]);
const BTN =
  "[...document.querySelectorAll('button')].find(b=>/再起動して更新|Restart to update/i.test(b.innerText)||b.querySelector('svg.lucide-download'))";
let last = '';
const t0 = Date.now();
let ok = false;
let n = 1;
while (Date.now() - t0 < 100000) {
  const v = await ev(
    `(()=>{const b=${BTN};return b?'BTN':''})()+[...document.querySelectorAll('[role=progressbar]')].map(e=>e.getAttribute('aria-valuenow')).join()+'|'+[...document.querySelectorAll('button')].map(b=>b.innerText).filter(Boolean).join(',').slice(0,120)`,
  );
  if (v !== last) {
    L(v);
    last = v;
  }
  if (/^BTN/.test(v ?? '')) {
    ok = true;
    break;
  }
  if (process.env.FROM === '0.34.0' && Date.now() - t0 > n * 9000) {
    n++;
    await ev('location.reload()');
  }
  await sleep(200);
}

L('ready', ok);
await sleep(3000);
const { spawnSync } = await import('node:child_process');
const alive = () =>
  spawnSync(
    'tasklist',
    ['/FI', 'IMAGENAME eq VRChatAlbums.exe', '/FO', 'CSV', '/NH'],
    { encoding: 'utf8' },
  )
    .stdout.split('\n')
    .filter((l) => /VRChatAlbums/.test(l)).length;
const ver = () =>
  spawnSync(
    'pwsh',
    [
      '-NoProfile',
      '-C',
      `(Get-Item '${exe}' -EA SilentlyContinue).VersionInfo.ProductVersion`,
    ],
    { encoding: 'utf8' },
  ).stdout.trim();
const D = process.env.DELAY;
if (D.startsWith('none')) {
  L('click close window');
  spawnSync('pwsh', ['-NoProfile', '-C', 'Get-Process VRChatAlbums | Where-Object {$_.MainWindowHandle -ne 0} | ForEach-Object { $_.CloseMainWindow() }']);
  while (alive()) await sleep(50);
  L('old app gone');
  for (let i = 0; i < 20; i++) { await sleep(4000); if (alive()) { L('OPENED BY ITSELF'); break; } }
  L('NONE RESULT alive=', alive(), 'ver=', ver());
} else if (D === 'tray') {
  const sf = path.join(process.env.APPDATA, 'VRChatAlbums', 'v0-settings.json');
  console.log(
    'bg',
    JSON.parse(fs.readFileSync(sf, 'utf8')).backgroundFileCreateFlag,
  );
  L('click close window to tray');
  spawnSync('pwsh', [
    '-NoProfile',
    '-C',
    'Get-Process VRChatAlbums | Where-Object {$_.MainWindowHandle -ne 0} | ForEach-Object { $_.CloseMainWindow() }',
  ]);
  await sleep(30000);
  L('in tray alive=', alive());
  spawn(exe, [], { detached: true, stdio: 'ignore' });
  for (let i = 0; i < 36; i++) {
    await sleep(10000);
    if (!alive()) {
      L('GONE');
      break;
    }
  }
  L('RESULT tray alive=', alive(), 'ver=', ver());
} else if (D === 'long') {
  L('click (leave, recheck)');
  for (let i = 0; i < 90; i++) {
    await sleep(10000);
    if (i % 6 === 5) await ev('location.reload()');
    if (!alive()) {
      L('GONE');
      break;
    }
  }
  L('RESULT long alive=', alive(), 'ver=', ver());
} else if (D === 'leave') {
  L('click (leave open)');
  for (let i = 0; i < 24; i++) {
    await sleep(10000);
    const a = alive();
    if (!a) {
      L('GONE');
      break;
    }
  }
  L('RESULT leave alive=', alive(), 'ver=', ver());
} else {
  L('click close window');
  console.log(
    spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-C',
        'Get-Process VRChatAlbums | Where-Object {$_.MainWindowHandle -ne 0} | ForEach-Object { $_.CloseMainWindow() }',
      ],
      { encoding: 'utf8' },
    ).stdout.trim(),
  );
  while (alive()) await sleep(50);
  L('old app gone');
  await sleep(+D * 1000);
  let code;
  for (let i = 0; i < 200; i++) {
    if (fs.existsSync(exe)) {
      break;
    }
    if (i === 0) L('exe missing, wait');
    await sleep(200);
  }
  let p;
  try {
    p = spawn(exe, [], { detached: true, stdio: 'ignore' });
    p.on('error', (e) => L('spawn error', e.message));
    p.on('exit', (c, sig) => {
      code = c;
      L('REOPENED APP EXIT', c, sig);
    });
  } catch (e) {
    L('spawn threw', e.message);
  }
  L('user reopened, ver on disk=', ver());
  await sleep(75000);
  L(
    'RESULT delay',
    D,
    'reopened exit=',
    code,
    'alive=',
    alive(),
    'ver=',
    ver(),
  );
}
for (const n of ['vrchat-albums', 'VRChatAlbums']) {
  const d = path.join(process.env.APPDATA, n, 'logs');
  if (fs.existsSync(d)) fs.cpSync(d, out + '/logs-' + n, { recursive: true });
}
process.exit(0);
// 1798217527
// tray
// r8
// r9
// r10
