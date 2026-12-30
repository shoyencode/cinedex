import type { Film } from '../api';
import { Loading } from '../Loading';
import { Poster } from '../Poster';
import { useLoad } from '../useLoad';

type Rarity = 'common' | 'uncommon' | 'rare' | 'very-rare' | null;

/** Each rarity in words, and its number of filled marks out of four. */
const rarities = {
  common: { word: 'Commune', marks: 1 },
  uncommon: { word: 'Peu commune', marks: 2 },
  rare: { word: 'Rare', marks: 3 },
  'very-rare': { word: 'Très rare', marks: 4 },
};

function RarityLine({ rarity }: { rarity: Rarity }) {
  if (!rarity) return <p className="rarity muted">Rareté à venir</p>;
  const { word, marks } = rarities[rarity];
  return (
    <p className="rarity">
      <span className="marks" aria-hidden="true">
        {'◆'.repeat(marks) + '◇'.repeat(4 - marks)}
      </span>
      <span>{word}</span>
    </p>
  );
}

export function Cards({ onSessionChanged }: { onSessionChanged: () => void }) {
  const { data, error, load } = useLoad<{ cards: (Film & { rarity: Rarity })[] }>('/api/cards', onSessionChanged);
  return (
    <>
      <h1>Mes cartes</h1>
      {(!data || error) && <Loading error={error} retry={load} />}
      {!data && !error && (
        <div className="cards placeholders" aria-hidden="true">
          <div />
          <div />
          <div />
          <div />
        </div>
      )}
      {data?.cards.length === 0 && (
        <div className="empty">
          <p>Aucune carte pour l'instant.</p>
          <p className="muted">Notez un film et écrivez une critique pour gagner sa carte.</p>
          <a href="/search">Chercher un film à ajouter</a>
        </div>
      )}
      {!!data?.cards.length && (
        <ul className="cards" aria-label="Mes cartes">
          {data.cards.map((card) => (
            <li key={card.id} className={card.rarity ?? 'unknown'}>
              <Poster address={card.poster} />
              <h2 className="film-title">{card.title}</h2>
              {card.year && <p className="muted">{card.year}</p>}
              <RarityLine rarity={card.rarity} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
