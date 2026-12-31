import { useState } from 'react';
import { type Member, post, sentence, sessionIsStale } from './api';
import { CopyLink } from './CopyLink';

type Props = { member: Member; onSignedOut: () => void; onSessionChanged: () => void };

/** The screen of one's account: who is signed in, what only concerns them, and the way out. */
export function Account({ member, onSignedOut, onSessionChanged }: Props) {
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
  const signOut = () =>
    act(async () => {
      await post('/api/auth/sign-out');
      onSignedOut();
    });

  return (
    <div className="account">
      <h1>Mon compte</h1>
      <p>{member.name}</p>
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
      <a href="/watchlist">Films à voir</a>
      <a href="/categories">Mes catégories</a>
      <a href="/devices">Mes appareils</a>
      <a href="/import">Importer depuis Letterboxd</a>
      <a href="/data">Mes données</a>
      <a href="/privacy">Confidentialité</a>
      <a href="/about">À propos</a>
      <button type="button" className="secondary" onClick={signOut}>
        Se déconnecter
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
