import { type RefObject, useEffect, useRef, useState } from 'react';
import { type Film, get, readBy, sentence, sessionIsStale, type Visibility } from '../api';
import { BackLink } from '../BackLink';
import { Heart, heartCount } from '../Heart';
import { Loading } from '../Loading';
import { Poster } from '../Poster';
import { Marks, type Rarity, rarityWord } from '../Rarity';
import { Stars } from '../StarRating';
import { useLoad } from '../useLoad';

/** What a form has just saved, held by the application until the next screen has read it. */
export type Saved = { filmId: number; newCard: boolean };

type OwnReview = { id: string; rating: number | null; text: string; visibility: Visibility; hearts: number };
type Review = Omit<OwnReview, 'visibility'> & { authorId: string; author: string; friend: boolean; hearted: boolean };
type Reviews = { reviews: Review[]; more: boolean };
type Page = Reviews & {
  film: Film;
  overall: { stars: number; source: 'tmdb' | 'members' } | null;
  members: { raters: number; stars: number | null };
  rarity: Rarity;
  /** Whether the member has the card of this film. */
  owned: boolean;
  own: OwnReview[];
};

const oneDecimal = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

type Props = { filmId: string; saved: RefObject<Saved | null>; onSessionChanged: () => void };

/** A film: its overall rating, the card to earn, and what the members wrote about it. */
export function FilmPage({ filmId, saved, onSessionChanged }: Props) {
  const { data, error, load } = useLoad<Page>(`/api/films/${filmId}/page`, onSessionChanged);
  const [justSaved] = useState(() => (saved.current?.filmId === Number(filmId) ? saved.current : null));
  const loaded = !!data;
  // What was saved shows at the top, and the browser puts the screen back where the form was opened from.
  useEffect(() => {
    if (loaded && justSaved) scrollTo(0, 0);
  }, [loaded, justSaved]);

  const newCard = data && justSaved?.newCard;
  return (
    <div className={error ? 'film-page failed' : 'film-page'}>
      <div className="cover">
        {data?.film.poster && <img className="backdrop" src={data.film.poster} alt="" />}
        {data && <Poster address={data.film.poster} />}
        {!data && !error && <span className="poster placeholder" aria-hidden="true" />}
        <BackLink href="/search" label="Retour à la recherche" />
        <a className="back-text" href="/search">
          Retour à la recherche
        </a>
      </div>
      <div>
        <div className={error ? undefined : 'title'}>
          <h1>{data?.film.title ?? 'Film'}</h1>
          {data && <p className="muted">{data.film.year ? `Sorti en ${data.film.year}` : 'Année inconnue'}</p>}
        </div>
        {/* Always in the page: a region that appears with its text is often not read out. */}
        <div role="status" className={newCard ? 'panel won' : 'muted'}>
          {!data && !error && 'Chargement…'}
          {data && justSaved && !newCard && 'Enregistré dans votre journal.'}
          {newCard && (
            <>
              <Poster address={data.film.poster} />
              <div>
                <p className="film-title">Carte gagnée</p>
                <p className="rarity">
                  {rarityWord(data.rarity)} <Marks rarity={data.rarity} />
                </p>
                <a href="/cards">Voir mes cartes</a>
              </div>
            </>
          )}
        </div>
        {error && <Loading error={error} retry={load} />}
        {!data && !error && (
          <>
            <div className="facts" aria-hidden="true">
              <div className="placeholder tall-block" />
              <div>
                <div className="placeholder line" />
                <div className="placeholder button" />
              </div>
            </div>
            <div className="placeholder tall-block" aria-hidden="true" />
          </>
        )}
        {data && <Loaded page={data} onSessionChanged={onSessionChanged} />}
      </div>
    </div>
  );
}

