import { useRef } from 'react';

const spoken = (rating: number) => (rating ? `${rating.toLocaleString('fr-FR')} sur 5` : 'Sans note');

const star = 'm12 2 3 6.6 7 .8-5.2 4.8 1.4 7.1-6.2-3.6-6.2 3.6 1.4-7.1L2 9.4l7-.8z';

/** The note of a point of the five stars, from 0 on their left to 1 on their right. */
const halfStarAt = (point: number) => Math.min(5, Math.max(0.5, Math.ceil(point * 10) / 2));

type Release = { clientX: number; currentTarget: { getBoundingClientRect: () => { left: number; width: number } } };

// A tap or a drag gives the half of the star under the finger (the range alone would be off by the width of its
// thumb), only after a press on the stars, of a finger or of the main button.
export const pointer = (pressed: { current: boolean }, onChange: (value: number) => void) => ({
  onPointerDown: ({ button }: { button: number }) => {
    pressed.current = button === 0;
  },
  onPointerCancel: () => {
    pressed.current = false;
  },
  onPointerUp: ({ clientX, currentTarget }: Release) => {
    if (!pressed.current) return;
    pressed.current = false;
    const { left, width } = currentTarget.getBoundingClientRect();
    onChange(halfStarAt((clientX - left) / width));
  },
});

type Props = {
  value: number;
  onChange: (value: number) => void;
  /** The name of a rating category; without it, the note of the viewing. */
  category?: string;
  deleted?: boolean;
};

/** Five stars in half steps. A native range lies over them, for the keyboard, touch and screen readers. */
export function StarRating({ value, onChange, category, deleted }: Props) {
  const pressed = useRef(false);
  const step = (by: number) => onChange(Math.min(5, Math.max(0, value + by)));
  const Box = category ? 'fieldset' : 'div';
  return (
    <Box className="rating">
      {category && <legend className="sr">{category}</legend>}
      <p className="rating-head">
        <span aria-hidden="true">
          {category ?? (
            <>
              Note <span className="muted">(facultative)</span>
            </>
          )}
        </span>
        <output>{spoken(value)}</output>
      </p>
      {deleted && <p className="muted">Catégorie supprimée</p>}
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
            aria-label={category ? `Catégorie ${category}` : 'Note'}
            aria-valuetext={spoken(value)}
            onChange={(event) => onChange(Number(event.target.value))}
            {...pointer(pressed, onChange)}
          />
        </span>
        <button type="button" className="round" aria-label="Monter d'une demi-étoile" onClick={() => step(0.5)}>
          +
        </button>
      </div>
    </Box>
  );
}

/** The note that the category scores give: in place of the stars set by hand, and as tall. */
export function Average({ value }: { value: number | null }) {
  return (
    <div className={value === null ? 'sr' : 'rating'}>
      <p className="rating-head">
        {value !== null && <span aria-hidden="true">Note</span>}
        <span role="status">{value === null ? '' : `Moyenne : ${value.toLocaleString('fr-FR')} / 5`}</span>
      </p>
      {value !== null && (
        <div className="average">
          <span className="star-input">
            <Stars value={value} />
          </span>
          <p className="muted">La moyenne de vos catégories remplace votre note.</p>
        </div>
      )}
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
