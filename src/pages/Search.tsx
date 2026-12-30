import { type FormEvent, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type Film, get, post, sentence, sessionIsStale } from '../api';
import { BackLink } from '../BackLink';
import { Poster } from '../Poster';

/** How long after the last key a title is searched: TMDB and the free tier have limits. */
const pause = 400;

// Refusals that the same request would get again.
const final = ['query', 'tmdb-not-configured', 'tmdb-key'];

/** The answer to a search, with the title it answers, or the list of popular films (no title). */
type Answer = { query?: string; films?: Film[]; error?: string; retry?: boolean };

/** What the screen showed, held by the application while the person looks at one of its films. */
export type LastSearch = { query: string; answer?: Answer; popular?: Film[] };

function refusal(failure: unknown) {
  return { error: sentence(failure), retry: !(failure instanceof ApiError && final.includes(failure.code)) };
}

export function Search({
  last,
  onSessionChanged,
}: {
  last: RefObject<LastSearch | null>;
  onSessionChanged: () => void;
}) {
  const [query, setQuery] = useState(last.current?.query ?? '');
  const [answer, setAnswer] = useState(last.current?.answer);
  const [popular, setPopular] = useState<Answer>({ films: last.current?.popular });
  // The next search while the person still types, the request on its way, and the title they ask for.
  const timer = useRef<number>(undefined);
  const request = useRef<AbortController>(null);
  const sent = useRef('');
  const wanted = useRef(query.trim());

  const keep = useCallback(
    (kept: Partial<LastSearch>) => {
      // Not if the person has gone to another screen meanwhile.
      if (location.pathname === '/search') last.current = { query: '', ...last.current, ...kept };
    },
    [last],
  );

  /** Gives up on the search that waits or is on its way: its answer must never show. */
  const stop = useCallback(() => {
    clearTimeout(timer.current);
    request.current?.abort();
    sent.current = '';
  }, []);

  const search = useCallback(
    async (title: string) => {
      stop();
      const abort = new AbortController();
      request.current = abort;
      sent.current = title;
      // A failure that is tried again no longer shows.
      setAnswer((before) => (before?.error ? undefined : before));
      let next: Answer;
      try {
        // By POST: the text is never part of an address.
        const { films } = await post<{ films: Film[] }>('/api/search', { query: title }, abort.signal);
        next = { query: title, films };
      } catch (failure) {
        if (!abort.signal.aborted && sessionIsStale(failure)) return onSessionChanged();
        next = { query: title, ...refusal(failure) };
      }
      if (abort.signal.aborted) return;
      sent.current = '';
      setAnswer(next);
      if (next.films) keep({ answer: next });
    },
    [stop, keep, onSessionChanged],
  );

  const loadPopular = useCallback(async () => {
    setPopular({});
    try {
      const { films } = await get<{ films: Film[] }>('/api/popular');
      setPopular({ films });
      keep({ popular: films });
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setPopular(refusal(failure));
    }
  }, [keep, onSessionChanged]);

  // Once, for what the way back from a film did not bring with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the screen opens
  useEffect(() => {
    if (!popular.films) loadPopular();
    if (wanted.current && answer?.query !== wanted.current) search(wanted.current);
    return stop;
  }, []);

  function change(value: string) {
    setQuery(value);
    keep({ query: value });
    const title = value.trim();
    if (title === wanted.current) return;
    wanted.current = title;
    stop();
    if (!title) {
      setAnswer(undefined);
      keep({ answer: undefined });
    } else if (!(answer?.query === title && answer.films)) {
      timer.current = window.setTimeout(search, pause, title);
    }
  }

  /** Enter: no need to wait for the pause. */
  function submit(event: FormEvent) {
    event.preventDefault();
    const title = wanted.current;
    if (title && sent.current !== title && !(answer?.query === title && answer.films)) search(title);
  }

  const title = query.trim();
  const settled = title && answer?.query === title ? answer : undefined;
  const busy = !!title && !settled;
  // While a new title is searched, the films found before stay.
  const films = title ? answer?.films : undefined;
  const none = settled?.films?.length === 0;
  const found = settled?.films?.length;
  const popularBusy = !title && !popular.films && !popular.error;
  let status = '';
  if (busy) status = 'Chargement des résultats…';
  else if (none) status = 'Aucun film trouvé. Essayez un autre titre.';
  else if (found) status = found === 1 ? '1 film trouvé' : `${found} films trouvés`;
  else if (popularBusy) status = 'Chargement des films populaires…';

  return (
    <>
      <div className="search-top">
        <div className="search-head">
          <BackLink href="/diary" label="Retour à mon journal" />
          <h1>Rechercher un film</h1>
        </div>
        <search>
          <form className="search-form" onSubmit={submit}>
            <label>
              <span className="sr">Titre du film</span>
              <input
                type="search"
                placeholder="Titre du film"
                maxLength={100}
                value={query}
                onChange={(e) => change(e.target.value)}
              />
            </label>
          </form>
        </search>
      </div>
      {/* Always in the page: a region that appears with its text is often not read out. */}
      <p role="status" className={`search-status ${none ? 'empty' : 'muted'}`}>
        {status}
      </p>
      {(busy || popularBusy) && !films?.length && (
        <div className="films placeholders" aria-hidden="true">
          <div />
          <div />
          <div />
          <div />
        </div>
      )}
      {settled?.error && (
        <div role="alert">
          <p>{settled.error}</p>
          {settled.retry && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                document.querySelector<HTMLElement>('input[type="search"]')?.focus();
                search(title);
              }}
            >
              Réessayer
            </button>
          )}
        </div>
      )}
      {!!films?.length && <Films label="Résultats" films={films} heading="h2" />}
      {!title && popular.error && (
        <div role="alert">
          <p>Les films populaires ne se chargent pas. {popular.error}</p>
          {popular.retry && (
            <button type="button" className="secondary" onClick={loadPopular}>
              Réessayer
            </button>
          )}
        </div>
      )}
      {!title && !!popular.films?.length && (
        <>
          <h2>Films populaires du moment</h2>
          <Films label="Films populaires du moment" films={popular.films} heading="h3" />
        </>
      )}
    </>
  );
}

/** Posters that each lead to the form that adds the film to the diary. */
function Films({ label, films, heading: Heading }: { label: string; films: Film[]; heading: 'h2' | 'h3' }) {
  return (
    <ul className="films" aria-label={label}>
      {films.map((film) => (
        <li key={film.id}>
          <a href={`/films/${film.id}`}>
            <Poster address={film.poster} />
            <Heading className="film-title">{film.title}</Heading>{' '}
            <span className="muted">{film.year ?? 'Année inconnue'}</span>{' '}
            <span className="sr">Ajouter au journal</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
