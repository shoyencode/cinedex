export type Rarity = 'common' | 'uncommon' | 'rare' | 'very-rare' | null;

/** Each rarity in words, and its number of filled marks out of four. */
const rarities = {
  common: { word: 'Commune', marks: 1 },
  uncommon: { word: 'Peu commune', marks: 2 },
  rare: { word: 'Rare', marks: 3 },
  'very-rare': { word: 'Très rare', marks: 4 },
};

export const rarityWord = (rarity: Rarity) => (rarity ? rarities[rarity].word : 'Rareté à venir');

/** The marks that repeat a rarity for the eye only: its word is always written beside them. */
export function Marks({ rarity }: { rarity: Rarity }) {
  if (!rarity) return null;
  const { marks } = rarities[rarity];
  return (
    <span className="marks" aria-hidden="true">
      {'◆'.repeat(marks) + '◇'.repeat(4 - marks)}
    </span>
  );
}
