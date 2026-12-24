// ウイルス対策の検査が、写真を読む・先頭だけ読む・サムネイルを書く時間にどれだけ足すか
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Transformer } from '@napi-rs/image';
const label = process.argv[2];
const P = process.env.PERF;
const files = fs
  .readdirSync(path.join(P, 'src'))
  .filter((f) => f.startsWith(process.argv[3]))
  .map((f) => path.join(P, 'src', f));
const half = files.length >> 1;
const def = () => {
  try {
    return (
      +execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          '(Get-Process MsMpEng | Measure-Object -Property CPU -Sum).Sum',
        ],
        { encoding: 'utf8' },
      ).trim() || 0
    );
  } catch {
    return 0;
  }
};
const own = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
const run = async (name, items, fn, conc = 3) => {
  const d = def();
  const c = own();
  const t = performance.now();
  let i = 0;
  await Promise.all(
    Array.from({ length: conc }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
  const wall = performance.now() - t;
  const cpu = own() - c;
  console.log(
    'IO',
    label,
    name.padEnd(22),
    'n',
    items.length,
    'wall/枚',
    (wall / items.length).toFixed(2),
    'ms cpu/枚',
    (cpu.toFixed(0) / items.length) | 0,
    'ms defender/枚',
    (((def() - d) * 1000) / items.length).toFixed(1),
    'ms',
  );
};
const A = files.slice(0, half);
const B = files.slice(half);
const head = async (f) => {
  const h = await fs.promises.open(f);
  await h.read(Buffer.alloc(65536), 0, 65536, 0);
  await h.close();
};
await run('写真を読む 1回目', A, (f) => fs.promises.readFile(f));
await run('写真を読む 2回目', A, (f) => fs.promises.readFile(f));
await run('先頭だけ読む 1回目', B, head);
await run('先頭だけ読む 2回目', B, head);
await run('stat', files, (f) => fs.promises.stat(f));
const webp = await new Transformer(fs.readFileSync(files[0]))
  .fastResize({ width: 512 })
  .webp(80);
const out = path.join(P, `out-${label}`);
fs.mkdirSync(out, { recursive: true });
const names = Array.from({ length: 500 }, (_, i) =>
  path.join(out, `${i}.webp`),
);
await run('サムネイルを書く', names, async (f) => {
  await fs.promises.writeFile(
    `${f}.tmp`,
    Buffer.concat([webp, Buffer.from(f)]),
  );
  await fs.promises.utimes(`${f}.tmp`, new Date(), new Date());
  await fs.promises.rename(`${f}.tmp`, f);
});
await run('サムネイルを読む', names, (f) => fs.promises.readFile(f), 6);
console.log('IO', label, 'cpus', os.cpus().length, os.cpus()[0].model);
