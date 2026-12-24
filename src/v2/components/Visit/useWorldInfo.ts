import { trpcReact } from '@/trpc';

import { useI18n } from '../../i18n/store';
import type { Visit } from '../PhotoGallery/dayGroups';
import { useDetailsReady } from './detailsReady';

/**
 * ワールドの名前・画像を取得する。
 * 同じワールドは react-query のキャッシュを共有するため、何か所から呼んでも問い合わせは 1 回になる。
 */
export const useWorldInfo = (worldId: string | null) => {
  const ready = useDetailsReady();
  return trpcReact.vrchatApi.getVrcWorldInfoByWorldId.useQuery(worldId ?? '', {
    enabled: ready && worldId !== null && worldId !== '',
    // 取れなかったとき（オフラインなど）は null が入る。長く覚えず、つながったら取り直す。
    staleTime: (query) => (query.state.data ? 1000 * 60 * 30 : 1000 * 60),
    gcTime: 1000 * 60 * 60,
    refetchOnWindowFocus: false,
    refetchOnReconnect: (query) => (query.state.data ? false : 'always'),
  });
};

/** 画面に出すワールドの名前。取得できるまでは、ログに残った名前を使う。 */
export const worldNameOf = (
  worldInfo: Visit['worldInfo'],
  fetchedName: string | undefined,
  unknownName: string,
): string =>
  fetchedName || worldInfo?.worldName || worldInfo?.worldId || unknownName;

export const useWorldName = (worldInfo: Visit['worldInfo']): string => {
  const { t } = useI18n();
  const { data } = useWorldInfo(worldInfo?.worldId ?? null);
  return worldNameOf(worldInfo, data?.name, t('locationHeader.ungrouped'));
};
