import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';

const [OLD, NEW] = process.argv.slice(2);
const installDir = path.join(process.env.LOCALAPPDATA, 'Programs/vrchat-albums');
const exe = path.join(installDir, 'VRChatAlbums.exe');
const userData = path.join(process.env.APPDATA, 'VRChatAlbums');
const store = path.join(userData, 'logStore');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'check-'));
const raw = path.join(work, 'logs'), photos = path.join(work, 'photos');
fs.mkdirSync('shots', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8', timeout: 60000 }).trim();
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra === '' ? '' : ' | ' + extra}`); };

const install = (v) => {
  execFileSync(path.resolve(`dl/${v}/VRChatAlbums-Setup-${v}.exe`), ['/S'], { timeout: 180000 });
  console.log('installed', ps(`(Get-Item '${exe}').VersionInfo.FileVersion`));
};
/** 作り物の失敗を、開発者のエラー監視へ送らない */
const blockTelemetry = () => {
  const hosts = new Set();
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(cjs|js|asar)$/.test(e.name)) for (const m of fs.readFileSync(p, 'latin1').matchAll(/@([\w.-]+\.sentry\.io)\/\d+/g)) hosts.add(m[1]); } };
  walk(path.join(installDir, 'resources'));
  fs.appendFileSync('C:/Windows/System32/drivers/etc/hosts', '\r\n' + [...hosts].map((h) => `127.0.0.1 ${h}`).join('\r\n') + '\r\n');
  console.log('blocked telemetry hosts', hosts.size);
};
const id = (n) => String(n).padStart(8, '0') + '-0000-4000-8000-000000000000';
const wj = (at, n) => [`${at} Log        -  [Behaviour] Joining wrld_${id(n)}:${10000 + n}~region(jp)`, `${at} Log        -  [Behaviour] Joining or Creating Room: World ${n}`];
const pj = (at, n) => `${at} Log        -  [Behaviour] OnPlayerJoined Player${n} (usr_${id(n)})`;
const now = new Date(); const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; const dot = ym.replace('-', '.');
const month = (m) => path.join(store, m, `logStore-${m}.txt`);
const writeMonth = (m, lines) => { fs.mkdirSync(path.dirname(month(m)), { recursive: true }); fs.writeFileSync(month(m), lines.join('\n') + '\n'); };
const lines = () => fs.readdirSync(store, { recursive: true }).filter((f) => f.endsWith('.txt')).map((f) => path.join(store, f)).filter((f) => fs.statSync(f).isFile()).sort().flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean));
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const worlds = () => { const db = new DatabaseSync(path.join(userData, 'db.sqlite'), { readOnly: true }); try { return db.prepare('select worldName from VRChatWorldJoinLogModels order by joinDateTime').all().map((r) => r.worldName).join(','); } finally { db.close(); } };
const dropDb = () => { for (const f of fs.readdirSync(userData)) if (f.startsWith('db.sqlite')) fs.rmSync(path.join(userData, f)); };

/** 開いて操作し、利用者と同じようにウィンドウを閉じて終わるのを待つ */
const session = async (name, run) => {
  console.log(`--- ${name}`);
  ps(`Start-Process '${exe}' -ArgumentList '--remote-debugging-port=9333'`);
  let browser, page;
  for (let i = 0; i < 60 && !page; i++) { await sleep(1000); try { browser = await chromium.connectOverCDP('http://127.0.0.1:9333'); page = browser.contexts()[0]?.pages()[0]; if (!page) await browser.close(); } catch {} }
  if (!page) throw new Error('no window');
  try { await run(page); } catch (e) { check(`${name}: 途中で止まらない`, false, String(e).slice(0, 400)); await page.screenshot({ path: `shots/error-${name}.png` }).catch(() => {}); }
  await browser.close();
  ps(`Get-Process VRChatAlbums -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | ForEach-Object { $_.CloseMainWindow() }`);
  for (let i = 0; i < 30; i++) { if (ps('@(Get-Process VRChatAlbums -ErrorAction SilentlyContinue).Count') === '0') return; await sleep(1000); }
  throw new Error('app did not close');
};
const ready = async (page) => { await page.locator('[aria-label="設定"]').first().waitFor({ timeout: 60000 }); await sleep(4000); };
const shot = (page, n) => page.screenshot({ path: `shots/${n}.png` });
const openData = async (page) => { await page.locator('[aria-label="設定"]').first().click(); await page.locator('[role="dialog"] nav button', { hasText: 'データ' }).click(); await sleep(800); };
const drop = async (page, p) => {
  const cdp = await page.context().newCDPSession(page);
  const g = page.getByRole('group', { name: '取り込む' }); await g.scrollIntoViewIfNeeded(); const b = await g.boundingBox();
  const at = { x: b.x + b.width / 2, y: b.y + b.height / 2, data: { items: [], files: [p], dragOperationsMask: 1 } };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at });
  await page.locator('[role="dialog"] button', { hasText: /^取り込む$/ }).last().click();
};
const explorerWindows = () => ps(`(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.LocationURL }`);

// ---- 用意
for (const d of [userData, raw, photos]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(userData, 'v0-settings.json'), JSON.stringify({ termsAccepted: true, termsVersion: '1.3', logFilesDir: raw, vrchatPhotoDir: photos, migrationNoticeShown: true }));
fs.writeFileSync(path.join(raw, 'output_log_2025-05-02_00-00-00.txt'), [...wj(`${dot}.01 00:00:00`, 3), pj(`${dot}.01 00:00:05`, 3), ''].join('\n'));
writeMonth('2024-04', [...wj('2024.04.10 10:00:00', 4), pj('2024.04.10 10:00:05', 4)]);
writeMonth('2024-07', [...wj('2024.07.10 10:00:00', 7), pj('2024.07.10 10:00:05', 7)]);

install(OLD); blockTelemetry();
// 0.36.1 までの版は閉じる時に裏で更新を始め、この後のインストールとぶつかるので、古い版の自動更新だけ止める
fs.writeFileSync(path.join(installDir, 'resources/app-update.yml'), 'provider: generic\nurl: http://127.0.0.1:9/\nupdaterCacheDirName: vrchat-albums-updater\n');
await session('0-old', ready);
const L0 = lines(), W0 = worlds(); console.log('old', L0.length, W0);

install(NEW);
await session('1-upgrade', async (page) => { await ready(page); await shot(page, '1-upgrade'); check('正常な時は知らせが出ない', await page.getByText(/読めないログがあります|ログを保存できません/).count() === 0); });
check('更新しても保存したログが同じ', same(lines(), L0), String(lines().length)); check('更新しても訪問の記録が同じ', worlds() === W0, worlds());

const out = path.join(work, 'backup'); fs.mkdirSync(out);
await session('2-export', async (page) => {
  await ready(page); await openData(page); await page.locator('#outputPath').fill(out);
  await page.locator('[role="dialog"] button', { hasText: /^書き出す$/ }).last().click(); await page.getByText('書き出しました').first().waitFor({ timeout: 30000 }); await shot(page, '2-export');
});
const exported = path.join(out, fs.readdirSync(out)[0]); console.log('exported', fs.readdirSync(exported, { recursive: true }).join(' '));

// 古い月と DB を失ったところから、バックアップで戻す
for (const m of ['2024-04', '2024-07']) fs.rmSync(path.dirname(month(m)), { recursive: true }); dropDb();
await session('3-lost', ready); const L3 = lines(), W3 = worlds(); console.log('lost', L3.length, W3);
await session('4-import-undo', async (page) => {
  await ready(page); await openData(page); await drop(page, exported); await page.getByText('取り込みました').first().waitFor({ timeout: 30000 }); await shot(page, '4a-import');
  check('取り込みで1行も欠けずに戻る', same(lines(), L0), `${L3.length} -> ${lines().length}`); check('取り込みで訪問の記録が戻る', worlds() === W0, worlds());
  // 取り込んだ後に遊んだ分は、元に戻しても残るはず
  fs.writeFileSync(path.join(raw, 'output_log_2025-05-03_00-00-00.txt'), [...wj(`${dot}.02 00:00:00`, 9), ''].join('\n'));
  await page.locator('[role="dialog"] button', { hasText: '元に戻す' }).first().click(); await page.getByText('取り込む前に戻しました').first().waitFor({ timeout: 30000 }); await shot(page, '4b-undo');
  await sleep(1500);
  const l = lines(); check('元に戻すと、取り込んだ分だけ消える', L3.every((x) => l.includes(x)) && !l.some((x) => x.startsWith('2024')), String(l.length)); check('元に戻した後の訪問の記録', worlds().split(',').filter((w) => w !== 'World 9').join(',') === W3, worlds());
});
await session('5-import-again', async (page) => {
  await ready(page); await openData(page); await drop(page, exported); await page.getByText('取り込みました').first().waitFor({ timeout: 30000 }); await sleep(1500);
  const l = lines(); check('もう一度取り込むと全部戻り、後から遊んだ分も残る', L0.every((x) => l.includes(x)) && l.some((x) => x.includes('World 9')) && l.length === L0.length + 2, String(l.length)); check('その訪問の記録', worlds() === `World 4,World 7,World 3,World 9`, worlds());
});
const L5 = lines(), W5 = worlds();

// 読めない月
const keep = path.join(work, 'keep.txt'); fs.renameSync(month('2024-07'), keep); fs.mkdirSync(month('2024-07')); dropDb();
await session('6-unreadable', async (page) => {
  const n = page.getByText('読めないログがあります', { exact: true }).first(); await n.waitFor({ timeout: 60000 }).catch(() => {}); await sleep(800); await shot(page, '6-unreadable');
  check('読めない月を知らせる', await n.count() > 0); check('どの月かが出る', await page.getByText('2024年7月').count() > 0);
  await page.getByRole('button', { name: 'フォルダで表示' }).first().click({ timeout: 5000 }); await sleep(4000); const w = explorerWindows(); check('ボタンでログのフォルダが開く', /logStore/i.test(w), w.replaceAll(/\s+/g, ' '));
});
check('ほかの月は読める', worlds() === 'World 4,World 3,World 9', worlds());
fs.rmdirSync(month('2024-07')); fs.renameSync(keep, month('2024-07')); dropDb();
await session('7-recovered', async (page) => { await ready(page); check('直すと知らせは出ない', await page.getByText('読めないログがあります').count() === 0); });
check('直した後の訪問の記録が全部そろう', worlds() === W5, worlds()); check('直した後のログが同じ', same(lines(), L5));

// 新しいログを保存できない
fs.renameSync(month(ym), keep); fs.mkdirSync(month(ym));
fs.writeFileSync(path.join(raw, 'output_log_2025-05-04_00-00-00.txt'), [...wj(`${dot}.03 00:00:00`, 11), ''].join('\n'));
await session('8-savefail', async (page) => {
  const n = page.getByText('ログを保存できません', { exact: true }).first(); await n.waitFor({ timeout: 60000 }).catch(() => {}); check('保存できないことを知らせる', await n.count() > 0);
  await page.locator('[aria-label="設定"]').first().waitFor({ timeout: 30000 }).then(() => check('知らせが出ても、アプリは使える', true)); await sleep(500); await shot(page, '8-savefail');
});
fs.rmdirSync(month(ym)); fs.renameSync(keep, month(ym));
await session('9-saved', async (page) => { await ready(page); check('直すと知らせは出ない(保存)', await page.getByText('ログを保存できません').count() === 0); });
const l9 = lines(); check('保存できなかった分も、直した後に保存される', L5.every((x) => l9.includes(x)) && l9.some((x) => x.includes('World 11')) && l9.length === L5.length + 2, String(l9.length)); check('最後の訪問の記録', worlds() === `World 4,World 7,World 3,World 9,World 11`, worlds());
console.log('installed', ps(`(Get-Item '${exe}').VersionInfo.FileVersion`), 'failed', failed);
process.exit(failed ? 1 : 0);
