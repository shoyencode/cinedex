import { useCallback, useEffect, useRef, useState } from 'react';
import { Account } from './Account';
import { ApiError, get, type Member } from './api';
import { AccountButton, Navigation } from './Navigation';
import { followLinks, navigate, screenKey, watchAddress } from './navigate';
import { About } from './pages/About';
import { Cards } from './pages/Cards';
import { Categories } from './pages/Categories';
import { Data } from './pages/Data';
import { Devices } from './pages/Devices';
import { Diary } from './pages/Diary';
import { FilmPage, type Saved } from './pages/FilmPage';
import { Import } from './pages/Import';
import { Members, Profile } from './pages/Members';
import { Privacy } from './pages/Privacy';
import { OldPasskeys, Recover } from './pages/Recover';
import { Register } from './pages/Register';
import { type LastSearch, Search } from './pages/Search';
import { SharedCategories } from './pages/SharedCategories';
import { SignIn } from './pages/SignIn';
import { AddViewing, ChangeViewing } from './pages/Viewing';
import { Watchlist } from './pages/Watchlist';

const titles: Record<string, string> = {
  diary: 'Mon journal',
  search: 'Rechercher un film',
  members: 'Membres',
  cards: 'Mes cartes',
  about: 'À propos',
  categories: 'Mes catégories',
  'shared-categories': 'Ajouter des catégories',
  devices: 'Mes appareils',
  import: 'Importer depuis Letterboxd',
  data: 'Mes données',
  privacy: 'Confidentialité',
  account: 'Mon compte',
  watchlist: 'Films à voir',
  films: 'Film',
  review: 'Ajouter au journal',
  entries: 'Modifier un visionnage',
};

const sharedPath = '/shared-categories';

/** undefined: not known yet; null: a visitor. */
type Session = Member | null | undefined;

