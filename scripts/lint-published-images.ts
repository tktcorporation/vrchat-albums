#!/usr/bin/env node

/**
 * 公開する画像に、撮影者やワールドの ID などの付帯情報が残っていないことを確かめる。
 *
 * リポジトリもランディングページも誰でも見られるため、VRChat で撮った元の写真が
 * 混ざると、撮影者とワールドの ID まで公開される。
 */

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

import consola from 'consola';

import { findEmbeddedMetadata } from './lib/embeddedMetadata';

const ROOT = path.resolve(import.meta.dirname, '..');
const IMAGE = /\.(?:png|jpe?g|webp|avif|gif|heic|heif|tiff?|bmp)$/i;
const ALLOWED = new Set([
  // 埋め込まれた情報の読み取りを確かめるための見本
  'packages/exif-native/tests/fixtures/VRChat_2026-04-11_xmp_sample.png',
  // 残っているのは画像の向きと解像度だけ
  'README-image/new-join-list.jpg',
]);

// コミットする前にも気付けるよう、まだ追加していないファイルも見る
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  { cwd: ROOT, encoding: 'utf8' },
)
  .split('\0')
  .filter((file) => IMAGE.test(file) && !ALLOWED.has(file))
  .filter((file) => fs.existsSync(path.join(ROOT, file)));

const problems = files.flatMap((file) => {
  const found = findEmbeddedMetadata(fs.readFileSync(path.join(ROOT, file)));
  return found.length > 0 ? [`${file}: ${found.join('、')}`] : [];
});

if (problems.length > 0) {
  consola.error(
    `公開する画像に付帯情報が残っているか、読めない画像があります。VRChat の写真は pnpm import:landing-photos で作り直し、ほかの画像は付帯情報を消した PNG・JPEG・WebP にしてください。\n${problems.join('\n')}`,
  );
  process.exit(1);
}
consola.success(`公開する画像 ${files.length} 枚に付帯情報はありません`);
