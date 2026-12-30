// Invented films, served in mode "dev" instead of TMDB (TMDB_FIXTURES=1). Their posters are drawn here.
import type { TmdbFilm } from './tmdb';

function poster(colour: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 3"><rect width="2" height="3" fill="${colour}"/><circle cx="1" cy="1" r="0.5" fill="#fde68a"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function film(
  tmdbId: number,
  title: string,
  releaseDate: string,
  posterPath: string | null,
  voteCount: number,
): TmdbFilm {
  return { tmdbId, title, originalTitle: title, releaseDate, posterPath, genreIds: [18], voteCount };
}

export const fixtures: TmdbFilm[] = [
  film(900001, 'Le Phare de papier', '1998-05-06', poster('#1e3a8a'), 150),
  film(900002, 'Minuit à Valbrume', '2007-10-31', poster('#581c87'), 12000),
  film(900003, 'La Saison des horloges', '2019-02-13', null, 4500),
];
