import { useQuery, type QueryKey, type UseQueryResult } from "@tanstack/react-query";

export function useOfflineQuery<TData>(
  queryKey: QueryKey,
  queryFn: () => Promise<TData>,
  offlineFallback: () => Promise<TData>,
  options?: {
    enabled?: boolean;
    staleTime?: number;
  },
): UseQueryResult<TData> {
  return useQuery({
    queryKey,
    queryFn: async () => {
      if (navigator.onLine) {
        try {
          return await queryFn();
        } catch {
          // offline or server error — fall through to Dexie
        }
      }
      return offlineFallback();
    },
    enabled: options?.enabled,
    staleTime: options?.staleTime ?? 30_000,
    retry: (failureCount) => {
      if (!navigator.onLine) return false;
      return failureCount < 2;
    },
  });
}
