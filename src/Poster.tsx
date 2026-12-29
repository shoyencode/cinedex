/** The poster beside a title: it says nothing more than the title, so it has no alternative text. */
export function Poster({ address }: { address: string | null }) {
  if (!address) {
    return (
      <span className="poster" aria-hidden="true">
        Sans affiche
      </span>
    );
  }
  return <img className="poster" src={address} alt="" loading="lazy" width="342" height="513" />;
}
