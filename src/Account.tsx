import { useState } from 'react';
import { type Member, post, sentence, sessionIsStale } from './api';
import { CopyLink } from './CopyLink';

type Props = { member: Member; path: string; onSignedOut: () => void; onSessionChanged: () => void };

/** Who is signed in, what only concerns their account, and the way out. */
export function Account({ member, path, onSignedOut, onSessionChanged }: Props) {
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
    <section className="account" id="account" aria-label="Mon compte" tabIndex={-1}>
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
      <a href="/categories" aria-current={path === '/categories' ? 'page' : undefined}>
        Mes catégories
      </a>
      <a href="/devices" aria-current={path === '/devices' ? 'page' : undefined}>
        Mes appareils
      </a>
      <a href="/import" aria-current={path === '/import' ? 'page' : undefined}>
        Importer depuis Letterboxd
      </a>
      <a href="/data" aria-current={path === '/data' ? 'page' : undefined}>
        Mes données
      </a>
      <a href="/privacy" aria-current={path === '/privacy' ? 'page' : undefined}>
        Confidentialité
      </a>
      <a href="/about" aria-current={path === '/about' ? 'page' : undefined}>
        À propos
      </a>
      <p>{member.name}</p>
      <button type="button" className="secondary" onClick={signOut}>
        Se déconnecter
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
