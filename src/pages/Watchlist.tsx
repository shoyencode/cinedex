import { useState } from 'react';
import { type Film, post, sentence, sessionIsStale } from '../api';
import { Loading } from '../Loading';
import { Poster } from '../Poster';
import { useLoad } from '../useLoad';

export function Watchlist({ onSessionChanged }: { onSessionChanged: () => void }) {
  const { data, error: failed, load } = useLoad<{ films: Film[] }>('/api/watchlist', onSessionChanged);
  const [error, setError] = useState('');
  const [removed, setRemoved] = useState('');

  async function remove(film: Film) {
    if (!confirm(`Retirer « ${film.title} » de vos films à voir ?`)) return;
    setError('');
    try {
      await post(`/api/watchlist/${film.id}/delete`);
      setRemoved(`« ${film.title} » retiré de la liste.`);
      load();
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
    }
  }

  return (
    <>
      <h1>Films à voir</h1>
      <p className="muted">Un film retiré revient si vous importez à nouveau un fichier qui le contient.</p>
      <p role="status" className="sr">
        {removed}
      </p>
      {error && <p role="alert">{error}</p>}
      {(!data || failed) && <Loading error={failed} retry={load} />}
      {!data && !failed && (
        <div className="films placeholders" aria-hidden="true">
          <div />
          <div />
          <div />
          <div />
        </div>
      )}
      {data?.films.length === 0 && (
        <div className="empty">
          <p>Aucun film à voir pour l'instant.</p>
          <a href="/import">Importer depuis Letterboxd</a>
        </div>
      )}
      {!!data?.films.length && (
        <ul className="films to-see" aria-label="Films à voir">
          {data.films.map((film) => (
            <li key={film.id}>
              <Poster address={film.poster} />
              <h2 className="film-title">{film.title}</h2>
              {film.year && <p className="muted">{film.year}</p>}
              <button
                type="button"
                className="secondary"
                aria-label={`Retirer : ${film.title}`}
                onClick={() => remove(film)}
              >
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
