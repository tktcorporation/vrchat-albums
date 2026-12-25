import { Cause, Effect, Exit, Option } from 'effect';
import { describe, expect, it } from 'vitest';

import { convertLogLinesToWorldAndPlayerJoinLogInfos } from '.';
import { VRChatLogLineSchema } from '../model';
import { extractWorldJoinInfoFromLogs } from './worldJoinParser';

describe('worldJoinParser', () => {
  describe('extractWorldJoinInfoFromLogs', () => {
    it('ワールド参加ログから正しい情報を抽出できる', () => {
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        ),
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Test World',
        ),
      ];

      const value = Effect.runSync(extractWorldJoinInfoFromLogs(logLines, 0));

      expect(value.logType).toBe('worldJoin');
      expect(value.worldId).toBe('wrld_12345678-1234-1234-1234-123456789abc');
      expect(value.worldInstanceId.value).toBe('12345');
      expect(value.worldName).toBe('Test World');
      expect(value.joinDate).toEqual(new Date('2023-10-08T15:30:45'));
    });

    it('名前の行が無い参加に、次に入ったワールドの名前を付けない', () => {
      const logLines = [
        '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        '2023.10.08 15:31:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abd:23456',
        '2023.10.08 15:31:46 Log        -  [Behaviour] Joining or Creating Room: Next World',
      ].map((line) => VRChatLogLineSchema.parse(line));

      const failed = Effect.runSync(
        Effect.flip(extractWorldJoinInfoFromLogs(logLines, 0)),
      );
      const next = Effect.runSync(extractWorldJoinInfoFromLogs(logLines, 1));

      expect(failed.type).toBe('WORLD_NAME_NOT_FOUND');
      expect(next.worldName).toBe('Next World');
    });

    it.each([
      'Joining wrld_test',
      '[Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abd:1',
    ])('ログの行に似た名前「%s」のワールドも、1回の参加として読む', (name) => {
      const logLines = [
        '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        `2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: ${name}`,
      ].map((line) => VRChatLogLineSchema.parse(line));

      const { logInfos, errors } =
        convertLogLinesToWorldAndPlayerJoinLogInfos(logLines);

      expect(errors).toEqual([]);
      expect(logInfos).toHaveLength(1);
      expect(logInfos[0]).toMatchObject({ worldName: name });
    });

    it('参加した人の名前がワールドの行に似ていても、ワールド名を見つける', () => {
      const logLines = [
        '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        '2023.10.08 15:30:45 Log        -  [Behaviour] OnPlayerJoined Joining wrld_',
        '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Test World',
      ].map((line) => VRChatLogLineSchema.parse(line));

      const info = Effect.runSync(extractWorldJoinInfoFromLogs(logLines, 0));

      expect(info.worldName).toBe('Test World');
    });

    it('ワールド名が見つからない場合はエラーを返す', () => {
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        ),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('WORLD_NAME_NOT_FOUND');
        }
      }
    });

    it('無効なワールドIDの場合はエラーを返す', () => {
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_1234567-1234-1234-1234-123456789abc:12345',
        ),
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Test World',
        ),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('INVALID_WORLD_ID');
        }
      }
    });

    it('ログ形式が不正な場合はLOG_FORMAT_MISMATCHエラーを返す', () => {
      const logLines = [
        VRChatLogLineSchema.parse('2023.10.08 15:30:45 Log - Invalid format'),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('LOG_FORMAT_MISMATCH');
        }
      }
    });

    it('インスタンスIDがないワールドIDのみの場合はINVALID_INSTANCE_IDエラーを返す', () => {
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc',
        ),
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Test World',
        ),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('INVALID_INSTANCE_ID');
        }
      }
    });

    it('インスタンスIDが不正な形式（wrld_xxx）の場合はINVALID_INSTANCE_IDエラーを返す', () => {
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:wrld_5992ac87-4df8-4fb5-8a6c-e29688135aca',
        ),
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Test World',
        ),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('INVALID_INSTANCE_ID');
          if (failOpt.value.type === 'INVALID_INSTANCE_ID') {
            expect(failOpt.value.instanceId).toBe(
              'wrld_5992ac87-4df8-4fb5-8a6c-e29688135aca',
            );
          }
        }
      }
    });

    it('コロンの後にインスタンスIDが空の場合はINVALID_INSTANCE_IDエラーを返す', () => {
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:',
        ),
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Test World',
        ),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('INVALID_INSTANCE_ID');
        }
      }
    });

    it('ワールド名が検索上限の境界(20行目)にある場合でも抽出できる', () => {
      // WORLD_NAME_SEARCH_LIMIT = 20 の境界テスト
      const fillerLine = VRChatLogLineSchema.parse(
        '2023.10.08 15:30:45 Log        -  [Behaviour] Some other log line',
      );
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        ),
        // 19行のフィラー行（index 1-19）
        ...Array.from({ length: 19 }, () => fillerLine),
        // index 20 = Joining行(index 0) + 20 → 検索上限ちょうど内
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Boundary World',
        ),
      ];

      const value = Effect.runSync(extractWorldJoinInfoFromLogs(logLines, 0));
      expect(value.worldName).toBe('Boundary World');
    });

    it('ワールド名が検索上限を超えた位置(21行目)にある場合はエラーを返す', () => {
      // WORLD_NAME_SEARCH_LIMIT = 20 の範囲外テスト
      const fillerLine = VRChatLogLineSchema.parse(
        '2023.10.08 15:30:45 Log        -  [Behaviour] Some other log line',
      );
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        ),
        // 20行のフィラー行（index 1-20）
        ...Array.from({ length: 20 }, () => fillerLine),
        // index 21 = Joining行(index 0) + 21 → 検索上限外
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Too Far World',
        ),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('WORLD_NAME_NOT_FOUND');
        }
      }
    });

    it('リージョン付きインスタンスIDを正しくパースできる', () => {
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:04307~region(jp)',
        ),
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room: Test World',
        ),
      ];

      const value = Effect.runSync(extractWorldJoinInfoFromLogs(logLines, 0));

      expect(value.worldInstanceId.value).toBe('04307~region(jp)');
    });

    it('ワールド名が空白のみの場合、例外を投げず INVALID_WORLD_NAME エラーを返す', () => {
      // 旧実装は .parse() で ZodError を throw し、Effect の Exit 外で Defect 化して
      // 同一バッチのログ解析全体を巻き込んでいた。型付き Fail に収まることを固定する。
      const logLines = [
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:45 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        ),
        VRChatLogLineSchema.parse(
          '2023.10.08 15:30:46 Log        -  [Behaviour] Joining or Creating Room:    ',
        ),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      // Defect(Die) ではなく型付き Fail であること
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('INVALID_WORLD_NAME');
        }
      }
    });

    it('日時が不正な値の場合、INVALID_DATETIME エラーを返す', () => {
      const logLines = [
        VRChatLogLineSchema.parse(
          '9999.99.99 99:99:99 Log        -  [Behaviour] Joining wrld_12345678-1234-1234-1234-123456789abc:12345',
        ),
        VRChatLogLineSchema.parse(
          '9999.99.99 99:99:99 Log        -  [Behaviour] Joining or Creating Room: Test World',
        ),
      ];

      const exit = Effect.runSyncExit(
        extractWorldJoinInfoFromLogs(logLines, 0),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value.type).toBe('INVALID_DATETIME');
        }
      }
    });
  });
});
