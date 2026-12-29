const spoken = (rating: number) => (rating ? `${rating.toLocaleString('fr-FR')} sur 5` : 'Sans note');

/** Five stars in half steps. A native range lies over them, for the keyboard, touch and screen readers. */
export function StarRating({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const step = (by: number) => onChange(Math.min(5, Math.max(0, value + by)));
  return (
    <div className="rating">
      <span aria-hidden="true">Note (facultative)</span>
      <div className="rating-row">
        <button type="button" className="round" aria-label="Baisser d'une demi-étoile" onClick={() => step(-0.5)}>
          −
        </button>
        <span className="stars">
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
      <output>{spoken(value)}</output>
    </div>
  );
}

/** The stars of a note, hidden from screen readers: a text next to them says it. */
export function Stars({ value }: { value: number }) {
  return (
    <span className="star-picture" aria-hidden="true">
      <span style={{ width: `${value * 20}%` }}>★★★★★</span>
      ★★★★★
    </span>
  );
}
