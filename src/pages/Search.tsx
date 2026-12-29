import { type FormEvent, useState } from 'react';
import { ApiError, type Film, post, sentence, sessionIsStale } from '../api';
import { BackLink } from '../BackLink';
import { Poster } from '../Poster';

type State = { films?: Film[]; busy?: boolean; error?: string; retry?: boolean };

// Refusals that the same search would get again.
const final = ['query', 'tmdb-not-configured', 'tmdb-key'];

/** What was last searched, held by the application while the person looks at a film of the results. */
export type LastSearch = { current: { query: string; films: Film[] } | null };

export function Search({ last, onSessionChanged }: { last: LastSearch; onSessionChanged: () => void }) {
  const [query, setQuery] = useState(last.current?.query ?? '');
  const [{ films, busy, error, retry }, setState] = useState<State>({ films: last.current?.films });

  async function search(event: FormEvent) {
    event.preventDefault();
    setState({ busy: true });
    try {
      // By POST: the text is never part of an address.
      const { films } = await post<{ films: Film[] }>('/api/search', { query });
      // Not if the person has gone to another screen while it searched.
      if (location.pathname === '/search') last.current = { query, films };
      setState({ films });
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else
        setState({ error: sentence(failure), retry: !(failure instanceof ApiError && final.includes(failure.code)) });
    }
  }

  return (
    <>
      <div className="search-top">
        <div className="search-head">
          <BackLink href="/diary" label="Retour à mon journal" />
          <h1>Rechercher un film</h1>
        </div>
        <search>
          <form id="search-form" className="search-form" onSubmit={search}>
            <label>
              <span className="sr">Titre du film</span>
              <input
                type="search"
                placeholder="Titre du film"
                required
                maxLength={100}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <button type="submit" disabled={busy}>
              Rechercher
            </button>
          </form>
        </search>
      </div>
      {busy && (
        <>
          <p role="status" className="muted">
            Chargement des résultats…
          </p>
          <div className="films placeholders" aria-hidden="true">
            <div />
            <div />
            <div />
            <div />
          </div>
        </>
      )}
      {error && (
        <div role="alert">
          <p>{error}</p>
          {retry && (
            <button type="submit" form="search-form" className="secondary">
              Réessayer
            </button>
          )}
        </div>
      )}
      {!films && !busy && !error && (
        <p className="muted">Tapez le titre d'un film, en français ou dans sa langue d'origine.</p>
      )}
      {films?.length === 0 && (
        <p className="empty" role="status">
          Aucun film trouvé. Essayez un autre titre.
        </p>
      )}
      {!!films?.length && (
        <ul className="films" aria-label="Résultats">
          {films.map((film) => (
            <li key={film.id}>
              <a href={`/films/${film.id}`}>
                <Poster address={film.poster} />
                <h2 className="film-title">{film.title}</h2>{' '}
                <span className="muted">{film.year ?? 'Année inconnue'}</span>{' '}
                <span className="sr">Ajouter au journal</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
