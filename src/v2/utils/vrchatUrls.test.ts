import { describe, expect, it } from 'vitest';

import { visitUrls } from './vrchatUrls';

const worldId = 'wrld_00000000-0000-4000-8000-000000000001';

describe('VRChat の URL', () => {
  it('インスタンスがある訪問では、ワールドとインスタンスの両方を返す', () => {
    expect(
      visitUrls({
        worldId,
        worldInstanceId:
          '12345~private(usr_00000000-0000-4000-8000-000000000002)~canRequestInvite~region(jp)',
      }),
    ).toEqual({
      world: `https://vrchat.com/home/world/${worldId}/info`,
      instance: `https://vrchat.com/home/launch?worldId=${worldId}&instanceId=12345~private(usr_00000000-0000-4000-8000-000000000002)~canRequestInvite~region(jp)`,
    });
  });

  it.each([null, ''])(
    'インスタンス ID が %j の訪問では、ワールドだけを返す',
    (worldInstanceId) => {
      expect(visitUrls({ worldId, worldInstanceId })).toEqual({
        world: `https://vrchat.com/home/world/${worldId}/info`,
        instance: null,
      });
    },
  );

  it('インスタンス ID の記号で URL が途切れない', () => {
    const worldInstanceId = '1~nonce(a&b#c+d e%f)';
    const { instance } = visitUrls({ worldId, worldInstanceId });
    const { searchParams, hash } = new URL(instance ?? '');
    expect(searchParams.get('worldId')).toBe(worldId);
    expect(searchParams.get('instanceId')).toBe(worldInstanceId);
    expect(hash).toBe('');
  });
});
