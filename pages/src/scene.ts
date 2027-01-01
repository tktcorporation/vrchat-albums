import scene from './scene.json';

/**
 * 1 つのアプリの窓の中で、写真が片づき、いた人が出て、人の名前で探す所まで続く場面。
 *
 * 窓の中身は実際の画面写真で、場面ごとに重ねて切り替える。写真だけは 1 枚ずつの絵を同じ位置に
 * 重ね、散らかった位置や、探した後の位置へ動かす。窓は画面に留め、スクロールで場面を進める。
 * スクリプトが動かないときは、並び終わった画面写真と文がそのまま並ぶ。
 */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Shot = 'library' | 'people' | 'typing' | 'found';

/** 押されないときに、自分から片づけ始めるまでの時間 */
const AUTO_TIDY_MS = 4500;
/** 名前を入れた欄を見せておく時間 */
const TYPING_MS = 1700;
/** 写真が動き終わるまでの時間。CSS の動きの長さに合わせる */
const MOVE_MS = 1400;

/** 散らかった写真の中心（窓の幅に対する %）と傾き。並びが偏らないように手で決めている。 */
const WIDE_MESS = [
  [-9, 13, -11],
  [17, 7, 7],
  [41, 6, -5],
  [66, 8, 8],
  [92, 2, -7],
  [109, 21, 11],
  [78, 25, -6],
  [31, 24, 10],
  [2, 37, 8],
  [23, 47, -8],
  [47, 56, 5],
  [71, 48, -9],
  [100, 45, 7],
];
const NARROW_MESS = [
  [10, 10, -11],
  [45, 3, 7],
  [82, 12, -7],
  [26, 34, 9],
  [62, 30, -5],
  [93, 38, 10],
  [5, 62, -8],
  [90, 68, -9],
  [30, 88, 7],
  [66, 95, -6],
];

const query = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const story = query('[data-story]');
const stage = query('[data-story] > .stage');
const root = query('[data-scene]');
const [shots, prints] = document.querySelectorAll<HTMLElement>('[data-camera]');
const captions = document.querySelectorAll<HTMLElement>('[data-caption]');
const button = query<HTMLButtonElement>('[data-tidy]');
const isNarrow = matchMedia('(max-width: 700px)');

const setVars = (
  element: HTMLElement,
  vars: Record<string, string | number>,
) => {
  for (const [name, value] of Object.entries(vars)) {
    element.style.setProperty(`--${name}`, String(value));
  }
};

/** 同じワールドの写真が隣り合って散らからないよう、離れた番号へ割り当てる。 */
const spread = (index: number, count: number) => (index * 7 + 3) % count;

const current = () => (isNarrow.matches ? scene.narrow : scene.wide);

/** 窓の幅を 100 とした位置と大きさ */
const toPercent = ({ x, y, w, h }: Box) => {
  const { width } = current();
  return Object.fromEntries(
    Object.entries({ x, y, w, h }).map(([key, value]) => [
      key,
      (value / width) * 100,
    ]),
  );
};

const slotsFor = (tiles: Box[], kind: string) =>
  tiles.map((tile) => {
    const slot = document.createElement('div');
    slot.className = `slot slot-${kind}`;
    setVars(slot, toPercent(tile));
    return slot;
  });

let photos = new Map<string, HTMLElement>();

/** 今の窓の幅に合わせて、場面ごとの画面写真と 1 枚ずつの写真を置く。 */
const lay = () => {
  const { library, found } = current();
  const size = isNarrow.matches ? 'narrow' : 'wide';
  const mess = isNarrow.matches ? NARROW_MESS : WIDE_MESS;
  shots.querySelectorAll('.shot, .slot').forEach((element) => {
    element.remove();
  });
  shots.append(
    ...(['people', 'typing', 'found'] as const).map((name) => {
      const image = new Image();
      image.className = `shot shot-${name}`;
      image.src = `./screenshots/${size}/${name}.webp`;
      image.alt = '';
      return image;
    }),
    ...slotsFor(library, 'library'),
    ...slotsFor(found, 'found'),
  );

  photos = new Map(
    [...library, ...found].map(({ print }) => {
      const photo = document.createElement('div');
      photo.className = 'print';
      const image = new Image();
      image.src = `./screenshots/prints/${print}.webp`;
      image.alt = '';
      photo.append(image);
      return [print, photo];
    }),
  );
  library.forEach(({ print, ...tile }, index) => {
    const [x, y, turn] = mess[spread(index, mess.length)];
    const { x: left, y: top, w, h } = toPercent(tile);
    setVars(photos.get(print)!, {
      dx: x - left - w / 2,
      dy: y - top - h / 2,
      turn: `${turn}deg`,
      delay: `${index * 40}ms`,
    });
  });
  prints.replaceChildren(...photos.values());
  arrange('library');
};

/** 写真を、その場面で並ぶ位置へ動かす。並ばない写真は消す。 */
const arrange = (name: 'library' | 'found') => {
  const tiles = new Map(
    current()[name].map(({ print, ...tile }) => [print, tile]),
  );
  for (const [print, photo] of photos) {
    const tile = tiles.get(print);
    photo.classList.toggle('out', !tile);
    if (tile) {
      setVars(photo, toPercent(tile));
    }
  }
};

