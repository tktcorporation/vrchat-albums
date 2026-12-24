/** 読み込み中の一覧。実際の並びと同じ骨組みを薄い面で示す。 */
const SKELETON_DAYS = [
  { key: 'first', visits: 3, photos: [1.6, 1.6, 0.5, 1.6] },
  { key: 'second', visits: 4, photos: [1.6, 0.5, 1.6, 1.6] },
  { key: 'third', visits: 2, photos: [1.6, 1.6, 1.6] },
];

export const GallerySkeleton = () => (
  <div
    aria-hidden
    data-under-toolbar=""
    className="flex-1 animate-pulse overflow-hidden px-6 motion-reduce:animate-none"
  >
    {SKELETON_DAYS.map(({ key, visits, photos }) => (
      <div key={key} className="mb-9 flex">
        <div className="w-60 shrink-0 pr-7">
          <div className="mt-1 mb-5 h-6 w-28 rounded-item bg-muted" />
          {Array.from({ length: visits }, (_, index) => (
            <div key={index} className="flex h-8 items-center gap-2.5">
              <div className="size-5.5 rounded-full bg-muted" />
              <div className="h-3 w-28 rounded-media bg-muted" />
            </div>
          ))}
        </div>
        <div className="flex h-46 min-w-0 flex-1 gap-[3px]">
          {photos.map((ratio, index) => (
            <div
              key={index}
              className="rounded-media bg-muted"
              style={{ flexGrow: ratio }}
            />
          ))}
        </div>
      </div>
    ))}
  </div>
);
