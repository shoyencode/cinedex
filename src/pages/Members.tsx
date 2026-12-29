import type { Entry } from '../api';
import { Entries } from '../Entries';
import { Loading } from '../Loading';
import { useLoad } from '../useLoad';

type ListProps = { onSessionChanged: () => void };

export function Members({ onSessionChanged }: ListProps) {
  const { data, error, load } = useLoad<{ members: { id: string; name: string }[] }>('/api/members', onSessionChanged);
  return (
    <>
      <h1>Membres</h1>
      {!data && <Loading error={error} retry={load} />}
      {data?.members.length === 0 && <p>Aucun membre pour l'instant.</p>}
      {!!data?.members.length && (
        <ul className="members">
          {data.members.map((member) => (
            <li key={member.id}>
              <a href={`/members/${member.id}`}>{member.name}</a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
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
      {!!data?.entries.length && <Entries entries={data.entries} />}
      <p>
        <a href="/members">Tous les membres</a>
      </p>
    </>
  );
}
