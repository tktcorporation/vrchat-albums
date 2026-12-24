// 中身の違うファイルを増やす（同じ中身だと、2 回目からの読み込みと検査が速くなるため）
import fs from 'node:fs';
import path from 'node:path';
const [n, prefix = 'v'] = process.argv.slice(2);
const dir = path.join(process.env.PERF, 'src');
const old = new Date(Date.now() - 60 * 864e5);
for (const f of fs.readdirSync(dir).filter((x) => /^\d\d_/.test(x))) {
  const b = fs.readFileSync(path.join(dir, f));
  for (let i = 0; i < +n; i++)
    fs.writeFileSync(
      path.join(dir, `${prefix}${i}-${f}`),
      Buffer.concat([b, Buffer.from(`${prefix}${i}${f}${Math.random()}`)]),
    );
}
for (const f of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, f), old, old);
