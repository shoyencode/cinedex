const spoken = (rating: number) => (rating ? `${rating.toLocaleString('fr-FR')} sur 5` : 'Sans note');

const star = 'm12 2 3 6.6 7 .8-5.2 4.8 1.4 7.1-6.2-3.6-6.2 3.6 1.4-7.1L2 9.4l7-.8z';

/** Five stars in half steps. A native range lies over them, for the keyboard, touch and screen readers. */
export function StarRating({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const step = (by: number) => onChange(Math.min(5, Math.max(0, value + by)));
  return (
    <div className="rating">
      <p className="rating-head">
        <span aria-hidden="true">
          Note <span className="muted">(facultative)</span>
        </span>
        <output>{spoken(value)}</output>
      </p>
      <div className="rating-row">
        <button type="button" className="round" aria-label="Baisser d'une demi-étoile" onClick={() => step(-0.5)}>
          −
        </button>
        <span className="star-input">
          <Stars value={value} />
          <input
            type="range"
            min={0}
            max={5}
            step={0.5}
            value={value}
            aria-label="Note"
            aria-valuetext={spoken(value)}
            onChange={(event) => onChange(Number(event.target.value))}
          />
        </span>
        <button type="button" className="round" aria-label="Monter d'une demi-étoile" onClick={() => step(0.5)}>
          +
        </button>
      </div>
    </div>
  );
}

function FiveStars() {
  return [1, 2, 3, 4, 5].map((number) => (
    <svg key={number} aria-hidden="true" viewBox="0 0 24 24">
      <path d={star} />
    </svg>
  ));
}

/** The stars of a note, hidden from screen readers: a text next to them says it. */
export function Stars({ value }: { value: number }) {
  return (
    <span className="stars" aria-hidden="true">
      <FiveStars />
      <span className="filled" style={{ width: `${value * 20}%` }}>
        <FiveStars />
      </span>
    </span>
  );
}
