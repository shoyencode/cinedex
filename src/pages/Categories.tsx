import { type FormEvent, useId, useState } from 'react';
import { categoryKey } from '../../worker/category-rules';
import { post, sentence, sessionIsStale } from '../api';
import { type Genre, genreNames } from '../genre-names';
import { Loading } from '../Loading';
import { proposals } from '../proposals';
import { ShareCategories } from '../ShareCategories';
import { useLoad } from '../useLoad';

type Category = { id: string; name: string; genres: number[] | null };
type Fields = { name: string; genres: number[] | null };

type FormProps = {
  title: string;
  button: string;
  genres: Genre[];
  category?: Category;
  onSave: (fields: Fields) => void;
  onCancel?: () => void;
};

function CategoryForm({ title, button, genres, category, onSave, onCancel }: FormProps) {
  const id = useId();
  const [name, setName] = useState(category?.name ?? '');
  const [some, setSome] = useState(!!category?.genres);
  const [chosen, setChosen] = useState(category?.genres ?? []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ name, genres: some ? chosen : null });
  };
  const choice = (label: string, checked: boolean, type: 'radio' | 'checkbox', onChange: (on: boolean) => void) => (
    <label key={label} className="choice">
      <input type={type} name={id + type} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
  return (
    <form className="category-form stack" aria-labelledby={id} onSubmit={submit}>
      <h2 id={id}>{title}</h2>
      <label>
        Nom de la catégorie
        <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <fieldset>
        <legend>Genres de films</legend>
        {choice('Tous les genres', !some, 'radio', () => setSome(false))}
        {choice('Certains genres', some, 'radio', () => setSome(true))}
        {some && (
          <div className="genres">
            {genres.map((genre) =>
              choice(genre.name, chosen.includes(genre.id), 'checkbox', (on) =>
                setChosen((all) => (on ? [...all, genre.id] : all.filter((one) => one !== genre.id))),
              ),
            )}
          </div>
        )}
      </fieldset>
      <button type="submit">{button}</button>
      {onCancel && (
        <button type="button" className="secondary" onClick={onCancel}>
          Annuler
        </button>
      )}
    </form>
  );
}

export function Categories({ onSessionChanged }: { onSessionChanged: () => void }) {
  const {
    data,
    error: failed,
    load,
  } = useLoad<{ categories: Category[]; genres: Genre[] }>('/api/categories', onSessionChanged);
  const [error, setError] = useState('');
  // Said aloud: the list changes without moving the focus.
  const [done, setDone] = useState('');
  const [editing, setEditing] = useState('');
  // A new form after each creation: its fields empty again.
  const [created, setCreated] = useState(0);
  const [busy, setBusy] = useState(false);

  // The proposal that failed last, to say so beside it rather than at the top of the screen.
  const [refused, setRefused] = useState('');

  async function save(address: string, body: unknown, words: string, then: () => void, proposal = '') {
    if (busy) return;
    setBusy(true);
    setError('');
    setRefused(proposal);
    setDone('');
    try {
      await post(address, body);
      setDone(words);
      then();
      load();
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else setError(sentence(failure));
    }
    setBusy(false);
  }

  const remove = ({ id, name }: Category) => {
    if (!confirm(`Supprimer la catégorie « ${name} » ? Les films déjà notés avec elle gardent leur note.`)) return;
    save(`/api/categories/${id}/delete`, {}, 'Catégorie supprimée.', () => {});
  };
  return (
    <>
      <h1>Mes catégories</h1>
      <p className="muted">Notez chaque film sur ce qui compte pour vous. Sa note devient leur moyenne.</p>
      {error && !refused && <p role="alert">{error}</p>}
      <p role="status">{done}</p>
      {(!data || failed) && <Loading error={failed} retry={load} />}
      {data?.categories.length === 0 && <p className="empty">Aucune catégorie pour l'instant.</p>}
      {!!data?.categories.length && (
        <ul className="categories" aria-label="Mes catégories">
          {data.categories.map((category) => (
            <li key={category.id}>
              {editing === category.id ? (
                <CategoryForm
                  title="Modifier la catégorie"
                  button="Enregistrer"
                  genres={data.genres}
                  category={category}
                  onSave={(fields) =>
                    save(`/api/categories/${category.id}`, fields, 'Catégorie modifiée.', () => setEditing(''))
                  }
                  onCancel={() => setEditing('')}
                />
              ) : (
                <>
                  <h2>{category.name}</h2>
                  <p className="muted">{genreNames(data.genres, category.genres)}</p>
                  <div className="actions">
                    <button
                      type="button"
                      className="secondary"
                      aria-label={`Modifier : ${category.name}`}
                      onClick={() => setEditing(category.id)}
                    >
                      Modifier
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      aria-label={`Supprimer : ${category.name}`}
                      onClick={() => remove(category)}
                    >
                      Supprimer
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {!!data?.categories.length && (
        <ShareCategories key={JSON.stringify(data.categories)} categories={data.categories} />
      )}
      {data && (
        <CategoryForm
          key={created}
          title="Nouvelle catégorie"
          button="Créer la catégorie"
          genres={data.genres}
          onSave={(fields) => save('/api/categories', fields, 'Catégorie créée.', () => setCreated((n) => n + 1))}
        />
      )}
      {data && (
        <section>
          <h2>Catégories proposées</h2>
          <ul className="categories" aria-label="Catégories proposées">
            {proposals.map((proposal) => {
              const there = data.categories.some((one) => categoryKey(one.name) === categoryKey(proposal.name));
              return (
                <li key={proposal.name} tabIndex={-1}>
                  <h3>{proposal.name}</h3>
                  <p className="muted">{genreNames(data.genres, proposal.genres)}</p>
                  {there ? (
                    <p>Déjà dans vos catégories</p>
                  ) : (
                    <button
                      type="button"
                      className="secondary"
                      aria-label={`Ajouter : ${proposal.name}`}
                      onClick={(event) => {
                        // The button goes once added: the focus stays on its category.
                        const item = event.currentTarget.parentElement;
                        const added = () => item?.focus({ preventScroll: true });
                        save('/api/categories', proposal, 'Catégorie ajoutée.', added, proposal.name);
                      }}
                    >
                      Ajouter
                    </button>
                  )}
                  {error && refused === proposal.name && <p role="alert">{error}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
