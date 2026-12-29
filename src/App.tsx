import { useCallback, useEffect, useState } from 'react';
import { Account } from './Account';
import { ApiError, get, type Member } from './api';
import { AccountButton, Navigation } from './Navigation';
import { navigate, screenKey, watchAddress } from './navigate';
import { About } from './pages/About';
import { Diary } from './pages/Diary';
import { Members, Profile } from './pages/Members';
import { Register } from './pages/Register';
import { Search } from './pages/Search';
import { SignIn } from './pages/SignIn';
import { AddViewing, ChangeViewing } from './pages/Viewing';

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
  const filmId = path.match(/^\/films\/(\d+)$/)?.[1];
  const entryId = path.match(/^\/entries\/([\w-]+)$/)?.[1];
  const memberId = path.match(/^\/members\/([\w-]+)$/)?.[1];
  const known = ['/diary', '/search', '/members', '/about'].includes(path) || !!filmId || !!entryId || !!memberId;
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
        {path === '/search' && <Search onSessionChanged={load} />}
        {path === '/about' && <About />}
        {path === '/members' && <Members onSessionChanged={load} />}
        {memberId && <Profile key={path} memberId={memberId} onSessionChanged={load} />}
        {filmId && <AddViewing key={path} filmId={filmId} onSessionChanged={load} />}
        {entryId && <ChangeViewing key={path} entryId={entryId} onSessionChanged={load} />}
        {path === '/diary' && <Diary onSessionChanged={load} />}
      </>
    );
  }

  if (failed || !member || registering) return <main>{screen()}</main>;
  const account = path === '/diary' || path === '/members';
  // The form of a viewing has no bar on a phone: its own button leads back.
  const classes = [
    'shell',
    account && 'has-account-button',
    path === '/diary' && 'on-diary',
    (filmId || entryId) && 'on-form',
  ];
  return (
    <div className={classes.filter(Boolean).join(' ')}>
      <Navigation path={path} />
      <main>
        {screen()}
        {account && <AccountButton path={path} />}
      </main>
      <Account member={member} onSignedOut={signedOut} onSessionChanged={load} />
    </div>
  );
}
