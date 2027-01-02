export type Member = { id: string; name: string; role: 'owner' | 'member' };

export type Film = { id: number; title: string; year: number | null; poster: string | null };

/** A category of the form of a viewing, with its score in stars there. */
export type Score = { id: string; name: string; score: number | null; deleted: boolean };

/** A viewing of the diary. `rating` is in stars, from 0.5 to 5. */
export type Entry = {
  id: string;
  film: Film;
  watchedOn: string | null;
  rating: number | null;
  /** Only for one's own viewing: the note set by hand that category scores replace. */
  handRating?: number | null;
  review: string;
  /** Only for one's own review. */
  visibility?: Visibility;
  /** Only where there is a review to read: how many members gave it a heart. */
  hearts?: number;
  /** Only for the review of another member: whether one of them is the reader's. */
  hearted?: boolean;
  scores?: Score[];
};

/** Who reads a review: all the members, or the friends of its author. */
export type Visibility = 'members' | 'friends';

export const readBy = (visibility: Visibility) =>
  visibility === 'friends' ? 'Visible par vos amis' : 'Visible par tous les membres';

/** A refusal of the API, with its short word (see worker/auth/refused.ts). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'server');
  return data;
}

export function get<T>(path: string) {
  return call<T>(path);
}

export function post<T = unknown>(path: string, body: unknown = {}, signal?: AbortSignal) {
  const headers = { 'content-type': 'application/json' };
  return call<T>(path, { method: 'POST', headers, body: JSON.stringify(body), signal });
}

const sentences: Record<string, string> = {
  invitation: "Ce lien n'est plus valable. Demandez une nouvelle invitation.",
  name: 'Choisissez un nom de 1 à 40 caractères.',
  'name-characters': 'Ce nom contient un caractère non accepté, par exemple un emoji composé. Retirez-le et réessayez.',
  'name-taken': 'Ce nom est déjà pris. Choisissez-en un autre.',
  code: "Ce code n'est pas le bon. Vérifiez-le et réessayez.",
  'setup-done': 'Le compte propriétaire existe déjà. Connectez-vous avec votre clé d’accès.',
  'not-configured': "L'installation n'est pas configurée : le code propriétaire manque ou fait moins de 20 caractères.",
  query: 'Tapez un titre de 1 à 100 caractères.',
  'tmdb-not-configured':
    "La recherche n'est pas configurée : la clé TMDB manque. Prévenez la personne qui gère cinedex.",
  'tmdb-key': 'TMDB refuse la clé de cinedex. Prévenez la personne qui gère cinedex.',
  'tmdb-busy': 'TMDB reçoit trop de demandes. Attendez une minute et réessayez.',
  tmdb: 'TMDB ne répond pas. Réessayez dans un instant.',
  rating: 'Choisissez une note entre 0,5 et 5, par demi-étoile, ou laissez le champ vide.',
  date: 'Choisissez une date de visionnage qui ne soit pas dans le futur.',
  review: 'Votre critique dépasse 5000 caractères. Raccourcissez-la.',
  'film-unknown': "Ce film n'existe pas. Revenez à la recherche.",
  'entry-unknown': "Ce visionnage n'existe plus. Revenez à votre journal.",
  'category-name': 'Choisissez un nom de 1 à 40 caractères.',
  'category-exists': 'Une catégorie de ce nom existe déjà.',
  'category-genres': 'Choisissez au moins un genre.',
  'category-unknown': "Cette catégorie n'existe plus. Rechargez la page.",
  'category-closed': "Cette catégorie ne s'applique plus à ce film. Rechargez la page.",
  'member-unknown': "Ce membre n'existe pas.",
  recovery: "Ce lien n'est plus valable. Demandez un nouveau lien de récupération.",
  'last-passkey': 'Vous ne pouvez pas retirer votre dernière clé d’accès.',
  'passkey-unknown': 'Cette clé d’accès n’existe plus. Rechargez la page.',
  passkey: "La clé d'accès n'a pas été acceptée. Réessayez.",
  'owner-has-members': "Vous ne pouvez pas supprimer votre compte : il reste d'autres membres.",
};

/** Signed out, or signed in as someone else, in another tab: trying again cannot work, show what is true now. */
export function sessionIsStale(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

/** What to tell the person after a failed request. */
export function sentence(error: unknown) {
  return (error instanceof ApiError && sentences[error.code]) || 'Le serveur ne répond pas. Réessayez dans un instant.';
}
