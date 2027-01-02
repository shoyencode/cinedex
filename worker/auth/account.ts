// A member's right to their data: take a copy of it, or erase it. Both only ever concern who is signed in.
import { deleteMember, memberRows } from '../data/account';
import type { Member } from '../data/accounts';
import { genres } from '../genres';
import { Refused } from './refused';

const date = (time: number | null) => (time === null ? null : new Date(time).toISOString());

/** What the member downloads. Public passkey data only, and nothing that would let somebody sign in. */
export async function exportAccount(db: D1Database, memberId: string) {
  const rows = await memberRows(db, memberId);
  const {
    profile,
    passkeys,
    sessions,
    links,
    diary,
    categories,
    scores,
    watchlist,
    friends,
    filmsKeptForFriends,
    heartsGiven,
  } = rows;
  const requests = friends.filter((friend) => friend.acceptedAt === null);
  const asked = ({ name, askedAt }: (typeof friends)[number]) => ({ name, askedAt: date(askedAt) });
  return {
    profile: profile && { ...profile, createdAt: date(profile.createdAt) },
    passkeys: passkeys.map((passkey) => ({ ...passkey, createdAt: date(passkey.createdAt) })),
    sessions: sessions.map((session) => ({ expiresAt: date(session.expiresAt) })),
    invitationAndRecoveryLinks: links.map((link) => ({
      kind: link.kind,
      madeByYou: !!link.madeByYou,
      expiresAt: date(link.expiresAt),
      usedAt: date(link.usedAt),
    })),
    ratingCategories: categories.map(({ name, genreIds, createdAt, deletedAt }) => ({
      name,
      genres: genreIds && genres.filter((genre) => JSON.parse(genreIds).includes(genre.id)).map((genre) => genre.name),
      createdAt: date(createdAt),
      deletedAt: date(deletedAt),
    })),
    friends: friends
      .filter((friend) => friend.acceptedAt !== null)
      .map(({ name, acceptedAt }) => ({ name, since: date(acceptedAt) })),
    friendRequestsSent: requests.filter((request) => request.askedByYou).map(asked),
    friendRequestsReceived: requests.filter((request) => !request.askedByYou).map(asked),
    filmsKeptForFriends,
    heartsGiven,
    filmsToSee: watchlist.map((film) => ({ ...film, addedAt: date(film.addedAt) })),
    diary: diary.map(({ entryId, handRating, ...entry }) => ({
      ...entry,
      categoryScores: scores
        .filter((score) => score.entryId === entryId)
        .map(({ category, score }) => ({ category, score: score / 2 })),
      rating: entry.rating === null ? null : entry.rating / 2,
      // Kept while category scores replace it.
      ratingSetByHand: handRating === null ? null : handRating / 2,
      createdAt: date(entry.createdAt),
      reviewUpdatedAt: date(entry.reviewUpdatedAt),
    })),
  };
}

/**
 * Deletes the signed-in member. The request names the account the page was showing: if another tab has since
 * signed in someone else, that other account is left alone.
 */
export async function deleteAccount(db: D1Database, member: Member, body: Record<string, unknown>) {
  if (body.memberId !== member.id) throw new Refused(403, 'other-account');
  if (!(await deleteMember(db, member.id))) throw new Refused(409, 'owner-has-members');
}
