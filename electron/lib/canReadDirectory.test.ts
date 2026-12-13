import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { canReadDirectory } from './canReadDirectory';

describe('canReadDirectory', () => {
  it('開けるフォルダのみを受け付ける', async () => {
    expect(
      await canReadDirectory(fileURLToPath(new URL('.', import.meta.url))),
    ).toBe(true);
    expect(await canReadDirectory(fileURLToPath(import.meta.url))).toBe(false);
    expect(
      await canReadDirectory(
        fileURLToPath(new URL('./nonexistent-path', import.meta.url)),
      ),
    ).toBe(false);
    expect(await canReadDirectory('')).toBe(false);
  });
});
