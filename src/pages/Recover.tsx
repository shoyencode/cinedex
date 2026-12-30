import {
  browserSupportsWebAuthn,
  type PublicKeyCredentialCreationOptionsJSON,
  startRegistration,
} from '@simplewebauthn/browser';
import { useEffect, useState } from 'react';
import { ApiError, post, sentence, sessionIsStale } from '../api';
import { KeyIcon } from '../KeyIcon';

/** /recover#token: the link the owner gives to a member who lost their device. */
export function Recover({ onRecovered }: { onRecovered: (passkey: string) => Promise<void> }) {
  const [token] = useState(() => location.hash.slice(1));
  const [deadLink, setDeadLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    post('/api/auth/recovery', { token }).catch((failure) => {
      if (failure instanceof ApiError && failure.status === 410) setDeadLink(sentence(failure));
    });
  }, [token]);

  async function create() {
    setBusy(true);
    setError('');
    try {
      const optionsJSON = await post<PublicKeyCredentialCreationOptionsJSON>('/api/auth/recover/options', { token });
      const response = await startRegistration({ optionsJSON }).catch(() => null);
      if (response) {
        await post('/api/auth/recover', { token, response });
        await onRecovered(response.id);
        return;
      }
      setError("La clé d'accès n'a pas pu être créée. Réessayez, ou ouvrez ce lien dans Safari ou Chrome.");
    } catch (failure) {
      // Used or expired since the page was opened: there is nothing left to try.
      if (failure instanceof ApiError && failure.status === 410) setDeadLink(sentence(failure));
      else setError(sentence(failure));
    }
    setBusy(false);
  }

  return (
    <div className="welcome">
      <h1>Récupérer mon compte</h1>
      {deadLink ? (
        <>
          <p role="alert">{deadLink}</p>
          <a className="action" href="/">
            Se connecter
          </a>
        </>
      ) : (
        <>
          <p className="muted">
            Créez une clé d'accès sur cet appareil. Vous serez déconnecté partout ailleurs, et vous pourrez ensuite
            retirer vos anciennes clés.
          </p>
          <button type="button" onClick={create} disabled={busy || !browserSupportsWebAuthn()}>
            <KeyIcon />
            {busy ? 'Création…' : "Créer une nouvelle clé d'accès"}
          </button>
          {!browserSupportsWebAuthn() && (
            <p>Ce navigateur ne gère pas les clés d'accès. Ouvrez ce lien dans Safari ou Chrome.</p>
          )}
          {error && <p role="alert">{error}</p>}
          <a className="switch" href="/">
            Se connecter
          </a>
        </>
      )}
    </div>
  );
}

type OfferProps = { keep: string; onDone: () => void; onSessionChanged: () => void };

/** Offered right after a recovery: the lost or stolen device still holds a passkey. */
export function OldPasskeys({ keep, onDone, onSessionChanged }: OfferProps) {
  const [error, setError] = useState('');

  // Said where the offer was, so that its going is not silent.
  if (!keep) return <p role="status">Vos anciennes clés d'accès sont retirées.</p>;

  async function remove() {
    if (!confirm("Retirer toutes vos autres clés d'accès ? Vos autres appareils seront déconnectés.")) {
      return;
    }
    setError('');
    try {
      await post('/api/auth/passkeys/remove-others', { id: keep });
      onDone();
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
    }
  }

  return (
    <div className="stack">
      <p>Votre nouvelle clé d'accès est prête. Si votre ancien appareil est perdu ou volé, retirez ses clés.</p>
      <button type="button" className="secondary" onClick={remove}>
        Retirer les anciennes clés d'accès
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
