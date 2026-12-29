import { type FormEvent, useState } from 'react';
import { type Entry, type Film, post, sentence, sessionIsStale } from '../api';
import { Loading } from '../Loading';
import { navigate } from '../navigate';
import { Poster } from '../Poster';
import { useLoad } from '../useLoad';

type FormProps = { film: Film; entry?: Entry; onSessionChanged: () => void };

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Adds a viewing of a film to the diary, or changes one. */
function ViewingForm({ film, entry, onSessionChanged }: FormProps) {
  const [watchedOn, setWatchedOn] = useState(entry ? (entry.watchedOn ?? '') : today());
  const [rating, setRating] = useState(entry?.rating?.toLocaleString('fr-FR') ?? '');
  const [review, setReview] = useState(entry?.review ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const address = entry ? `/api/entries/${entry.id}` : '/api/entries';
      const from = location.pathname;
      await post(address, { filmId: film.id, watchedOn, rating, review });
      // Not if the person has gone to another screen while it saved.
      if (location.pathname === from) navigate('/diary');
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
      setBusy(false);
    }
  }

  return (
    <>
      <h1>{film.title}</h1>
      <div className="film">
        <Poster address={film.poster} />
        <p>{film.year ? `Sorti en ${film.year}` : 'Année inconnue'}</p>
      </div>
      <form className="stack" onSubmit={save}>
        <label>
          Date de visionnage
          <input type="date" required max={today()} value={watchedOn} onChange={(e) => setWatchedOn(e.target.value)} />
        </label>
        <label>
          Note de 0,5 à 5, par demi-étoile (facultative)
          <input inputMode="decimal" value={rating} onChange={(e) => setRating(e.target.value)} />
        </label>
        <label>
          Critique
          <textarea rows={6} maxLength={5000} value={review} onChange={(e) => setReview(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>
          Enregistrer
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      <p>
        <a href="/diary">Retour à mon journal</a>
      </p>
    </>
  );
}

export function AddViewing({ filmId, onSessionChanged }: { filmId: string; onSessionChanged: () => void }) {
  const { data, error, load } = useLoad<{ film: Film }>(`/api/films/${filmId}`, onSessionChanged);
  if (!data) return <Loading error={error} retry={load} />;
  return <ViewingForm film={data.film} onSessionChanged={onSessionChanged} />;
}

export function ChangeViewing({ entryId, onSessionChanged }: { entryId: string; onSessionChanged: () => void }) {
  const { data, error, load } = useLoad<{ entry: Entry }>(`/api/entries/${entryId}`, onSessionChanged);
  if (!data) return <Loading error={error} retry={load} />;
  return <ViewingForm film={data.entry.film} entry={data.entry} onSessionChanged={onSessionChanged} />;
}
