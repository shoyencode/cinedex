import {
  browserSupportsWebAuthn,
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
} from '@simplewebauthn/browser';
import { useState } from 'react';
import { post, sentence } from '../api';
import { KeyIcon } from '../KeyIcon';

export function SignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function signIn() {
    setBusy(true);
    setError('');
    try {
      const optionsJSON = await post<PublicKeyCredentialRequestOptionsJSON>('/api/auth/sign-in/options');
      const response = await startAuthentication({ optionsJSON }).catch(() => null);
      if (!response) setError('Connexion interrompue. Réessayez, ou ouvrez cette page dans Safari ou Chrome.');
      else {
        await post('/api/auth/sign-in', { response });
        await onSignedIn();
      }
    } catch (failure) {
      setError(sentence(failure));
    }
    setBusy(false);
  }

  return (
    <div className="welcome tall">
      <img className="posters" src="/welcome-posters.svg" alt="" />
      <h1 className="brand">cinedex</h1>
      <p>Le journal de films entre amis.</p>
      <h2>Se connecter</h2>
      {browserSupportsWebAuthn() ? (
        <button type="button" onClick={signIn} disabled={busy}>
          <KeyIcon />
          {busy ? 'Connexion…' : "Me connecter avec ma clé d'accès"}
        </button>
      ) : (
        <p>Ce navigateur ne gère pas les clés d'accès. Ouvrez cette page dans Safari ou Chrome.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <p className="muted">
        Pas encore de compte ? L'inscription se fait sur invitation : demandez une invitation à un membre.
      </p>
    </div>
  );
}
