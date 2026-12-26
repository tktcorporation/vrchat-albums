// 配布された latest.yml の sha512 と、落としたインストーラが同じかを確かめる
import { createHash } from 'node:crypto';
import fs from 'node:fs';
for (const v of process.argv.slice(2)) {
  const yml = fs.readFileSync(`dl/${v}/latest.yml`, 'utf8');
  const got = createHash('sha512').update(fs.readFileSync(`dl/${v}/VRChatAlbums-Setup-${v}.exe`)).digest('base64');
  if (!yml.includes(`version: ${v}`) || !yml.includes(got)) throw new Error(`mismatch ${v}`);
  console.log('verified', v);
}
