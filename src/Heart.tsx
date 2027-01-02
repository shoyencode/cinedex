import { useRef, useState } from 'react';
import { post, sessionIsStale } from './api';

export const heartCount = (hearts: number) => `${hearts} ${hearts > 1 ? 'cœurs' : 'cœur'}`;

type Props = {
  entryId: string;
  /** What tells this review from the others for a screen reader, after the number. */
  about: string;
  hearts: number;
  hearted: boolean;
  onSessionChanged: () => void;
};

/** The heart button of the review of another member. It changes once the server has answered. */
export function Heart({ entryId, about, onSessionChanged, ...first }: Props) {
  const [{ hearts, hearted }, setHeart] = useState({ hearts: first.hearts, hearted: first.hearted });
  const [failed, setFailed] = useState(false);
  // Not `disabled`, which takes the focus from the button: a second press is ignored until the answer.
  const sending = useRef(false);

  async function press() {
    if (sending.current) return;
    sending.current = true;
    try {
      const action = hearted ? 'unheart' : 'heart';
      setHeart(await post<{ hearts: number; hearted: boolean }>(`/api/entries/${entryId}/${action}`));
      setFailed(false);
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setFailed(true);
    }
    sending.current = false;
  }

  return (
    <>
      <button
        type="button"
        className="secondary heart"
        aria-pressed={hearted}
        aria-label={`${heartCount(hearts)}, ${about}`}
        onClick={press}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M12 20s-8-4.9-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.1-8 11-8 11z" />
        </svg>
        {heartCount(hearts)}
      </button>
      {failed && <p role="alert">Le cœur n’a pas été enregistré. Réessayez.</p>}
    </>
  );
}
