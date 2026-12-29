import { expect, test, vi } from 'vitest';
import { pointer } from './StarRating';

test('a release over the stars sets the note only after a press of the main button on them', () => {
  const set = vi.fn();
  const stars = pointer({ current: false }, set);
  const release = { clientX: 70, currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 100 }) } };
  stars.onPointerUp(release);
  stars.onPointerDown({ button: 2 });
  stars.onPointerUp(release);
  expect(set).not.toHaveBeenCalled();
  stars.onPointerDown({ button: 0 });
  stars.onPointerUp(release);
  expect(set).toHaveBeenCalledExactlyOnceWith(3.5);
});
