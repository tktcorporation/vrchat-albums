/**
 * 画像に埋め込まれた付帯情報を探す。
 *
 * VRChat は写真に撮影者とワールドの ID を埋め込むので、公開する画像に残っていないことを
 * 確かめるために使う（scripts/lint-published-images.ts、playwright/landing/importPhotos.ts）。
 */

/** 画像を正しく表示するための情報なので、残っていてよい JPEG の区画（JFIF、色の変換、色の定義） */
const ALLOWED_JPEG_SEGMENTS = new Set([0xe0, 0xe2, 0xee]);
const ALLOWED_PNG_CHUNKS = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'pHYs',
  'sBIT',
  'bKGD',
]);
const ALLOWED_WEBP_CHUNKS = new Set([
  'VP8 ',
  'VP8L',
  'VP8X',
  'ALPH',
  'ANIM',
  'ANMF',
  'ICCP',
]);

/** 終わりまで読み切れなければ、読めなかった所に付帯情報が残っているかもしれない */
const UNREADABLE = '読めない部分';

const JPEG_SCAN = 0xda;
const JPEG_END = 0xd9;
const JPEG_COMMENT = 0xfe;

/** 画素のデータを読み飛ばし、次の区画の始まりを返す。無ければ末尾を返す。 */
const skipJpegScan = (data: Buffer, start: number): number => {
  let offset = start;
  while (offset + 1 < data.length) {
    const next = data[offset + 1];
    const isPixelData = next === 0x00 || (next >= 0xd0 && next <= 0xd7);
    if (data[offset] === 0xff && next !== 0xff && !isPixelData) {
      return offset;
    }
    offset += 1;
  }
  return data.length;
};

const jpegSegments = (data: Buffer): string[] => {
  const found: string[] = [];
  let offset = 2;
  while (offset + 2 <= data.length && data[offset] === 0xff) {
    const marker = data[offset + 1];
    if (marker === 0xff) {
      // 区画の前には詰め物の 0xff を置ける
      offset += 1;
      continue;
    }
    if (marker === JPEG_END) {
      return offset + 2 === data.length ? found : [...found, UNREADABLE];
    }
    if (offset + 4 > data.length) {
      break;
    }
    if (marker === JPEG_COMMENT) {
      found.push('コメント');
    } else if (
      marker >= 0xe0 &&
      marker <= 0xef &&
      !ALLOWED_JPEG_SEGMENTS.has(marker)
    ) {
      found.push(`APP${marker - 0xe0}`);
    }
    offset += 2 + data.readUInt16BE(offset + 2);
    if (marker === JPEG_SCAN) {
      offset = skipJpegScan(data, offset);
    }
  }
  return [...found, UNREADABLE];
};

const pngChunks = (data: Buffer): string[] => {
  const found: string[] = [];
  let offset = 8;
  while (offset + 8 <= data.length) {
    const type = data.toString('latin1', offset + 4, offset + 8);
    if (!ALLOWED_PNG_CHUNKS.has(type)) {
      found.push(type);
    }
    offset += 12 + data.readUInt32BE(offset);
  }
  return offset === data.length ? found : [...found, UNREADABLE];
};

const webpChunks = (data: Buffer): string[] => {
  const found: string[] = [];
  let offset = 12;
  while (offset + 8 <= data.length) {
    const type = data.toString('latin1', offset, offset + 4);
    if (!ALLOWED_WEBP_CHUNKS.has(type)) {
      found.push(type.trim());
    }
    const size = data.readUInt32LE(offset + 4);
    offset += 8 + size + (size % 2);
  }
  return offset === data.length ? found : [...found, UNREADABLE];
};

const containerMetadata = (data: Buffer): string[] => {
  if (data.toString('latin1', 0, 2) === '\u00ff\u00d8') {
    return jpegSegments(data);
  }
  if (data.toString('latin1', 1, 4) === 'PNG') {
    return pngChunks(data);
  }
  if (data.toString('latin1', 8, 12) === 'WEBP') {
    return webpChunks(data);
  }
  return ['読めない形式'];
};

/** 区画の種類によらず、残っていてはいけない文字列 */
const VRCHAT_TRACES = /(?:wrld|usr|grp)_[0-9a-f]{8}-|ns\.vrchat\.com/;

/** 残っている付帯情報の名前を返す。空なら公開してよい。 */
export const findEmbeddedMetadata = (data: Buffer): string[] => {
  const found = containerMetadata(data);
  return VRCHAT_TRACES.test(data.toString('latin1'))
    ? [...found, 'VRChat の ID']
    : found;
};
