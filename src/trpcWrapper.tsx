import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import type { FC, ReactNode } from 'react';
import { useMemo } from 'react';

import { trpcClient, trpcReact } from './trpc';

// 既定では起動時をつながっているとみなすため、オフラインで起動すると復帰に気づけない。
onlineManager.setOnline(navigator.onLine);

const MOCK_API = import.meta.env.VITE_MOCK_API === 'true';

interface Props {
  children: ReactNode;
}
export const TrpcWrapper: FC<Props> = ({ children }) => {
  if (MOCK_API) {
    // console.log('USING MOCK MODE');

    return children;
  }

  // oxlint-disable-next-line react/rules-of-hooks -- MOCK_API はビルド時定数のため、条件付き early return の後でも hooks の呼び出し順序は安定している
  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          // 問い合わせ先はアプリの Main プロセスなので、オフラインでも止めない。
          mutations: {
            networkMode: 'always',
            retry: false,
            onError: (error) => {
              console.error('Mutation error:', error);
            },
          },
          queries: {
            networkMode: 'always',
            retry: false,
            refetchOnWindowFocus: false,
            staleTime: Number.POSITIVE_INFINITY,
          },
        },
      }),
    [],
  );
  return (
    <trpcReact.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </trpcReact.Provider>
  );
};
