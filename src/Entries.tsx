import type { ReactNode } from 'react';
import { type Entry, readBy } from './api';
import { Poster } from './Poster';
import { Stars } from './StarRating';

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' });

/** When a film was seen, as the diary says it. */
export const seen = ({ watchedOn }: Entry) =>
  watchedOn ? `Vu le ${day.format(new Date(watchedOn))}` : 'Date inconnue';

/** The viewings of a diary. `actions` gives what its author can do with each one. */
export function Entries({ entries, actions }: { entries: Entry[]; actions?: (entry: Entry) => ReactNode }) {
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
            {actions && <div className="actions">{actions(entry)}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}
