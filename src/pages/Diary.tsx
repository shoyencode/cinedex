import { useState } from 'react';
import { type Entry, post, sentence, sessionIsStale } from '../api';
import { Entries, namesOf } from '../Entries';
import { Loading } from '../Loading';
import { useLoad } from '../useLoad';

type Props = { onSessionChanged: () => void };

export function Diary({ onSessionChanged }: Props) {
  const { data, error: failed, load } = useLoad<{ entries: Entry[] }>('/api/diary', onSessionChanged);
  const [error, setError] = useState('');

  async function act(action: () => Promise<void>) {
    setError('');
    try {
      await action();
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
    }
  }

  const names = namesOf(data?.entries ?? []);

  const remove = (entry: Entry) => {
    if (!confirm(`Supprimer ce visionnage de « ${entry.film.title} », avec sa note et sa critique ?`)) return;
    act(async () => {
      await post(`/api/entries/${entry.id}/delete`);
      load();
    });
  };

  return (
    <>
      <h1>Mon journal</h1>
      {error && <p role="alert">{error}</p>}
      {(!data || failed) && <Loading error={failed} retry={load} />}
      {data?.entries.length === 0 && (
        <p>
          Aucun film pour l'instant. <a href="/search">Chercher un film à ajouter</a>
        </p>
      )}
      {!!data?.entries.length && (
        <Entries
          entries={data.entries}
          actions={(entry) => (
            <>
              <a className="action" href={`/entries/${entry.id}`} aria-label={`Modifier : ${names.get(entry.id)}`}>
                Modifier
              </a>
              <button
                type="button"
                className="secondary"
                aria-label={`Supprimer : ${names.get(entry.id)}`}
                onClick={() => remove(entry)}
              >
                Supprimer
              </button>
            </>
          )}
        />
      )}
    </>
  );
}
