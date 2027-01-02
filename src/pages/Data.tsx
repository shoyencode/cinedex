import { useRef, useState } from 'react';
import { get, type Member, post, sentence, sessionIsStale } from '../api';
import { Loading } from '../Loading';
import { useLoad } from '../useLoad';

type Props = { member: Member; onSignedOut: () => void; onSessionChanged: () => void };

/** Runs one action at a time, and says why it failed. */
function useAction(onSessionChanged: () => void) {
  const [error, setError] = useState('');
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
  return { error, act };
}

/** A plain link to the file would show the application instead: fetch it, then hand it to the browser. */
async function download() {
  const data = await get('/api/export');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = 'cinedex-mes-donnees.json';
  link.click();
  // Not at once: some browsers read the file after the click has returned.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function Data(props: Props) {
  const exporting = useAction(props.onSessionChanged);
  return (
    <>
      <h1>Mes données</h1>
      <p>
        Un fichier JSON avec votre profil, vos clés d'accès (leur partie publique), vos visionnages, vos notes, vos
        catégories, vos critiques, vos cœurs, les films dont vous en avez réservé à vos amis, votre liste à voir, et le
        nom de vos amis et des personnes de vos demandes d'ami.
      </p>
      <button type="button" onClick={() => exporting.act(download)}>
        Télécharger mes données
      </button>
      {exporting.error && <p role="alert">{exporting.error}</p>}
      <h2>Supprimer mon compte</h2>
      {props.member.role === 'owner' ? <OwnerDeletion {...props} /> : <Deletion {...props} />}
    </>
  );
}

/** The owner may only leave last. The server checks it too: someone may join while this page is open. */
function OwnerDeletion(props: Props) {
  const { data, error, load } = useLoad<{ members: { id: string }[] }>('/api/members', props.onSessionChanged);
  if (!data) return <Loading error={error} retry={load} />;
  if (data.members.some((other) => other.id !== props.member.id)) {
    return <p>Vous êtes propriétaire : vous ne pouvez pas supprimer votre compte tant qu'il reste d'autres membres.</p>;
  }
  return (
    <>
      <p>
        Vous êtes propriétaire et seul membre. Après la suppression, il faudra un nouveau code propriétaire pour créer
        un compte.
      </p>
      <Deletion {...props} />
    </>
  );
}

function Deletion({ member, onSignedOut, onSessionChanged }: Props) {
  const deleting = useAction(onSessionChanged);
  const remove = () => {
    const question =
      'Supprimer définitivement votre compte ? Votre journal, vos notes, vos critiques, votre liste à voir, vos amis et ' +
      "vos clés d'accès seront effacés. Cette action est irréversible.";
    if (!confirm(question)) return;
    deleting.act(async () => {
      await post('/api/auth/account/delete', { memberId: member.id });
      onSignedOut();
    });
  };
  return (
    <>
      <p>
        Votre compte et tout votre journal sont effacés aussitôt, sans retour possible. Votre appareil peut encore
        proposer votre ancienne clé d'accès : vous pouvez la retirer dans ses réglages.
      </p>
      <button type="button" className="secondary" onClick={remove}>
        Supprimer mon compte
      </button>
      {deleting.error && <p role="alert">{deleting.error}</p>}
    </>
  );
}