export function App() {
  const [address, setAddress] = useState({ pathname: location.pathname, hash: location.hash });
  const path = address.pathname;
  const [member, setMember] = useState<Session>(undefined);
  const [failed, setFailed] = useState(false);
  // The passkey just created by a recovery, while the offer to remove the others stands; '' once they are removed.
  const [recovered, setRecovered] = useState<string>();

  useEffect(() => watchAddress(window, () => setAddress({ pathname: location.pathname, hash: location.hash })), []);
  useEffect(() => followLinks(document, window), []);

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
    setRecovered(undefined);
    // A visitor who opened a share link stays on it, with what follows "#".
    if (location.pathname !== sharedPath) navigate('/diary');
  }, [load]);
  const signedOut = useCallback(() => {
    setMember(null);
    setRecovered(undefined);
    navigate('/');
  }, []);

  const registering = ['/join', '/setup', '/recover'].includes(path);
  // Every unknown address is the diary of a member, or the sign-in page of a visitor.
  const [, filmId, reviewing] = path.match(/^\/films\/(\d+)(\/review)?$/) ?? [];
  const entryId = path.match(/^\/entries\/([\w-]+)$/)?.[1];
  const memberId = path.match(/^\/members\/([\w-]+)$/)?.[1];
  const known =
    [
      '/diary',
      '/search',
      '/cards',
      '/members',
      '/about',
      '/categories',
      sharedPath,
      '/devices',
      '/import',
      '/data',
      '/privacy',
      '/account',
      '/watchlist',
    ].includes(path) ||
    !!filmId ||
    !!entryId ||
    !!memberId;
  useEffect(() => {
    if (member === null && !registering && path !== '/' && path !== sharedPath) navigate('/');
    if (member && !registering && !known) navigate('/diary');
    // Old links and bookmarks: the account used to sit at the bottom of the diary.
    if (member && path === '/diary' && address.hash === '#account') navigate('/account');
  }, [member, registering, path, known, address.hash]);

  // A new screen without a new page: say its name, and start reading and tabbing from its top.
  const title = member && !registering ? (titles[reviewing ? 'review' : (path.split('/')[1] ?? '')] ?? '') : '';
  useEffect(() => {
    document.title = memberId ? 'Profil · cinedex' : title ? `${title} · cinedex` : 'cinedex';
  }, [title, memberId]);
  const shown = useRef(path);
  const lastSearch = useRef<LastSearch>(null);
  const saved = useRef<Saved>(null);
  useEffect(() => {
    if (shown.current === path) return;
    shown.current = path;
    document.querySelector('main')?.focus({ preventScroll: true });
    // The results are kept for the way back from a film, through its form or the profile of an author, and nowhere else.
    if (!/^\/(search$|films\/|entries\/|members\/)/.test(path)) lastSearch.current = null;
    // The screen that follows a form has read it by now.
    saved.current = null;
    // The page stays: ask again who is signed in, which another tab may have changed. Any other failure is left to
    // the screen, so that a form being filled in is not lost.
    get<Member>('/api/me').then(
      (now) =>
        setMember((before) => {
          if (!before || before.id === now.id) return before;
          lastSearch.current = null;
          setRecovered(undefined);
          return now;
        }),
      (failure) => {
        if (failure instanceof ApiError && failure.status === 401) setMember((before) => before && null);
      },
    );
  }, [path]);

  const onSaved = useCallback((now: Saved) => {
    saved.current = now;
  }, []);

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
      if (path === '/recover') {
        const onRecovered = async (passkey: string) => {
          setRecovered(passkey);
          await load();
          // Not if the person has gone to another screen while the key was created.
          if (location.pathname === '/recover') navigate('/diary');
        };
        return <Recover key={screenKey(address)} onRecovered={onRecovered} />;
      }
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
          <p>
            Ce lien n'a pas été utilisé. Pour {path === '/recover' ? 'récupérer' : 'créer'} un autre compte,
            déconnectez-vous d'abord.
          </p>
          <a href="/diary">Voir mon journal</a>
        </>
      );
    }
    return (
      <>
        {path === '/search' && <Search last={lastSearch} onSessionChanged={load} />}
        {path === '/account' && <Account member={member} onSignedOut={signedOut} onSessionChanged={load} />}
        {path === '/about' && <About />}
        {path === '/cards' && <Cards onSessionChanged={load} />}
        {path === '/categories' && <Categories onSessionChanged={load} />}
        {path === sharedPath && <SharedCategories key={address.hash} hash={address.hash} onSessionChanged={load} />}
        {path === '/privacy' && <Privacy />}
        {path === '/data' && <Data member={member} onSignedOut={signedOut} onSessionChanged={load} />}
        {path === '/devices' && <Devices member={member} onSessionChanged={load} />}
        {path === '/watchlist' && <Watchlist onSessionChanged={load} />}
        {path === '/import' && <Import onSessionChanged={load} />}
        {path === '/members' && <Members member={member} onSessionChanged={load} />}
        {memberId && <Profile key={path} memberId={memberId} onSessionChanged={load} />}
        {filmId && !reviewing && <FilmPage key={path} filmId={filmId} saved={saved} onSessionChanged={load} />}
        {filmId && reviewing && <AddViewing key={path} filmId={filmId} onSaved={onSaved} onSessionChanged={load} />}
        {entryId && <ChangeViewing key={path} entryId={entryId} onSaved={onSaved} onSessionChanged={load} />}
        {path === '/diary' && recovered !== undefined && (
          <OldPasskeys keep={recovered} onDone={() => setRecovered('')} onSessionChanged={load} />
        )}
        {path === '/diary' && <Diary onSessionChanged={load} />}
      </>
    );
  }

  if (failed || !member || registering) return <main tabIndex={-1}>{screen()}</main>;
  const accountButton = path === '/diary' || path === '/members';
  const text = [
    '/account',
    '/about',
    '/categories',
    sharedPath,
    '/devices',
    '/import',
    '/data',
    '/privacy',
    '/members',
  ].includes(path);
  const classes = ['shell', accountButton && 'has-account-button', text && 'on-text'];
  return (
    // Another member starts with their own screens: nothing of the previous one stays.
    <div key={member.id} className={classes.filter(Boolean).join(' ')}>
      <Navigation path={path} />
      <main tabIndex={-1}>
        {accountButton && <AccountButton />}
        {screen()}
      </main>
    </div>
  );
}
