import { useCallback, useEffect, useState } from 'react';
import { ApiError, get, sentence } from './api';

/** Loads what a screen shows. `error` says what to do, and `load` tries again. */
export function useLoad<T>(address: string, onSessionChanged: () => void) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const load = useCallback(() => {
    setState({});
    get<T>(address).then(
      (data) => setState({ data }),
      (failure) => {
        if (failure instanceof ApiError && failure.status === 401) onSessionChanged();
        else setState({ error: sentence(failure) });
      },
    );
  }, [address, onSessionChanged]);
  useEffect(load, [load]);
  return { ...state, load };
}