/** 窓の中の見せたい所へ寄る。渡さなければ全体を見せる。 */
const lookAt = (box?: Box) => {
  const { width, height } = current();
  const scale = box ? Math.min(width / box.w, height / box.h) : 1;
  const offset = (start: number, length: number, full: number) =>
    -Math.min(
      Math.max(start + length / 2 - full / scale / 2, 0),
      full - full / scale,
    );
  setVars(root, {
    scale,
    left: box ? (offset(box.x, box.w, width) / width) * 100 : 0,
    top: box ? (offset(box.y, box.h, height) / width) * 100 : 0,
  });
};

const show = (shot: Shot) => {
  root.dataset.shot = shot;
};

let step = 0;
let timers: ReturnType<typeof setTimeout>[] = [];
let autoTidy: ReturnType<typeof setTimeout> | undefined;
let tidiedAt = 0;

const isMessy = () => root.classList.contains('messy');
const setMessy = (messy: boolean) => {
  clearTimeout(autoTidy);
  root.classList.toggle('messy', messy);
  button.textContent = messy ? '整理する' : 'もう一回';
  if (!messy) {
    tidiedAt = performance.now();
  }
};

const scenes = [
  () => {
    arrange('library');
    show('library');
    lookAt();
  },
  () => {
    arrange('library');
    show('people');
    const { x, y, width, height } = current().people;
    // 押したワールドの行も入るよう、窓の左の端から見せる。狭い画面では、名前が読めるようカードだけに寄る
    const left = isNarrow.matches ? x - 48 : 0;
    lookAt({ x: left, y: y - 60, w: x + width + 24 - left, h: height + 90 });
  },
  () => {
    arrange('library');
    show('typing');
    const { x, y, width, height } = current().typing;
    // 狭い画面では、入れた文字のある左側だけを大きく見せる
    const w = isNarrow.matches ? width * 0.7 : width + 80;
    lookAt({ x: isNarrow.matches ? x - 16 : x - 40, y: y - 90, w, h: height });
    timers.push(
      setTimeout(() => {
        show('found');
        root.classList.add('moving');
        lookAt();
        arrange('found');
      }, TYPING_MS),
      setTimeout(() => {
        root.classList.remove('moving');
      }, TYPING_MS + MOVE_MS),
    );
  },
];

const setStep = (next: number) => {
  step = next;
  timers.forEach(clearTimeout);
  timers = [];
  root.classList.remove('moving');
  story.dataset.step = String(next);
  captions.forEach((caption, index) => {
    caption.classList.toggle('on', index === next);
  });
  // 見えない間は、入手のボタンへ移れないようにする
  captions[0].inert = next !== 0;
  button.inert = next !== 0;
  setVars(story, { caption: `${captions[next].offsetHeight}px` });
  scenes[next]();
};

/**
 * 1 場面分の高さ。innerHeight はスマホのアドレス欄の出入りで変わるので、
 * 100svh で決まる .stage の高さを使う。
 */
const stepHeight = () => stage.offsetHeight;
let unit = 0;
let progress = 0;

/** どこまで送ったかで場面を決める。少し送っただけでも、散らかったままにはしない。 */
const follow = () => {
  progress = -story.getBoundingClientRect().top / unit;
  if (progress > 0.1 && isMessy()) {
    setMessy(false);
  }
  const next = Math.min(Math.max(Math.round(progress - 0.05), 0), 2);
  if (next !== step) {
    setStep(next);
  }
};

story.classList.add('live');
unit = stepHeight();
lay();
setMessy(true);
setStep(0);
follow();
button.hidden = false;
button.addEventListener('click', () => {
  // キーボードでは、ひとりでに片づき始めた瞬間の「整理する」が「もう一回」に当たる。
  // 片づいている途中は受け付けず、散らかった状態へ戻さない
  const isTidying = !isMessy() && performance.now() - tidiedAt < MOVE_MS;
  if (!isTidying) {
    setMessy(!isMessy());
  }
});
// 押せることに気づかなくても、片づく所まで見えるようにする。
// 動きを減らす設定では、CSS 側で動かさずに切り替える
if (isMessy()) {
  autoTidy = setTimeout(() => {
    setMessy(false);
  }, AUTO_TIDY_MS);
}
addEventListener('scroll', follow, { passive: true });
addEventListener('resize', () => {
  setVars(story, { caption: `${captions[step].offsetHeight}px` });
  // スマホを回して高さが変わっても、見ていた場面を保つ
  if (unit !== stepHeight()) {
    unit = stepHeight();
    if (progress > 0 && progress < captions.length) {
      scrollTo(0, story.offsetTop + progress * unit);
    }
  }
  follow();
});
isNarrow.addEventListener('change', () => {
  lay();
  setStep(step);
});
// 書体が届くと文の高さが変わる
document.fonts.ready.then(
  () => {
    setVars(story, { caption: `${captions[step].offsetHeight}px` });
  },
  () => {},
);
