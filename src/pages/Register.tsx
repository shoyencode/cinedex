import {
  browserSupportsWebAuthn,
  type PublicKeyCredentialCreationOptionsJSON,
  startRegistration,
} from '@simplewebauthn/browser';
import { type FormEvent, useEffect, useState } from 'react';
import { ApiError, post, sentence } from '../api';
import { CopyLink } from '../CopyLink';
import { KeyIcon } from '../KeyIcon';

/** Creates an account: /join with an invitation link, /setup for the owner with their code. */
export function Register({ setup, onSignedIn }: { setup: boolean; onSignedIn: () => Promise<void> }) {
  // The token sits after "#", which the browser never sends to a server.
  const [invitation] = useState(() => location.hash.slice(1));
  const [deadLink, setDeadLink] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [passkeyFailed, setPasskeyFailed] = useState(!browserSupportsWebAuthn());

  // Says at once that a link is used or expired, before anyone types a name.
  useEffect(() => {
    if (setup) return;
    post('/api/auth/invitation', { invitation }).catch((failure) => {
      if (failure instanceof ApiError && failure.status === 410) setDeadLink(sentence(failure));
    });
  }, [setup, invitation]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    // Or the notice of an earlier attempt would stay beside the answer to this one.
    setPasskeyFailed(false);
    try {
      const account = setup ? { code, name } : { invitation, name };
      const optionsJSON = await post<PublicKeyCredentialCreationOptionsJSON>('/api/auth/register/options', account);
      const response = await startRegistration({ optionsJSON }).catch(() => null);
      setPasskeyFailed(!response);
      if (response) {
        await post('/api/auth/register', { ...account, response });
        await onSignedIn();
        return;
      }
    } catch (failure) {
      setError(sentence(failure));
    }
    setBusy(false);
  }

  const title = (
    <h1>
      {setup ? 'Installer ' : 'Rejoindre '}
      <em>cinedex</em>
    </h1>
  );
  if (deadLink) {
    return (
      <div className="welcome centred">
        {title}
        <p role="alert">{deadLink}</p>
        <a className="action" href="/">
          Se connecter
        </a>
      </div>
    );
  }
  return (
    <div className="welcome">
      {!passkeyFailed && <img className="posters short" src="/welcome-posters.svg" alt="" />}
      {!setup && <p className="eyebrow">Vous êtes invité</p>}
      {title}
      {passkeyFailed && (
        <div role="alert">
          <p>
            La clé d'accès n'a pas pu être créée. Si vous avez ouvert ce lien depuis une messagerie, ouvrez-le dans
            Safari ou Chrome.
          </p>
          <CopyLink link={location.href} label="Lien à ouvrir" />
        </div>
      )}
      <p className="muted">
        Les autres membres verront votre nom, les films de votre journal, vos notes et vos critiques, sauf celles que
        vous réservez à vos amis. Les personnes qui ne sont pas membres ne voient rien.
      </p>
      <p className="muted">
        Pas de mot de passe : votre téléphone ou votre ordinateur crée une clé d'accès, protégée par son verrouillage.
      </p>
      {setup && (
        <p className="muted">
          Si le compte propriétaire existe déjà, un nouveau code lui ajoute une clé. Son nom ne change pas.
        </p>
      )}
      <form className="stack" onSubmit={submit}>
        {setup && (
          <label>
            Code propriétaire
            <input type="password" autoComplete="off" required value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
        )}
        <label>
          Nom affiché
          <input
            autoComplete="nickname"
            required
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button type="submit" disabled={busy || !browserSupportsWebAuthn()}>
          <KeyIcon />
          {busy ? 'Création…' : 'Créer mon compte'}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {/* In the installed application there is no address bar to leave by. */}
      <a className="switch" href="/">
        Se connecter
      </a>
    </div>
  );
}
