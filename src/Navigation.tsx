function Icon({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d={d} />
    </svg>
  );
}

const book = 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11';
const people = 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 4a4 4 0 0 1 0 7M19 15c2 1 3 3 3 6';
const stack = 'M8 3h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM3 7v12a2 2 0 0 0 2 2h9';
const person = 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6';

/** The way to the main screens: a bar at the bottom of a phone, the left column of a large screen. */
export function Navigation({ path }: { path: string }) {
  const current = (address: string) => (path === address ? 'page' : undefined);
  return (
    <header className="bar">
      <p className="brand">cinedex</p>
      <nav aria-label="Écrans">
        <a href="/diary" aria-current={current('/diary')}>
          <Icon d={book} />
          Journal
        </a>
        <a href="/search" className="add" aria-label="Ajouter un film" aria-current={current('/search')}>
          <Icon d="M12 5v14M5 12h14" />
          <span>Ajouter un film</span>
        </a>
        <a href="/cards" aria-current={current('/cards')}>
          <Icon d={stack} />
          Mes cartes
        </a>
        <a href="/members" aria-current={current('/members')}>
          <Icon d={people} />
          Membres
        </a>
        {/* On a phone, the round button of the diary and of the members leads there instead. */}
        <a href="/account" className="account-entry" aria-current={current('/account')}>
          <Icon d={person} />
          Mon compte
        </a>
      </nav>
    </header>
  );
}

/** The way to the account on a phone, whose bar has no room for it. */
export function AccountButton() {
  return (
    <a className="account-button" href="/account">
      <span className="sr">Mon compte</span>
      <Icon d={person} />
    </a>
  );
}
