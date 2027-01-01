/**
 * VRChat で撮った元の写真を、公開してよい形に作り直す。
 *
 *   pnpm import:landing-photos <元の写真のフォルダ> <書き出し先>
 *
 * 縮小して描き直すことで、埋め込まれた撮影者とワールドの ID を落とす。
 * 並べ方を決められるよう、撮った日時とワールド名を一覧で出す。ID と撮影者は出さない。
 * 元の写真は公開できないので、リポジトリの中には置かせない。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { Transformer } from '@napi-rs/image';
import { readVrcXmp } from '@vrchat-albums/exif-native';
import consola from 'consola';

import { findEmbeddedMetadata } from '../../scripts/lib/embeddedMetadata';

const REPOSITORY = path.resolve(import.meta.dirname, '../..');
/** 一覧で 2 倍の細かさで見せ、別ウィンドウで大きく開いても粗くならない長さ */
const LONG_EDGE = 2560;
const JPEG_QUALITY = 86;
const TAKEN_AT = /(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})/;

/** ファイル名にワールドの ID を足すツールがあるので、一覧に出す前に伏せる */
const withoutIds = (name: string) =>
  name.replaceAll(/(?:wrld|usr|grp)_[0-9a-f-]{36}/gi, '…');

const [source, output] = process.argv.slice(2).map((dir) => path.resolve(dir));
if (!source || !output) {
  consola.error('元の写真のフォルダと、書き出し先を渡してください');
  process.exit(1);
}
const fromRepository = path.relative(REPOSITORY, source);
// Windows では、別のドライブにあると絶対パスが返る
if (!fromRepository.startsWith('..') && !path.isAbsolute(fromRepository)) {
  consola.error('元の写真は、リポジトリの外に置いてください');
  process.exit(1);
}
fs.mkdirSync(output, { recursive: true });
// 前に書き出した写真が残っていると、選び直して外した写真が混ざる
if (fs.readdirSync(output).length > 0) {
  consola.error('書き出し先は、空のフォルダにしてください');
  process.exit(1);
}

const originals = fs
  .readdirSync(source, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.png$/i.test(file))
  .toSorted((a, b) => path.basename(a).localeCompare(path.basename(b)));

if (originals.length === 0) {
  consola.error('PNG の写真が見つかりません');
  process.exit(1);
}

// 途中の写真で失敗したときに半端な結果を残さないよう、全部そろってから書き出す
const photos: { name: string; photo: Buffer }[] = [];
const rows = [];
for (const [index, file] of originals.entries()) {
  consola.info(withoutIds(file));
  const original = path.join(source, file);
  const image = new Transformer(fs.readFileSync(original));
  const { width, height } = await image.metadata();
  const scale = Math.min(1, LONG_EDGE / Math.max(width, height));
  const photo = await image
    .resize(Math.round(width * scale), Math.round(height * scale))
    .jpeg(JPEG_QUALITY);

  const left = findEmbeddedMetadata(photo);
  if (left.length > 0) {
    consola.error(
      `${withoutIds(file)}: 付帯情報が残りました（${left.join('、')}）`,
    );
    process.exit(1);
  }
  const name = `${String(index + 1).padStart(2, '0')}.jpg`;
  photos.push({ name, photo });

  const taken = TAKEN_AT.exec(path.basename(file));
  rows.push({
    写真: name,
    元のファイル: withoutIds(path.basename(file)),
    撮った日時: taken ? `${taken[1]} ${taken[2]}:${taken[3]}` : '読めません',
    ワールド: readVrcXmp(original)?.worldDisplayName ?? '読めません',
    大きさ: `${width}x${height}`,
  });
}
for (const { name, photo } of photos) {
  fs.writeFileSync(path.join(output, name), photo);
}
console.table(rows);
