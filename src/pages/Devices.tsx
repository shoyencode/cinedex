import { type PublicKeyCredentialCreationOptionsJSON, startRegistration } from '@simplewebauthn/browser';
import { useRef, useState } from 'react';
import { type Member, post, sentence, sessionIsStale } from '../api';
import { CopyLink } from '../CopyLink';
import { Loading } from '../Loading';
import { useLoad } from '../useLoad';

type Props = { member: Member; onSessionChanged: () => void };
type Passkeys = { passkeys: { id: string; createdAt: number }[] };

/** To the second: two passkeys added the same day must not be named alike. */
export const createdOn = (time: number) =>
  new Date(time).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'medium' });

/** Runs one action at a time, and says why it failed. */
function useAction(onSessionChanged: () => void) {
  const [error, setError] = useState('');
  // A second click while the first is under way would cancel the passkey being created, or replace a link.
  const running = useRef(false);
  async function act(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setError('');
    try {
      await action();
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
    }
    running.current = false;
  }
  return { error, setError, act };
}

export function Devices({ member, onSessionChanged }: Props) {
  const { data, error, load } = useLoad<Passkeys>('/api/passkeys', onSessionChanged);
  const action = useAction(onSessionChanged);
  // Held here, so that reloading the passkeys never takes away a recovery link that was not copied yet.
  const [link, setLink] = useState<Link>();
  // Said aloud: the list changes without moving the focus.
  const [done, setDone] = useState('');
  const only = data?.passkeys.length === 1;

  const add = () =>
    action.act(async () => {
      setDone('');
      const optionsJSON = await post<PublicKeyCredentialCreationOptionsJSON>('/api/auth/passkeys/options');
      const response = await startRegistration({ optionsJSON }).catch(() => null);
      if (!response) {
        action.setError("Aucune clé d'accès ajoutée. Cet appareil en a peut-être déjà une.");
        return;
      }
      await post('/api/auth/passkeys', { response });
      setDone("Clé d'accès ajoutée.");
      load();
    });
  const remove = (id: string, created: string) => {
    if (!confirm(`Retirer la clé d'accès créée le ${created} ? Elle ne permettra plus de se connecter.`)) return;
    action.act(async () => {
      setDone('');
      await post('/api/auth/passkeys/remove', { id });
      setDone("Clé d'accès retirée.");
      load();
    });
  };

  return (
    <>
      <h1>Mes appareils</h1>
      <p>Une clé d'accès permet à un appareil de se connecter. En retirer une déconnecte vos autres appareils.</p>
      {action.error && <p role="alert">{action.error}</p>}
      <p role="status">{done}</p>
      {(!data || error) && <Loading error={error} retry={load} />}
      {data && (
        <>
          <ul className="devices" aria-label="Clés d'accès">
            {data.passkeys.map((passkey) => (
              <li key={passkey.id}>
                <span>Créée le {createdOn(passkey.createdAt)}</span>
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Retirer la clé du ${createdOn(passkey.createdAt)}`}
                  disabled={only}
                  onClick={() => remove(passkey.id, createdOn(passkey.createdAt))}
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

type Link = { url: string; name: string };
type RecoveryLink = { link?: Link; onLink: (link: Link) => void };

/** The owner helps a member who lost their device. */
function Recoveries({ member, link, onLink, onSessionChanged }: Props & RecoveryLink) {
  const { data, error, load } = useLoad<{ members: { id: string; name: string }[] }>('/api/members', onSessionChanged);
  const action = useAction(onSessionChanged);
  const others = data?.members.filter((other) => other.id !== member.id);

  const create = (memberId: string, name: string) =>
    action.act(async () => {
      const { token } = await post<{ token: string }>('/api/auth/recoveries', { memberId });
      onLink({ url: `${location.origin}/recover#${token}`, name });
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
              <button type="button" className="secondary" onClick={() => create(other.id, other.name)}>
                Lien de récupération pour {other.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {link && (
        <>
          <p role="status">Ce lien est pour {link.name}.</p>
          <CopyLink key={link.url} link={link.url} label="Lien de récupération" />
        </>
      )}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}
