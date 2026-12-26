import { beforeAll, describe, expect, it } from 'vitest';

import { refuseFileDrops } from './refuseFileDrops';

/** 要素の上へ引いてきたときの、画面の応え方 */
const dragOver = (types: string[], accept = false) => {
  const dataTransfer = { types, dropEffect: 'copy' };
  const event = Object.assign(
    new Event('dragover', { bubbles: true, cancelable: true }),
    { dataTransfer },
  );
  const target = document.body.appendChild(document.createElement('div'));
  if (accept) {
    target.addEventListener('dragover', (e) => e.preventDefault());
  }
  target.dispatchEvent(event);
  target.remove();
  return { ...dataTransfer, isHandled: event.defaultPrevented };
};

describe('refuseFileDrops', () => {
  beforeAll(refuseFileDrops);

  it('受け取らない場所では、ファイルを落とせないことを示す', () => {
    expect(dragOver(['Files'])).toMatchObject({
      dropEffect: 'none',
      isHandled: true,
    });
  });

  it('受け取る場所と、ファイルでないものには手を出さない', () => {
    expect(dragOver(['Files'], true).dropEffect).toBe('copy');
    expect(dragOver(['text/plain'])).toMatchObject({
      dropEffect: 'copy',
      isHandled: false,
    });
  });
});
