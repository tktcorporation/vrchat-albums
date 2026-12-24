import { useEffect, useMemo, useState } from 'react';

import { Toaster } from '@/components/ui/toaster';
import { TrpcWrapper } from '@/trpcWrapper';

import { ErrorBoundary } from '../components/ErrorBoundary';
import { useI18n } from '../i18n/store';
import { setRootTheme } from '../utils/theme';
import { parseViewerSession, type ViewerSession } from './session';
import { Viewer } from './Viewer';

/** 一覧のウィンドウで言語を変えたら、開いている写真のウィンドウにも反映する。 */
const useSharedLanguage = () => {
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === useI18n.persist.getOptions().name) {
        void useI18n.persist.rehydrate();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);
};

/**
 * 「見る写真」・消した写真・全画面かどうか・写真ごとに回した角度。
 * 写真を開き直しても続く状態なので、開くたびに作り直す `Viewer` の外で持つ。
 */
const useViewerWindow = () => {
  /** `opened` は渡されるたびに増える */
  const [current, setCurrent] = useState<{
    opened: number;
    session: ViewerSession;
  } | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [rotations, setRotations] = useState<Readonly<Record<string, number>>>(
    {},
  );
  useEffect(() => {
    const stopRemoved = window.Main?.onPhotosRemoved((ids) => {
      setRemoved((previous) => new Set([...previous, ...ids]));
    });
    // 全画面は OS の操作で終わることもあるので、main の知らせだけを正とする。
    const stopFullScreen = window.Main?.onViewerFullScreen(setIsFullScreen);
    const stopSession = window.Main?.onViewerSession((json) => {
      const session = parseViewerSession(json);
      setCurrent((previous) => ({
        opened: (previous?.opened ?? 0) + 1,
        session,
      }));
    });
    window.Main?.viewerReady();
    return () => {
      stopRemoved?.();
      stopFullScreen?.();
      stopSession?.();
    };
  }, []);
  const photos = useMemo(
    () => current?.session.photos.filter(({ id }) => !removed.has(id)),
    [current, removed],
  );
  return { current, photos, isFullScreen, rotations, setRotations };
};

/** 写真のウィンドウ。写真の色が分かりやすいように、テーマの設定によらず暗くする。 */
export const ViewerApp = () => {
  useEffect(() => setRootTheme(true), []);
  useSharedLanguage();
  const { current, photos, isFullScreen, rotations, setRotations } =
    useViewerWindow();
  const isEmpty = photos?.length === 0;
  useEffect(() => {
    if (isEmpty) {
      window.Main?.Close();
    }
  }, [isEmpty]);
  return (
    <TrpcWrapper>
      <ErrorBoundary onReload={() => window.location.reload()}>
        {current && photos && photos.length > 0 && (
          <Viewer
            key={current.opened}
            photos={photos}
            visits={current.session.visits}
            startId={current.session.startId}
            isFullScreen={isFullScreen}
            rotations={rotations}
            onRotationsChange={setRotations}
          />
        )}
        <Toaster />
      </ErrorBoundary>
    </TrpcWrapper>
  );
};
