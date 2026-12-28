import { useCallback, useEffect, useState } from 'react';
import { ApiError, get, type Member, post, sentence, sessionIsStale } from '../api';
import { CopyLink } from '../CopyLink';

type Props = { member: Member; onSignedOut: () => void; onSessionChanged: () => void };

export function Diary({ member, onSignedOut, onSessionChanged }: Props) {
  const [state, setState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [link, setLink] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setState('loading');
    get('/api/diary').then(
      () => setState('ready'),
      (failure) => (failure instanceof ApiError && failure.status === 401 ? onSignedOut() : setState('failed')),
    );
  }, [onSignedOut]);
  useEffect(load, [load]);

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
  const signOut = () =>
    act(async () => {
      await post('/api/auth/sign-out');
      onSignedOut();
    });

  return (
    <>
      <header>
        <p>{member.name}</p>
        <button type="button" className="secondary" onClick={signOut}>
          Se déconnecter
        </button>
      </header>
      <h1>Mon journal</h1>
      {state === 'loading' && <p role="status">Chargement de votre journal…</p>}
      {state === 'failed' && (
        <div role="alert">
          <p>Votre journal n'a pas pu être chargé. Vérifiez votre connexion et réessayez.</p>
          <button type="button" onClick={load}>
            Réessayer
          </button>
        </div>
      )}
      {state === 'ready' && <p>Aucun film pour l'instant.</p>}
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
      {error && <p role="alert">{error}</p>}
    </>
  );
}
