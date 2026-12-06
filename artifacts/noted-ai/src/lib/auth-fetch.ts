import { setAuthTokenGetter, setBaseUrl } from '@workspace/api-client-react';
import { API_BASE_URL } from './api-url';
import { supabase } from './supabase';

export function initAuthFetch() {
  if (API_BASE_URL) {
    setBaseUrl(API_BASE_URL);
  }
  setAuthTokenGetter(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token ?? null;
  });
}
