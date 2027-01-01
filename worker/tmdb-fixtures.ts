// Invented films, served in mode "dev" instead of TMDB (TMDB_FIXTURES=1). Their posters are in public/.
import type { TmdbFilm } from './tmdb';

// Files, as the content security policy refuses images written into their address.
function poster(colour: string) {
  return `/fixture-posters/${colour.slice(1)}.svg`;
}

function film(
  tmdbId: number,
  title: string,
  releaseDate: string,
  posterPath: string | null,
  voteCount: number,
  voteAverage: number,
): TmdbFilm {
  return { tmdbId, title, originalTitle: title, releaseDate, posterPath, genreIds: [18], voteCount, voteAverage };
}

export const fixtures: TmdbFilm[] = [
  film(900001, 'Le Phare de papier', '1998-05-06', poster('#1e3a8a'), 150, 8.3),
  film(900002, 'Minuit à Valbrume', '2007-10-31', poster('#581c87'), 12000, 5.9),
  film(900003, 'La Saison des horloges', '2019-02-13', null, 4500, 6.8),
];
