import * as fs from 'node:fs';

import { Transformer } from '@napi-rs/image';
import { describe, expect, it } from 'vitest';

import { findEmbeddedMetadata } from './embeddedMetadata';

const original = fs.readFileSync(
  'packages/exif-native/tests/fixtures/VRChat_2026-04-11_xmp_sample.png',
);

/** 中身は何でもよいので、無地の画像で確かめる */
const plain = () => Transformer.fromRgbaPixels(Buffer.alloc(64, 255), 4, 4);

describe('findEmbeddedMetadata', () => {
  it('VRChat が書き出した PNG の付帯情報を見つける', () => {
    expect(findEmbeddedMetadata(original)).toEqual(
      expect.arrayContaining(['iTXt', 'VRChat の ID']),
    );
  });

  it('書き出した JPEG と WebP には何も残らない', async () => {
    expect(findEmbeddedMetadata(await plain().jpeg(80))).toEqual([]);
    expect(findEmbeddedMetadata(await plain().webp(80))).toEqual([]);
  });

  it('JPEG の Exif と、WebP の XMP を見つける', async () => {
    const jpeg = await plain().jpeg(80);
    const exif = Buffer.from('ffe10008457869660000', 'hex');
    expect(
      findEmbeddedMetadata(
        Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]),
      ),
    ).toEqual(['APP1']);

    const webp = await plain().webp(80);
    const xmp = Buffer.from('XMP \u0002\0\0\0ab', 'latin1');
    expect(findEmbeddedMetadata(Buffer.concat([webp, xmp]))).toEqual(['XMP']);
  });

  it('画素のデータより後ろに付いた情報も見つける', async () => {
    const jpeg = await plain().jpeg(80);
    const exif = Buffer.from('ffe10008457869660000', 'hex');
    const end = jpeg.length - 2;
    expect(
      findEmbeddedMetadata(
        Buffer.concat([
          jpeg.subarray(0, end),
          Buffer.from([0xff]),
          exif,
          jpeg.subarray(end),
        ]),
      ),
    ).toEqual(['APP1']);
    expect(findEmbeddedMetadata(Buffer.concat([jpeg, exif]))).toEqual([
      '読めない部分',
    ]);
  });

  it('途中で切れた画像と、画像でないデータは通さない', async () => {
    for (const image of [
      await plain().jpeg(80),
      await plain().png(),
      await plain().webp(80),
    ]) {
      expect(findEmbeddedMetadata(image)).toEqual([]);
      expect(findEmbeddedMetadata(image.subarray(0, -1))).toContain(
        '読めない部分',
      );
    }
    expect(findEmbeddedMetadata(Buffer.alloc(0))).toEqual(['読めない形式']);
  });

  it('詰め物や区切りをはさんだ正しい画像を読み違えない', async () => {
    const jpeg = await plain().jpeg(80);
    const insert = (offset: number, hex: string) =>
      Buffer.concat([
        jpeg.subarray(0, offset),
        Buffer.from(hex, 'hex'),
        jpeg.subarray(offset),
      ]);
    const end = jpeg.length - 2;
    expect(findEmbeddedMetadata(insert(2, 'fffe00046869'))).toEqual([
      'コメント',
    ]);
    expect(findEmbeddedMetadata(insert(2, 'ffffe10004abcd'))).toEqual(['APP1']);
    expect(findEmbeddedMetadata(insert(end, 'ffd0'))).toEqual([]);

    const webp = await plain().webp(80);
    const odd = Buffer.from('ICCP\u0001\0\0\0a\0', 'latin1');
    const xmp = Buffer.from('XMP \u0002\0\0\0ab', 'latin1');
    expect(findEmbeddedMetadata(Buffer.concat([webp, odd, xmp]))).toEqual([
      'XMP',
    ]);
  });
});
