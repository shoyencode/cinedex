import { type PublicKeyCredentialCreationOptionsJSON, startRegistration } from '@simplewebauthn/browser';
import { useState } from 'react';
import { type Member, post, sentence, sessionIsStale } from '../api';
import { CopyLink } from '../CopyLink';
import { Loading } from '../Loading';
import { useLoad } from '../useLoad';

type Props = { member: Member; onSessionChanged: () => void };
type Passkeys = { passkeys: { id: string; createdAt: number }[] };

const day = (time: number) => new Date(time).toLocaleDateString('fr-FR', { dateStyle: 'long' });

/** Runs an action, and says why it failed. */
function useAction(onSessionChanged: () => void) {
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
  return { error, setError, act };
}

export function Devices({ member, onSessionChanged }: Props) {
  const { data, error, load } = useLoad<Passkeys>('/api/passkeys', onSessionChanged);
  const action = useAction(onSessionChanged);
  // Held here, so that reloading the passkeys never takes away a recovery link that was not copied yet.
  const [link, setLink] = useState('');
  const only = data?.passkeys.length === 1;

  const add = () =>
    action.act(async () => {
      const optionsJSON = await post<PublicKeyCredentialCreationOptionsJSON>('/api/auth/passkeys/options');
      const response = await startRegistration({ optionsJSON }).catch(() => null);
      if (!response) {
        action.setError("Aucune clé d'accès ajoutée. Cet appareil en a peut-être déjà une.");
        return;
      }
      await post('/api/auth/passkeys', { response });
      load();
    });
  const remove = (id: string) => {
    if (!confirm("Retirer cette clé d'accès ? Elle ne permettra plus de se connecter.")) return;
    action.act(async () => {
      await post('/api/auth/passkeys/remove', { id });
      load();
    });
  };

  return (
    <>
      <h1>Mes appareils</h1>
      <p>Une clé d'accès permet à un appareil de se connecter. En retirer une déconnecte vos autres appareils.</p>
      {action.error && <p role="alert">{action.error}</p>}
      {(!data || error) && <Loading error={error} retry={load} />}
      {data && (
        <>
          <ul className="devices" aria-label="Clés d'accès">
            {data.passkeys.map((passkey) => (
              <li key={passkey.id}>
                <span>Créée le {day(passkey.createdAt)}</span>
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Retirer la clé du ${day(passkey.createdAt)}`}
                  disabled={only}
                  onClick={() => remove(passkey.id)}
                >
                  Retirer
                </button>
              </li>
            ))}
          </ul>
          {only && <p className="muted">Vous ne pouvez pas retirer votre dernière clé d'accès.</p>}
          <button type="button" onClick={add}>
            Ajouter une clé d'accès
          </button>
          {member.role === 'owner' && (
            <Recoveries member={member} link={link} onLink={setLink} onSessionChanged={onSessionChanged} />
          )}
        </>
      )}
    </>
  );
}

type RecoveryLink = { link: string; onLink: (link: string) => void };

/** The owner helps a member who lost their device. */
function Recoveries({ member, link, onLink, onSessionChanged }: Props & RecoveryLink) {
  const { data, error, load } = useLoad<{ members: { id: string; name: string }[] }>('/api/members', onSessionChanged);
  const action = useAction(onSessionChanged);
  const others = data?.members.filter((other) => other.id !== member.id);

  const create = (memberId: string) =>
    action.act(async () => {
      const { token } = await post<{ token: string }>('/api/auth/recoveries', { memberId });
      onLink(`${location.origin}/recover#${token}`);
    });

  return (
    <section>
      <h2>Aider un membre</h2>
      <p>
        Pour un membre qui a perdu son appareil. Le lien sert une seule fois, pendant 7 jours : envoyez-le à cette
        personne seulement, car il donne accès à son compte.
      </p>
      {(!others || error) && <Loading error={error} retry={load} />}
      {others?.length === 0 && <p>Aucun autre membre.</p>}
      {!!others?.length && (
        <ul className="devices">
          {others.map((other) => (
            <li key={other.id}>
              <button type="button" className="secondary" onClick={() => create(other.id)}>
                Lien de récupération pour {other.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {link && <CopyLink key={link} link={link} label="Lien de récupération" />}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}
