import { expect, test } from 'vitest';
import config from '../cloudflare.config';

test.each(['staging', 'production'])('%s has no dev invitation and no invented films', async (mode) => {
  const settings = JSON.stringify(await (config as unknown as (context: { mode: string }) => unknown)({ mode }));
  expect(settings).toContain('RP_ID');
  expect(settings).not.toMatch(/DEV_|dev-member|dev-owner|localhost|TMDB/);
});
