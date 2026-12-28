import { useCallback, useEffect, useState } from 'react';
import { ApiError, get, type Member } from './api';
import { Header } from './Header';
import { navigate, screenKey, watchAddress } from './navigate';
import { About } from './pages/About';
import { Diary } from './pages/Diary';
import { Register } from './pages/Register';
import { Search } from './pages/Search';
import { SignIn } from './pages/SignIn';

/** undefined: not known yet; null: a visitor. */
type Session = Member | null | undefined;

export function App() {
  const [address, setAddress] = useState({ pathname: location.pathname, hash: location.hash });
  const path = address.pathname;
  const [member, setMember] = useState<Session>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => watchAddress(window, () => setAddress({ pathname: location.pathname, hash: location.hash })), []);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setMember(await get<Member>('/api/me'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setMember(null);
      else setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const signedIn = useCallback(async () => {
    await load();
    navigate('/diary');
  }, [load]);
  const signedOut = useCallback(() => {
    setMember(null);
    navigate('/');
  }, []);

  const registering = path === '/join' || path === '/setup';
  // Every unknown address is the diary of a member, or the sign-in page of a visitor.
  const known = ['/diary', '/search', '/about'].includes(path);
  useEffect(() => {
    if (member === null && !registering && path !== '/') navigate('/');
    if (member && !registering && !known) navigate('/diary');
  }, [member, registering, path, known]);

  function screen() {
    if (failed) {
      return (
        <div role="alert">
          <h1>cinedex</h1>
          <p>Le serveur ne répond pas. Vérifiez votre connexion et réessayez.</p>
          <button type="button" onClick={load}>
            Réessayer
          </button>
        </div>
      );
    }
    if (member === undefined) return <p role="status">Chargement…</p>;
    if (!member) {
      return registering ? (
        <Register key={screenKey(address)} setup={path === '/setup'} onSignedIn={signedIn} />
      ) : (
        <SignIn onSignedIn={signedIn} />
      );
    }
    if (registering) {
      return (
        <>
          <h1>Vous êtes déjà connecté</h1>
          <p>Ce lien n'a pas été utilisé. Pour créer un autre compte, déconnectez-vous d'abord.</p>
          <a href="/diary">Voir mon journal</a>
        </>
      );
    }
    return (
      <>
        <Header member={member} path={path} onSignedOut={signedOut} />
        {path === '/search' && <Search onSessionChanged={load} />}
        {path === '/about' && <About />}
        {path === '/diary' && <Diary member={member} onSignedOut={signedOut} onSessionChanged={load} />}
      </>
    );
  }

  return <main>{screen()}</main>;
}
