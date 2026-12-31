import { type FormEvent, useId, useState } from 'react';
import { categoryKey } from '../../worker/category-rules';
import { ApiError, post, sentence, sessionIsStale } from '../api';
import { type Genre, genreNames } from '../genre-names';
import { Loading } from '../Loading';
import { navigate } from '../navigate';
import { readShareLink, type Shared } from '../share-link';
import { useLoad } from '../useLoad';

const broken = "Ce lien est incomplet ou a été modifié : aucune catégorie n'est ajoutée. Demandez un nouveau lien.";

type Props = { hash: string; onSessionChanged: () => void };

/** The screen of a share link: what it holds, and nothing is added before the member confirms. */
export function SharedCategories({ hash, onSessionChanged }: Props) {
  const { data, error, load } = useLoad<{ categories: { name: string }[]; genres: Genre[] }>(
    '/api/categories',
    onSessionChanged,
  );
  const shared = data && readShareLink(hash, data.genres);
  return (
    <>
      <h1>Ajouter des catégories</h1>
      {(!data || error) && <Loading error={error} retry={load} />}
      {shared === null && (
        <>
          <p role="alert">{broken}</p>
          <a href="/categories">Voir mes catégories</a>
        </>
      )}
      {data && shared && (
        <Choice
          shared={shared}
          genres={data.genres}
          used={data.categories.map((category) => categoryKey(category.name))}
          onSessionChanged={onSessionChanged}
        />
      )}
    </>
  );
}

type ChoiceProps = { shared: Shared[]; genres: Genre[]; used: string[]; onSessionChanged: () => void };

function Choice({ shared, genres, used, onSessionChanged }: ChoiceProps) {
  const [left, setLeft] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();
  const there = (category: Shared) => used.includes(categoryKey(category.name));
  const chosen = shared.filter((category) => !there(category) && !left.includes(category.name));

  async function add(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await post('/api/categories/import', { categories: chosen });
      navigate('/categories');
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(failure instanceof ApiError && failure.status === 400 ? broken : sentence(failure));
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={add}>
      <p className="muted">Chaque catégorie ajoutée devient la vôtre : vous pourrez la modifier ou la supprimer.</p>
      <ul className="categories" aria-label="Catégories partagées">
        {shared.map((category, place) => (
          <li key={category.name}>
            <label className="choice">
              <input
                type="checkbox"
                disabled={there(category)}
                // The genres, and why a box cannot be ticked, are read with it.
                aria-describedby={`${id}-${place}`}
                checked={!there(category) && !left.includes(category.name)}
                onChange={(event) =>
                  setLeft((all) =>
                    event.target.checked ? all.filter((name) => name !== category.name) : [...all, category.name],
                  )
                }
              />
              {category.name}
            </label>
            <div id={`${id}-${place}`}>
              <p className="muted">{genreNames(genres, category.genres)}</p>
              {there(category) && <p>Déjà dans vos catégories</p>}
            </div>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy || chosen.length === 0}>
        Ajouter à mes catégories
      </button>
      <a href="/categories">Voir mes catégories</a>
    </form>
  );
}
