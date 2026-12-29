/** The loading and failed states of a screen. */
export function Loading({ error, retry }: { error?: string; retry: () => void }) {
  if (!error) return <p role="status">Chargement…</p>;
  return (
    <div role="alert">
      <p>{error}</p>
      <button type="button" onClick={retry}>
        Réessayer
      </button>
    </div>
  );
}