function Loaded({ page, onSessionChanged }: { page: Page; onSessionChanged: () => void }) {
  const { film, overall, members, rarity, owned, own } = page;
  return (
    <>
      {own.length > 0 && (
        <>
          <h2>{own.length > 1 ? 'Vos critiques' : 'Votre critique'}</h2>
          <ul className="reviews">
            {own.map((review) => (
              <li key={review.id} className="panel">
                <Note rating={review.rating} />
                <p className="review">{review.text}</p>
                <p className="muted">{readBy(review.visibility)}</p>
                <p className="muted">{heartCount(review.hearts)}</p>
                <a className="action" href={`/entries/${review.id}`}>
                  Modifier
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="facts">
        <section className="panel" aria-label="Note globale">
          {overall ? (
            <>
              <p className="overall">
                <span>{oneDecimal.format(overall.stars)} / 5</span> <Stars value={overall.stars} />
              </p>
              <p className="muted">Note globale, d'après {overall.source === 'tmdb' ? 'TMDB' : 'les membres'}</p>
            </>
          ) : (
            <>
              <p className="film-title">Pas encore assez de notes</p>
              <p className="muted">La note globale viendra de TMDB, ou des membres.</p>
            </>
          )}
          <p className="members-average">
            Membres de cinedex :{' '}
            {members.stars === null ? (
              'aucune note'
            ) : (
              <>
                {oneDecimal.format(members.stars)} / 5{' '}
                <span className="muted">
                  ({members.raters} {members.raters > 1 ? 'notes' : 'note'})
                </span>
              </>
            )}
          </p>
        </section>
        <div>
          {!owned && (
            <div>
              <p className="rarity">
                <span>Carte à gagner : {rarityWord(rarity)}</span> <Marks rarity={rarity} />
              </p>
              <p className="muted hint">Notez le film et écrivez une critique pour l'obtenir.</p>
            </div>
          )}
          <a className="action main" href={`/films/${film.id}/review`}>
            Noter et critiquer
          </a>
        </div>
      </div>
      {/* Once the member wrote the only review, there is nothing to say about the others. */}
      {(page.reviews.length > 0 || own.length === 0) && <h2>Critiques</h2>}
      {page.reviews.length > 0 && <Others filmId={film.id} first={page} onSessionChanged={onSessionChanged} />}
      {page.reviews.length === 0 && own.length === 0 && (
        <div className="panel">
          <p>Aucune critique pour l'instant.</p>
          <p className="muted">Notez le film et écrivez la première.</p>
        </div>
      )}
    </>
  );
}

function Note({ rating }: { rating: number | null }) {
  if (rating === null) return <span>Sans note</span>;
  return (
    <span>
      <Stars value={rating} /> {rating.toLocaleString('fr-FR')} / 5
    </span>
  );
}

/** The reviews of the other members, a few at a time. */
function Others({ filmId, first, onSessionChanged }: { filmId: number; first: Reviews; onSessionChanged: () => void }) {
  const [{ reviews, more }, setShown] = useState<Reviews>(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The first of those just added takes the focus, which the button loses when it was the last press.
  const [added, setAdded] = useState(0);
  const firstAdded = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (added) firstAdded.current?.focus();
  }, [added]);

  async function loadMore() {
    setBusy(true);
    setError('');
    try {
      const next = await get<Reviews>(`/api/films/${filmId}/reviews?from=${reviews.length}`);
      // A review written meanwhile moves the others down: one already shown may come again.
      const fresh = next.reviews.filter(({ id }) => !reviews.some((review) => review.id === id));
      setShown({ reviews: [...reviews, ...fresh], more: next.more });
      setAdded(reviews.length);
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
    }
    setBusy(false);
  }

  // A member who saw the film twice has two reviews here: their buttons are numbered.
  const about = ({ id, authorId, author }: Review) => {
    const same = reviews.filter((review) => review.authorId === authorId);
    const rank = same.length > 1 ? ` (${same.findIndex((review) => review.id === id) + 1} sur ${same.length})` : '';
    return `critique de ${author}${rank}`;
  };

  return (
    <>
      <ul className="reviews" aria-label="Critiques">
        {reviews.map((review, index) => (
          <li
            key={review.id}
            className="panel"
            {...(added > 0 && index === added && { ref: firstAdded, tabIndex: -1 })}
          >
            <p className="by">
              <a href={`/members/${review.authorId}`}>{review.author}</a>{' '}
              {review.friend && <span className="tag">Ami</span>} <Note rating={review.rating} />
            </p>
            <p className="review">{review.text}</p>
            <Heart
              entryId={review.id}
              about={about(review)}
              hearts={review.hearts}
              hearted={review.hearted}
              onSessionChanged={onSessionChanged}
            />
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
      {more && (
        <button type="button" className="secondary" disabled={busy} onClick={loadMore}>
          Voir plus de critiques
        </button>
      )}
    </>
  );
}
