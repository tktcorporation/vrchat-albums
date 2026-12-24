import { useEffect, useState } from 'react';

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

/** 一覧のウィンドウが渡した「見る写真」。`opened` は渡されるたびに増える。 */
const useViewerSession = () => {
  const [current, setCurrent] = useState<{
    opened: number;
    session: ViewerSession;
  } | null>(null);
  useEffect(() => {
    const unsubscribe = window.Main?.onViewerSession((json) => {
      const session = parseViewerSession(json);
      setCurrent((previous) => ({
        opened: (previous?.opened ?? 0) + 1,
        session,
      }));
    });
    window.Main?.viewerReady();
    return unsubscribe;
  }, []);
  return current;
};

/** 写真のウィンドウ。写真の色が分かりやすいように、テーマの設定によらず暗くする。 */
export const ViewerApp = () => {
  useEffect(() => setRootTheme(true), []);
  useSharedLanguage();
  const current = useViewerSession();
  return (
    <TrpcWrapper>
      <ErrorBoundary onReload={() => window.location.reload()}>
        {current && current.session.photos.length > 0 && (
          <Viewer key={current.opened} session={current.session} />
        )}
        <Toaster />
      </ErrorBoundary>
    </TrpcWrapper>
  );
};
