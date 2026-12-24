import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { dialog, visitDetails } = vi.hoisted(() => ({
  dialog: vi.fn((_props: { players: unknown }) => null),
  visitDetails: vi.fn(),
}));
vi.mock('./ShareDialog', () => ({ ShareDialog: dialog }));
vi.mock('./useVisit', () => ({ useVisit: visitDetails }));

import { VisitShareDialog } from './VisitShareDialog';

const player = (playerName: string) => ({
  id: playerName,
  playerId: null,
  playerName,
  joinDateTime: new Date(0),
  createdAt: new Date(0),
  updatedAt: new Date(0),
});
const world = { data: null, isFetching: false, refetch: vi.fn() };
const open = (players: ReturnType<typeof player>[] | null) => {
  dialog.mockClear();
  visitDetails.mockReturnValue({ name: 'World', world, players });
  render(
    <VisitShareDialog
      visit={{
        key: 'a',
        joinDateTime: new Date(0),
        worldInfo: null,
        photos: [],
      }}
      players={[player('known')]}
      worldId="wrld_1"
      onClose={vi.fn()}
      onRestoreFocus={vi.fn()}
    />,
  );
  return dialog.mock.calls[0][0].players;
};

describe('VisitShareDialog', () => {
  it('名前を取り直している間は、行が読み終えた名前を使う', () => {
    expect(open(null)).toEqual([player('known')]);
  });

  it('取り直した名前が届いたら、それを使う', () => {
    expect(open([player('fresh')])).toEqual([player('fresh')]);
  });
});
