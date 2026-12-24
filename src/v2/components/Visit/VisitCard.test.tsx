import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/trpc', () => ({ trpcReact: {} }));

import { showVisitCard } from './VisitCard';

const showPopover = vi.fn();
let row: HTMLButtonElement;
let photo: HTMLButtonElement;

/** 行の上端と下端だけを決める。写真は基準に使うだけで、位置を見ない。 */
const placeRow = (top: number) => {
  row.getBoundingClientRect = () =>
    ({ top, bottom: top + 32 }) as unknown as DOMRect;
};

describe('写真から訪問のカードを開く', () => {
  beforeEach(() => {
    row = document.createElement('button');
    row.dataset.visitKey = 'wrld_1/100';
    photo = document.createElement('button');
    const card = document.createElement('div');
    card.showPopover = showPopover;
    // jsdom は popover を持たない。
    Object.defineProperty(row, 'popoverTargetElement', { value: card });
    for (const element of [row, photo]) {
      element.scrollIntoView = vi.fn();
    }
    const toolbar = document.createElement('div');
    toolbar.className = 'album-toolbar';
    toolbar.getBoundingClientRect = () =>
      ({ bottom: 52 }) as unknown as DOMRect;
    document.body.replaceChildren(toolbar, row, card, photo);
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.clearAllMocks();
  });

  it('訪問の行が見えていれば、行を選んで横に開く', () => {
    placeRow(100);
    showVisitCard('wrld_1/100', photo);
    expect(showPopover).toHaveBeenCalledWith({ source: row });
    expect(document.activeElement).toBe(row);
  });

  it.each([
    ['操作バーの後ろ', 30],
    ['画面の下', window.innerHeight - 10],
  ])('訪問の行が%sに隠れていれば、写真の横に開く', (_, top) => {
    placeRow(top);
    showVisitCard('wrld_1/100', photo);
    expect(photo.scrollIntoView).toHaveBeenCalled();
    expect(showPopover).toHaveBeenCalledWith({ source: photo });
    expect(document.activeElement).toBe(photo);
  });

  it('一覧に無い訪問では何もしない', () => {
    showVisitCard('wrld_2/200', photo);
    expect(showPopover).not.toHaveBeenCalled();
  });
});
