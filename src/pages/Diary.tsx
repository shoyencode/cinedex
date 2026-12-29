import { useState } from 'react';
import { type Entry, type Member, post, sentence, sessionIsStale } from '../api';
import { CopyLink } from '../CopyLink';
import { Entries } from '../Entries';
import { Loading } from '../Loading';
import { useLoad } from '../useLoad';

type Props = { member: Member; onSessionChanged: () => void };

export function Diary({ member, onSessionChanged }: Props) {
  const { data, error: failed, load } = useLoad<{ entries: Entry[] }>('/api/diary', onSessionChanged);
  const [link, setLink] = useState('');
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

  const invite = () =>
    act(async () => {
      const { token } = await post<{ token: string }>('/api/auth/invitations');
      setLink(`${location.origin}/join#${token}`);
    });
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
      {!data && <Loading error={failed} retry={load} />}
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
              <a className="action" href={`/entries/${entry.id}`} aria-label={`Modifier : ${entry.film.title}`}>
                Modifier
              </a>
              <button
                type="button"
                className="secondary"
                aria-label={`Supprimer : ${entry.film.title}`}
                onClick={() => remove(entry)}
              >
                Supprimer
              </button>
            </>
          )}
        />
      )}
      {member.role === 'owner' && (
        <section>
          <h2>Inviter un ami</h2>
          <p>Chaque lien sert à une seule personne, pendant 7 jours. Envoyez-le par la messagerie de votre choix.</p>
          <button type="button" onClick={invite}>
            Créer un lien d'invitation
          </button>
          {link && <CopyLink key={link} link={link} label="Lien d'invitation" />}
        </section>
      )}
    </>
  );
}
