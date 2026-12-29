import { useCallback, useEffect, useState } from 'react';
import { ApiError, get, sentence } from './api';

/** Loads what a screen shows. `error` says what to do, and `load` tries again. */
export function useLoad<T>(address: string, onSessionChanged: () => void) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const load = useCallback(() => {
    // What is shown stays while it loads again. A screen of another address starts afresh: App gives it a key.
    setState(({ data }) => ({ data }));
    get<T>(address).then(
      (data) => setState({ data }),
      (failure) => {
        if (failure instanceof ApiError && failure.status === 401) onSessionChanged();
        else setState(({ data }) => ({ data, error: sentence(failure) }));
      },
    );
  }, [address, onSessionChanged]);
  useEffect(load, [load]);
  return { ...state, load };
}
