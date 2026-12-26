/** 絵の長い辺の大きさ */
const PHOTO_SIZE = 128;
/** 枚数の丸の高さ */
const BADGE_SIZE = 22;
/** 右端に空ける幅。空けないと、OS が大きさを丸めて枚数の丸の端を切ることがある */
const EDGE = 2;

/**
 * ドラッグの間、ポインターに付ける絵を PNG で描く。2 枚以上なら枚数を重ねる。
 * 読めない写真もファイルは渡せるので、写真の代わりに無地の面を描く。
 *
 * @param scale 画面の 1px を何 px で描くか
 */
export const drawDragImage = async (
  photo: HTMLImageElement,
  count: number,
  scale: number,
): Promise<Uint8Array> => {
  const isReadable = photo.naturalWidth > 0;
  const [originalWidth, originalHeight] = isReadable
    ? [photo.naturalWidth, photo.naturalHeight]
    : [16, 9];
  const ratio = PHOTO_SIZE / Math.max(originalWidth, originalHeight);
  const width = Math.max(1, originalWidth * ratio);
  const height = Math.max(1, originalHeight * ratio);
  // 枚数の丸は、写真の右上から半分はみ出させる。
  const margin = count > 1 ? BADGE_SIZE / 2 : 0;
  const canvas = new OffscreenCanvas(
    Math.ceil((width + margin + EDGE) * scale),
    Math.ceil((height + margin) * scale),
  );
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('2D canvas is unavailable');
  }
  context.scale(scale, scale);
  context.imageSmoothingQuality = 'high';
  const colors = getComputedStyle(document.documentElement);
  if (isReadable) {
    context.drawImage(photo, 0, margin, width, height);
  } else {
    context.fillStyle = `hsl(${colors.getPropertyValue('--muted')})`;
    context.fillRect(0, margin, width, height);
  }
  if (count > 1) {
    const { fontFamily } = getComputedStyle(document.body);
    const text = String(count);
    context.font = `600 12px ${fontFamily}`;
    const badgeWidth = Math.max(
      BADGE_SIZE,
      context.measureText(text).width + 12,
    );
    const left = width + margin - badgeWidth;
    context.fillStyle = `hsl(${colors.getPropertyValue('--primary')})`;
    context.beginPath();
    context.roundRect(left, 0, badgeWidth, BADGE_SIZE, BADGE_SIZE / 2);
    context.fill();
    context.fillStyle = `hsl(${colors.getPropertyValue('--primary-foreground')})`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, left + badgeWidth / 2, BADGE_SIZE / 2 + 0.5);
  }
  const blob = await canvas.convertToBlob();
  return new Uint8Array(await blob.arrayBuffer());
};
