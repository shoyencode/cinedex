import type { ReactNode } from 'react';
import { type Entry, readBy } from './api';
import { Heart, heartCount } from './Heart';
import { Poster } from './Poster';
import { Stars } from './StarRating';

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' });

/** When a film was seen, as the diary says it. */
export const seen = ({ watchedOn }: Entry) =>
  watchedOn ? `Vu le ${day.format(new Date(watchedOn))}` : 'Date inconnue';

/**
 * What tells each viewing from the others for a screen reader: its film and date, numbered when several share both.
 * By viewing id.
 */
export function namesOf(entries: Entry[]) {
  const names = entries.map((entry) => `${entry.film.title}, ${seen(entry).toLowerCase()}`);
  const totals = new Map<string, number>();
  for (const name of names) totals.set(name, (totals.get(name) ?? 0) + 1);
  const passed = new Map<string, number>();
  return new Map(
    entries.map((entry, index) => {
      const name = names[index] as string;
      const total = totals.get(name) as number;
      const rank = (passed.get(name) ?? 0) + 1;
      passed.set(name, rank);
      return [entry.id, total > 1 ? `${name} (${rank} sur ${total})` : name];
    }),
  );
}

type Props = {
  entries: Entry[];
  actions?: (entry: Entry) => ReactNode;
  /** Said by the screens that show the diary of another member, where hearts can be given. */
  onSessionChanged?: () => void;
};

/** The viewings of a diary. `actions` gives what its author can do with each one. */
export function Entries({ entries, actions, onSessionChanged }: Props) {
  const names = namesOf(entries);
  return (
    <ul className="entries" aria-label="Films vus">
      {entries.map((entry) => (
        <li key={entry.id}>
          <Poster address={entry.film.poster} />
          <div>
            <h2>{entry.film.title}</h2>
            <p>{seen(entry)}</p>
            <p>
              {entry.rating !== null && <Stars value={entry.rating} />}{' '}
              {entry.rating === null ? 'Sans note' : `${entry.rating.toLocaleString('fr-FR')} / 5`}
            </p>
            {entry.scores?.map((score) => (
              <p key={score.id} className="muted">
                {score.name}
                {score.deleted && ' (catégorie supprimée)'} : {score.score?.toLocaleString('fr-FR')} / 5
              </p>
            ))}
            {entry.review && <p className="review">{entry.review}</p>}
            {entry.visibility && <p className="muted">{readBy(entry.visibility)}</p>}
            {entry.hearts !== undefined && entry.hearted === undefined && (
              <p className="muted">{heartCount(entry.hearts)}</p>
            )}
            {entry.hearts !== undefined && entry.hearted !== undefined && onSessionChanged && (
              <Heart
                entryId={entry.id}
                about={names.get(entry.id) as string}
                hearts={entry.hearts}
                hearted={entry.hearted}
                onSessionChanged={onSessionChanged}
              />
            )}
            {actions && <div className="actions">{actions(entry)}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}
