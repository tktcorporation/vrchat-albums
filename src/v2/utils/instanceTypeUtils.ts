import { match } from 'ts-pattern';

/**
 * VRChat のインスタンス種別。
 * 表記は VRChat のアプリ内の名前に合わせる。
 */
export type InstanceType =
  | 'public'
  | 'friends+'
  | 'friends'
  | 'invite+'
  | 'invite'
  | 'group'
  | 'group+'
  | 'group-public';

/** 一覧で種別を示す印。だれが入れるかの違いで 4 つにまとめる。 */
export type InstanceAccess = 'open' | 'group' | 'friends' | 'invite';

/**
 * インスタンス ID から種別を読み取る。
 *
 * ID は `12345~private(usr_…)~canRequestInvite~region(jp)` のように、番号の後ろへ `~` 区切りの指定が続く。
 * 指定の順序は決まっておらず、同じ `private`・`group` でも付く指定によって種別が変わるため、全体を見て決める。
 * 種別の指定が無いものは Public になる。読めない形（空・知らない指定だけ）は null を返す。
 */
export const getInstanceType = (
  worldInstanceId: string | null,
): InstanceType | null => {
  if (!worldInstanceId) {
    return null;
  }
  const [name, ...tags] = worldInstanceId.split('~');
  if (name === '' || tags.includes('')) {
    return null;
  }
  const has = (prefix: string) => tags.some((tag) => tag.startsWith(prefix));

  if (has('hidden(')) {
    return 'friends+';
  }
  if (has('friends(')) {
    return 'friends';
  }
  if (has('private(')) {
    return tags.includes('canRequestInvite') ? 'invite+' : 'invite';
  }
  if (has('groupPublic(')) {
    return 'group-public';
  }
  if (has('group(')) {
    return match(
      tags
        .find((tag) => tag.startsWith('groupAccessType('))
        ?.slice('groupAccessType('.length, -1),
    )
      .with('public', () => 'group-public' as const)
      .with('plus', () => 'group+' as const)
      .otherwise(() => 'group' as const);
  }
  const knownPublicTag =
    /^(region\([a-z]+\)|nonce\(.*\)|[a-z]{2,3}(\([a-z0-9]+\))?)$/;
  return tags.every((tag) => knownPublicTag.test(tag)) ? 'public' : null;
};

export const getInstanceTypeLabel = (type: InstanceType): string =>
  match(type)
    .with('public', () => 'Public')
    .with('friends+', () => 'Friends+')
    .with('friends', () => 'Friends')
    .with('invite+', () => 'Invite+')
    .with('invite', () => 'Invite')
    .with('group', () => 'Group')
    .with('group+', () => 'Group+')
    .with('group-public', () => 'Group Public')
    .exhaustive();

export const getInstanceAccess = (type: InstanceType): InstanceAccess =>
  match(type)
    .with('public', () => 'open' as const)
    .with('friends+', 'friends', () => 'friends' as const)
    .with('invite+', 'invite', () => 'invite' as const)
    .with('group', 'group+', 'group-public', () => 'group' as const)
    .exhaustive();
