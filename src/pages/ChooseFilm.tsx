import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type Film, post, sentence, sessionIsStale } from '../api';
import type { Row } from '../letterboxd';
import { Poster } from '../Poster';

type Answer = { refused: number[]; reasons: string[]; retryAfter?: number };

const named = (film: Film) => (film.year ? `${film.title} (${film.year})` : film.title);

/**
 * Under a row that the import left out: the films that the search finds, and one tap adds the one chosen, through the
 * import itself, so with the date, note and review of the row and nothing twice.
 */
export function ChooseFilm({
  row,
  toSee,
  onSessionChanged,
}: {
  row: Pick<Row, 'name' | 'year'> & Partial<Row>;
  toSee: boolean;
  onSessionChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(row.name.slice(0, 100));
  const [films, setFilms] = useState<Film[]>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [added, setAdded] = useState<Film>();
  const result = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const closed = useRef(false);
  // The button that was pressed is gone: the focus goes to what it did.
  useEffect(() => {
    if (added) result.current?.focus();
  }, [added]);
  useEffect(() => {
    if (!open && closed.current) opener.current?.focus();
    closed.current = false;
  }, [open]);

  async function ask(status: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(status);
    setError('');
    try {
      await work();
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
    }
    setBusy('');
  }

  function search(title: string) {
    if (!title) return;
    return ask('Recherche…', async () => {
      setFilms(undefined);
      // The films of the year of the row come first.
      const year = /^\d{4}$/.test(row.year) ? row.year : undefined;
      setFilms((await post<{ films: Film[] }>('/api/search', { query: title, year })).films);
    });
  }

  function choose(film: Film) {
    return ask('Ajout…', async () => {
      const rows = [{ ...row, filmId: film.id }];
      const answer = await post<Answer>(toSee ? '/api/watchlist' : '/api/import', { rows });
      if (answer.retryAfter !== undefined) setError('TMDB est très sollicité. Réessayez dans un instant.');
      else if (!answer.refused.length) setAdded(film);
      else if (answer.reasons[0] === 'review') setError("Ce film est déjà noté : sa critique n'a pas pu être gardée.");
      else if (answer.reasons[0] === 'none') setError("TMDB n'a plus ce film. Choisissez-en un autre.");
      else setError("La date, la note ou la critique de cette ligne n'est pas acceptée par le journal.");
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    search(query.trim());
  }

  // Tells the buttons of one row from those of another.
  const which = [row.name, toSee && 'liste à voir', row.watchedOn && `vu le ${row.watchedOn}`]
    .filter(Boolean)
    .join(', ');

  if (added) {
    return (
      <p ref={result} tabIndex={-1} role="status">
        {toSee ? 'Ajouté à «\u00a0Films à voir\u00a0»' : 'Ajouté à votre journal'} : {named(added)}
      </p>
    );
  }
  if (!open) {
    return (
      <button
        ref={opener}
        type="button"
        className="secondary"
        aria-label={`Choisir le film pour ${which}`}
        onClick={() => {
          setOpen(true);
          search(query.trim());
        }}
      >
        Choisir le film
      </button>
    );
  }
  let status = busy;
  if (!busy && films?.length === 0) status = 'Aucun film trouvé. Essayez un autre titre.';
  return (
    <div className="film-choice">
      <form onSubmit={submit}>
        <label>
          Titre à chercher
          {/* biome-ignore lint/a11y/noAutofocus: the person just asked for this search */}
          <input type="search" autoFocus maxLength={100} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="submit" aria-label={`Chercher pour ${which}`}>
          Chercher
        </button>
      </form>
      <p role="status">{status}</p>
      {error && <p role="alert">{error}</p>}
      {!!films?.length && (
        <ul className="chosen" aria-label={`Films trouvés pour ${row.name}`}>
          {films.map((film, at) => {
            // Two films of the same title and year: the poster tells them apart, and a number their buttons.
            const before = films.slice(0, at).filter((one) => named(one) === named(film)).length;
            return (
              <li key={film.id}>
                <Poster address={film.poster} />
                <button type="button" className="secondary" onClick={() => choose(film)}>
                  {before ? `${named(film)}, n° ${before + 1}` : named(film)}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        className="secondary"
        aria-label={`Aucun de ceux-là pour ${which}`}
        onClick={() => {
          closed.current = true;
          setOpen(false);
        }}
      >
        Aucun de ceux-là
      </button>
    </div>
  );
}
