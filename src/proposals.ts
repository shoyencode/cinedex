// The categories the application proposes, with their genres as TMDB numbers them: 27 is horror, 35 comedy.
import type { Shared } from './share-link';

export const proposals: Shared[] = [
  { name: 'Scénario', genres: null },
  { name: 'Réalisation', genres: null },
  { name: 'Interprétation', genres: null },
  { name: 'Image', genres: null },
  { name: 'Musique', genres: null },
  { name: 'Frissons', genres: [27] },
  { name: 'Rires', genres: [35] },
];
