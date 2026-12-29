import { type FormEvent, useState } from 'react';
import { type Entry, type Film, post, sentence, sessionIsStale } from '../api';
import { BackLink } from '../BackLink';
import { Loading } from '../Loading';
import { navigate } from '../navigate';
import { Poster } from '../Poster';
import { StarRating } from '../StarRating';
import { useLoad } from '../useLoad';

type FormProps = { film: Film; entry?: Entry; onSessionChanged: () => void };

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Adds a viewing of a film to the diary, or changes one. */
function ViewingForm({ film, entry, onSessionChanged }: FormProps) {
  const [watchedOn, setWatchedOn] = useState(entry ? (entry.watchedOn ?? '') : today());
  const [rating, setRating] = useState(entry?.rating ?? 0);
  const [review, setReview] = useState(entry?.review ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const back = entry
    ? { href: '/diary', label: 'Retour à mon journal' }
    : { href: '/search', label: 'Retour à la recherche' };

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const address = entry ? `/api/entries/${entry.id}` : '/api/entries';
      const from = location.pathname;
      await post(address, { filmId: film.id, watchedOn, rating: rating ? String(rating) : '', review });
      // Not if the person has gone to another screen while it saved.
      if (location.pathname === from) navigate('/diary');
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
      setBusy(false);
    }
  }

  return (
    <div className="viewing">
      <div className="cover">
        {film.poster && <img className="backdrop" src={film.poster} alt="" />}
        <Poster address={film.poster} />
        <BackLink href={back.href} label={back.label} />
      </div>
      <div>
        <div className="title">
          <h1>{film.title}</h1>
          <p className="muted">{film.year ? `Sorti en ${film.year}` : 'Année inconnue'}</p>
        </div>
        <form className="stack" onSubmit={save}>
          <StarRating value={rating} onChange={setRating} />
          <label>
            Date de visionnage
            <input
              type="date"
              required
              max={today()}
              value={watchedOn}
              onChange={(e) => setWatchedOn(e.target.value)}
            />
          </label>
          <label>
            Critique
            <textarea rows={4} maxLength={5000} value={review} onChange={(e) => setReview(e.target.value)} />
          </label>
          {error && <p role="alert">{error}</p>}
          <button type="submit" disabled={busy}>
            Enregistrer
          </button>
          <a className="back-text" href={back.href}>
            {back.label}
          </a>
        </form>
      </div>
    </div>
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
