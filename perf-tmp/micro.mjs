import fs from 'node:fs';

import { FastResizeFilter, Transformer } from '@napi-rs/image';

const cpu = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
const S = `${process.env.PERF}/src/`;
for (const f of ['00_1920x1080.png', '16_2560x1440.png', '20_3840x2160.png']) {
  const b = fs.readFileSync(S + f);
  const V = {
    decode: () => new Transformer(b).rawPixels(),
    'resize raw': () => new Transformer(b).resize(512).rawPixels(),
    'fast raw': () => new Transformer(b).fastResize({ width: 512 }).rawPixels(),
    'resize webp': () => new Transformer(b).resize(512).webp(80),
    'fast webp': () => new Transformer(b).fastResize({ width: 512 }).webp(80),
    'fast hamming webp': () =>
      new Transformer(b)
        .fastResize({ width: 512, filter: FastResizeFilter.Hamming })
        .webp(80),
  };
  const sum = Object.fromEntries(Object.keys(V).map((k) => [k, []]));
  for (let r = 0; r < 25; r++) {
    for (const [k, fn] of Object.entries(V)) {
      const c = cpu();
      await fn();
      if (r > 1) {
        sum[k].push(cpu() - c);
      }
    }
  }
  for (const [k, v] of Object.entries(sum)) {
    v.sort((x, y) => x - y);
    console.log(
      'MICRO',
      f,
      k.padEnd(18),
      v[Math.floor(v.length / 2)].toFixed(1),
      'ms',
    );
  }
}
