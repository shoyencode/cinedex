/** The way to the main screens: a bar at the bottom of a phone, the left column of a large screen. */
export function Navigation({ path }: { path: string }) {
  const current = (address: string) => (path === address ? 'page' : undefined);
  return (
    <header className="bar">
      <p className="brand">cinedex</p>
      <nav aria-label="Écrans">
        <a href="/diary" aria-current={current('/diary')}>
          Journal
        </a>
        <a href="/search" className="add" aria-label="Ajouter un film" aria-current={current('/search')}>
          <span aria-hidden="true">+</span>
          <span>Ajouter un film</span>
        </a>
        <a href="/members" aria-current={current('/members')}>
          Membres
        </a>
      </nav>
    </header>
  );
}

/** Jumps to the account, which sits at the bottom of the diary on a phone. */
export function AccountButton({ path }: { path: string }) {
  return (
    <a className="account-button" href={path === '/diary' ? '#account' : '/diary#account'}>
      <span className="sr">Mon compte</span>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" />
      </svg>
    </a>
  );
}
