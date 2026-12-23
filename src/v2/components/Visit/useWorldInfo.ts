import { trpcReact } from '@/trpc';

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
