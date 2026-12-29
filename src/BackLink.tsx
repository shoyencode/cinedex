/** The round button that leads back, on the screens of a phone that have one. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <a className="back" href={href}>
      <span className="sr">{label}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="24"
        height="24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </a>
  );
}
