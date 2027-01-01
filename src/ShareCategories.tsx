import { type FormEvent, useId, useState } from 'react';
import { sharedAtMost } from '../worker/category-rules';
import { CopyLink } from './CopyLink';
import { type Shared, shareLink } from './share-link';

type Props = { categories: (Shared & { id: string })[] };

/** Chooses categories and writes their link. Nothing is sent: the link holds them. */
export function ShareCategories({ categories }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState<string[]>([]);
  const [link, setLink] = useState('');
  const chosen = categories.filter((category) => !left.includes(category.id));

  const choose = (categoryId: string, on: boolean) => {
    setLeft((all) => (on ? all.filter((one) => one !== categoryId) : [...all, categoryId]));
    // A link never shows beside boxes that no longer match it.
    setLink('');
  };
  const create = (event: FormEvent) => {
    event.preventDefault();
    setLink(shareLink(location.origin, chosen));
  };

  if (!open) {
    return (
      <button type="button" className="secondary" onClick={() => setOpen(true)}>
        Partager des catégories
      </button>
    );
  }
  return (
    <div className="category-form">
      <form className="stack" aria-labelledby={id} onSubmit={create}>
        <h2 id={id}>Partager des catégories</h2>
        <p className="muted">
          Toute personne qui a le lien peut lire les noms et les genres choisis. Vos notes n'y sont pas.
        </p>
        <div>
          {categories.map((category) => (
            <label key={category.id} className="choice">
              <input
                type="checkbox"
                checked={!left.includes(category.id)}
                onChange={(event) => choose(category.id, event.target.checked)}
              />
              {category.name}
            </label>
          ))}
        </div>
        {chosen.length > sharedAtMost && <p>Choisissez {sharedAtMost} catégories au maximum par lien.</p>}
        <button type="submit" disabled={chosen.length === 0 || chosen.length > sharedAtMost}>
          Créer le lien
        </button>
      </form>
      {link && <CopyLink key={link} link={link} label="Lien à partager" />}
    </div>
  );
}
