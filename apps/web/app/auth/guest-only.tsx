'use client';

import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@tichsan/api-client';
import { Button } from '@tichsan/ui';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { errorText } from '../messages';

export function GuestOnly({ children }: { children: ReactNode }) {
  const account = useQuery({
    queryKey: ['account'],
    queryFn: api.account,
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  // Revalidate cached account data before deciding which screen to show.
  if (account.isFetchedAfterMount && account.isSuccess) redirect('/workspace');

  const guest = account.isFetchedAfterMount && account.error instanceof ApiError && account.error.status === 401;
  if (guest) return children;

  return <main id="main" className="auth-main"><div className="auth-panel">
    {!account.isFetchedAfterMount || account.isPending || account.isFetching
      ? <p role="status">Đang kiểm tra phiên đăng nhập…</p>
      : <div className="message error" role="alert">{errorText(account.error)} <Button type="button" className="button-secondary" onClick={() => void account.refetch()}>Thử lại</Button></div>}
  </div></main>;
}
