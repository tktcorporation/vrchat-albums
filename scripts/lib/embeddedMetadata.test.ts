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
});
