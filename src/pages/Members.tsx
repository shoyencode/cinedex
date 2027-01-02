import { useState } from 'react';
import { ApiError, type Entry, type Member, post, sentence, sessionIsStale } from '../api';
import { Entries } from '../Entries';
import { Loading } from '../Loading';
import { useLoad } from '../useLoad';

type ListProps = { onSessionChanged: () => void };

type Person = { id: string; name: string; state?: 'friend' | 'sent' | 'received' };

type Action = (person: Person, what: '' | '/accept' | '/delete') => void;

export function Members({ member, onSessionChanged }: ListProps & { member: Member }) {
  const { data, error, load } = useLoad<{ members: Person[] }>('/api/members', onSessionChanged);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ id: string; text: string }>();

  const act: Action = async ({ id }, what) => {
    setBusy(true);
    setFailure(undefined);
    try {
      await post(`/api/friends/${id}${what}`);
      // The button pressed goes away: the focus stays on the name of that person.
      document.getElementById(`member-${id}`)?.focus();
      load();
    } catch (refusal) {
      if (sessionIsStale(refusal)) onSessionChanged();
      else {
        setFailure({ id, text: sentence(refusal) });
        // The server answered: what is shown may be out of date. With no answer, there is nothing new to read.
        if (refusal instanceof ApiError) load();
      }
    }
    setBusy(false);
  };
  const people = data?.members ?? [];
  const asking = people.filter((person) => person.state === 'received');

  return (
    <>
      <h1>Membres</h1>
      {(!data || error) && <Loading error={error} retry={load} />}
      {!data && !error && (
        <div className="member-placeholders" aria-hidden="true">
          <div className="placeholder" />
          <div className="placeholder" />
          <div className="placeholder" />
          <div className="placeholder" />
        </div>
      )}
      {asking.length > 0 && (
        <section className="panel requests" aria-labelledby="requests">
          <h2 id="requests">{asking.length > 1 ? 'Demandes reçues' : 'Demande reçue'}</h2>
          {asking.map((person) => (
            <div key={person.id}>
              <p>
                {person.name} vous demande en ami. Si vous acceptez, chacun lira les critiques que l'autre réserve à ses
                amis.
              </p>
              <div className="actions">
                <button
                  type="button"
                  aria-label={`Accepter : ${person.name}`}
                  disabled={busy}
                  onClick={() => act(person, '/accept')}
                >
                  Accepter
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Refuser : ${person.name}`}
                  disabled={busy}
                  onClick={() => act(person, '/delete')}
                >
                  Refuser
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
      {data && people.every((person) => person.id === member.id) && (
        <div className="panel alone">
          <p>Aucun autre membre pour l'instant.</p>
          <p className="muted">Les personnes invitées sur cinedex apparaîtront ici.</p>
        </div>
      )}
      {people.length > 0 && (
        <>
          <h2>Tous les membres</h2>
          <ul className="members">
            {people.map((person) => (
              <li key={person.id}>
                <span className="initial" aria-hidden="true">
                  {[...person.name][0]}
                </span>
                <a id={`member-${person.id}`} href={`/members/${person.id}`}>
                  {person.name}
                </a>
                {/* The state and its button go to a second line together, if they must. */}
                <span className="state">
                  {person.id === member.id ? (
                    <span className="muted">Vous</span>
                  ) : (
                    <Friendship person={person} busy={busy} act={act} />
                  )}
                </span>
                {failure?.id === person.id && <p role="alert">{failure.text}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** What a member is to the one who looks, and the one thing to do about it here. */
function Friendship({ person, busy, act }: { person: Person; busy: boolean; act: Action }) {
  const button = (text: string, label: string, onClick: () => void) => (
    <button type="button" className="secondary" aria-label={label} disabled={busy} onClick={onClick}>
      {text}
    </button>
  );
  if (person.state === 'received') return <span className="muted">Demande reçue</span>;
  if (person.state === 'sent') {
    return (
      <>
        <span className="muted">Demande envoyée</span>
        {button('Annuler', `Annuler la demande à ${person.name}`, () => act(person, '/delete'))}
      </>
    );
  }
  if (person.state === 'friend') {
    const end = () => {
      if (confirm(`Retirer ${person.name} de vos amis ?`)) act(person, '/delete');
    };
    return (
      <>
        <span className="tag">Ami</span>
        {button('Retirer', `Retirer ${person.name} de mes amis`, end)}
      </>
    );
  }
  return button('Demander en ami', `Demander en ami : ${person.name}`, () => act(person, ''));
}

export function Profile({ memberId, onSessionChanged }: ListProps & { memberId: string }) {
  const { data, error, load } = useLoad<{ name: string; entries: Entry[] }>(
    `/api/members/${memberId}`,
    onSessionChanged,
  );
  return (
    <>
      <h1>{data?.name ?? 'Profil'}</h1>
      {!data && <Loading error={error} retry={load} />}
      {data?.entries.length === 0 && <p>Aucun film pour l'instant.</p>}
      {!!data?.entries.length && <Entries entries={data.entries} onSessionChanged={onSessionChanged} />}
      <p>
        <a href="/members">Tous les membres</a>
      </p>
    </>
  );
}
