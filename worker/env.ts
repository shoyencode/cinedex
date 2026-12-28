import type { AuthEnv } from './auth/env';

/** Everything the API reads from its configuration and the secrets of the dashboard. */
export type Env = AuthEnv & {
  /** Secret typed in the Cloudflare dashboard. Without it, film search is not configured. */
  TMDB_API_READ_TOKEN?: string;
  /** Mode "dev" only: "1" serves invented films instead of calling TMDB. */
  TMDB_FIXTURES?: string;
};
