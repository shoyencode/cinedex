import { type FormEvent, useState } from 'react';
import { type Entry, type Film, post, type Score, sentence, sessionIsStale, type Visibility } from '../api';
import { BackLink } from '../BackLink';
import { Loading } from '../Loading';
import { cameFrom, returnTo } from '../navigate';
import { Poster } from '../Poster';
import { Average, StarRating } from '../StarRating';
import { useLoad } from '../useLoad';
import type { Saved } from './FilmPage';

type Props = { onSaved: (saved: Saved) => void; onSessionChanged: () => void };
type FormProps = Props & { film: Film; categories?: Score[]; entry?: Entry };

const readers = [
  ['members', 'Tous les membres'],
  ['friends', 'Mes amis'],
] as const;

/**
 * The choice to send. Untouched, « Tous les membres » is left out, so that a form left open cannot undo a later limit.
 * « Mes amis » is always sent when the form shows it: the other save may have removed the review that was kept.
 */
export function sentVisibility(touched?: Visibility, loaded?: Visibility) {
  return touched ?? (loaded === 'friends' ? 'friends' : undefined);
}

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Adds a viewing of a film to the diary, or changes one. */
function ViewingForm({ film, categories = [], entry, onSaved, onSessionChanged }: FormProps) {
  const [watchedOn, setWatchedOn] = useState(entry ? (entry.watchedOn ?? '') : today());
  // The note of a viewing saved with scores is their average: the one set by hand was kept aside.
  const [rating, setRating] = useState((entry?.scores?.length ? entry.handRating : entry?.rating) ?? 0);
  const [scores, setScores] = useState(() => Object.fromEntries(categories.map((c) => [c.id, c.score ?? 0])));
  const [review, setReview] = useState(entry?.review ?? '');
  // Empty until touched.
  const [visibility, setVisibility] = useState<Visibility>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const given = Object.values(scores).filter((score) => score > 0);
  // Rounded to the nearest half star, a tie upwards, as the server does.
  const average = given.length ? Math.round((given.reduce((sum, s) => sum + s, 0) * 2) / given.length) / 2 : null;

  // A new viewing comes from the page of its film; one that is changed, from there or from the diary.
  const filmPath = `/films/${film.id}`;
  const back =
    !entry || cameFrom() === filmPath
      ? { href: filmPath, label: 'Retour au film' }
      : { href: '/diary', label: 'Retour à mon journal' };

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const address = entry ? `/api/entries/${entry.id}` : '/api/entries';
      const from = location.pathname;
      const text = (value: number) => (value ? String(value) : '');
      const { newCard } = await post<{ newCard: boolean }>(address, {
        filmId: film.id,
        watchedOn,
        rating: average === null ? text(rating) : '',
        // The note set by hand, sent with scores too for the server to keep it.
        handRating: text(rating),
        scores: Object.fromEntries(Object.entries(scores).map(([id, score]) => [id, text(score)])),
        review,
        visibility: sentVisibility(visibility, entry?.visibility),
      });
      // Not if the person has gone to another screen while it saved.
      if (location.pathname !== from) return;
      onSaved({ filmId: film.id, newCard });
      returnTo(back.href);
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
          {average === null && <StarRating value={rating} onChange={setRating} />}
          {categories.length > 0 && (
            <>
              <Average value={average} />
              <h2>Mes catégories</h2>
              {categories.map((category) => (
                <StarRating
                  key={category.id}
                  category={category.name}
                  deleted={category.deleted}
                  value={scores[category.id] ?? 0}
                  onChange={(value) => setScores((all) => ({ ...all, [category.id]: value }))}
                />
              ))}
            </>
          )}
          <label>
            Date de visionnage
            <input
              type="date"
              // A viewing without a date may stay so.
              required={entry?.watchedOn !== null}
              max={today()}
              value={watchedOn}
              onChange={(e) => setWatchedOn(e.target.value)}
            />
          </label>
          <label>
            Critique
            <textarea rows={4} maxLength={5000} value={review} onChange={(e) => setReview(e.target.value)} />
          </label>
          <fieldset>
            <legend>Qui peut lire cette critique ?</legend>
            {readers.map(([value, label]) => (
              <label key={value} className="choice">
                <input
                  type="radio"
                  name="visibility"
                  checked={(visibility ?? entry?.visibility ?? 'members') === value}
                  onChange={() => setVisibility(value)}
                />
                {label}
              </label>
            ))}
          </fieldset>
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

export function AddViewing({ filmId, ...props }: Props & { filmId: string }) {
  const { data, error, load } = useLoad<{ film: Film; categories: Score[] }>(
    `/api/films/${filmId}`,
    props.onSessionChanged,
  );
  if (!data) return <Loading error={error} retry={load} />;
  return <ViewingForm film={data.film} categories={data.categories} {...props} />;
}

export function ChangeViewing({ entryId, ...props }: Props & { entryId: string }) {
  const address = `/api/entries/${entryId}`;
  const { data, error, load } = useLoad<{ entry: Entry; categories: Score[] }>(address, props.onSessionChanged);
  if (!data) return <Loading error={error} retry={load} />;
  const { entry, categories } = data;
  return <ViewingForm film={entry.film} entry={entry} categories={categories} {...props} />;
}
