import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { VRChatLogFilePathSchema } from '../../vrchatLogFileDir/model';
import { getLogLinesFromLogFile } from './logFileReader';

/** VRChat が書き込んでいる途中のログを読むときの、最後の行の扱い */
describe('getLogLinesFromLogFile の skipUnterminatedLastLine', () => {
  let dir: string;

  beforeEach(() => {
    dir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'log-file-reader-'));
  });

  afterEach(() => {
    nodeFs.rmSync(dir, { recursive: true, force: true });
  });

  const read = (content: string, skipUnterminatedLastLine: boolean) => {
    const filePath = path.join(dir, 'output_log_2024-01-01_00-00-00.txt');
    nodeFs.writeFileSync(filePath, content);
    return Effect.runPromise(
      getLogLinesFromLogFile({
        logFilePath: VRChatLogFilePathSchema.parse(filePath),
        includesList: ['keep'],
        skipUnterminatedLastLine,
      }),
    );
  };

  it('改行で終わっていない最後の行を読まない', async () => {
    expect(await read('keep 1\nkeep 2', true)).toEqual(['keep 1']);
  });

  it('改行で終わっていれば、最後の行も読む', async () => {
    expect(await read('keep 1\r\nkeep 2\r\n', true)).toEqual([
      'keep 1',
      'keep 2',
    ]);
  });

  it('切れた行が抽出の対象でなければ、前の行を落とさない', async () => {
    expect(await read('keep 1\nother', true)).toEqual(['keep 1']);
  });

  it('指定しなければ、改行の無い最後の行も読む', async () => {
    expect(await read('keep 1\nkeep 2', false)).toEqual(['keep 1', 'keep 2']);
  });
});
