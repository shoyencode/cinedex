import { useState } from 'react';
import { type Member, post, sentence } from './api';

const screens = [
  ['/diary', 'Journal'],
  ['/search', 'Rechercher'],
  ['/members', 'Membres'],
  ['/about', 'À propos'],
];

/** Who is signed in, and the way to every screen. */
export function Header({ member, path, onSignedOut }: { member: Member; path: string; onSignedOut: () => void }) {
  const [error, setError] = useState('');
  async function signOut() {
    setError('');
    try {
      await post('/api/auth/sign-out');
      onSignedOut();
    } catch (failure) {
      setError(sentence(failure));
    }
  }
  return (
    <header>
      <p>{member.name}</p>
      <button type="button" className="secondary" onClick={signOut}>
        Se déconnecter
      </button>
      <nav aria-label="Écrans">
        {screens.map(([address, name]) => (
          <a key={address} href={address} aria-current={path === address ? 'page' : undefined}>
            {name}
          </a>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
    </header>
  );
}
