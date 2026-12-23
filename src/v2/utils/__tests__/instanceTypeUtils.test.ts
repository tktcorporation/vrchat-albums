import { describe, expect, it } from 'vitest';

import {
  getInstanceAccess,
  getInstanceType,
  getInstanceTypeLabel,
} from '../instanceTypeUtils';

const USER = 'usr_12345678-1234-1234-1234-123456789abc';
const GROUP = 'grp_12345678-1234-1234-1234-123456789abc';

describe('getInstanceType', () => {
  it.each([
    ['12345', 'public'],
    ['0abb3e08-82db-43f1-b6fe-ee59c2ffc335', 'public'],
    ['12345~region(jp)', 'public'],
    ['12345~jp', 'public'],
    ['12345~us(e)', 'public'],
    [`12345~hidden(${USER})~region(jp)`, 'friends+'],
    [`12345~friends(${USER})~region(jp)`, 'friends'],
    [`12345~private(${USER})~region(jp)`, 'invite'],
    [`12345~private(${USER})~canRequestInvite~region(jp)`, 'invite+'],
    [`12345~group(${GROUP})~region(jp)`, 'group'],
    [`12345~group(${GROUP})~groupAccessType(members)~region(jp)`, 'group'],
    [`12345~group(${GROUP})~groupAccessType(plus)~region(jp)`, 'group+'],
    [
      `12345~group(${GROUP})~groupAccessType(public)~region(jp)`,
      'group-public',
    ],
    [`12345~groupPublic(${GROUP})`, 'group-public'],
  ])('%s は %s', (id, expected) => {
    expect(getInstanceType(id)).toBe(expected);
  });

  it('指定の順序が違っても同じ種別になる', () => {
    expect(
      getInstanceType(`12345~region(jp)~canRequestInvite~private(${USER})`),
    ).toBe('invite+');
  });

  it.each([
    null,
    '',
    '12345~',
    '12345~~jp',
    '12345~something',
    '12345~toolong',
  ])('%s は読み取れない', (id) => {
    expect(getInstanceType(id)).toBeNull();
  });
});

it('一覧の印は、だれが入れるかで 4 つにまとまる', () => {
  expect(getInstanceAccess('public')).toBe('open');
  expect(getInstanceAccess('friends+')).toBe('friends');
  expect(getInstanceAccess('invite+')).toBe('invite');
  expect(getInstanceAccess('group-public')).toBe('group');
});

it('表記は VRChat のアプリ内の名前になる', () => {
  expect(getInstanceTypeLabel('invite+')).toBe('Invite+');
  expect(getInstanceTypeLabel('group-public')).toBe('Group Public');
});
