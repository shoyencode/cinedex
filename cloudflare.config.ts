import { bindings, defineConfig, triggers } from 'cf/config';
import app from './app.json' with { type: 'json' };
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

// Three modes: "dev" on a computer and in CI, then "staging" and "production", two separate applications online.
export default defineConfig(({ mode }) => {
  const name = mode === 'production' ? app.name : `${app.name}-staging`;
  // Passkeys are bound to this host name: changing it locks every member out.
  const host = mode === 'dev' ? 'localhost' : `${name}.shoyencode.workers.dev`;
  // In dev: the ports of the preview (acceptance tests) and of the development server.
  const origins = mode === 'dev' ? 'http://localhost:4173 http://localhost:5173' : `https://${host}`;
  // Invitation links that work any number of times, and invented films instead of TMDB, to try the application
  // and test it. Never online.
  const devOnly =
    mode === 'dev'
      ? {
          DEV_INVITATION: bindings.text('dev-member'),
          DEV_OWNER_INVITATION: bindings.text('dev-owner'),
          TMDB_FIXTURES: bindings.text('1'),
        }
      : {};
  return {
    worker: {
      name,
      entrypoint,
      compatibilityDate: '2026-12-17',
      // No file can fetch the secrets by itself: only worker/index.ts receives them. The deployment adds it anyway.
      compatibilityFlags: ['disallow_importable_env'],
      assets: { notFoundHandling: 'single-page-application' },
      // No invocation logs: they would keep the IP address of members.
      observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
      // Every hour, keeps what comes from TMDB under 6 months, even after a large import. The free tier allows 5 such schedules per account.
      triggers: [triggers.scheduled({ schedule: '17 * * * *' })],
      // The first deployment creates the database, and every deployment applies the SQL files of migrations/.
      // The fixed id of dev is the one of scripts/db.sh. OWNER_CODE and
      // TMDB_API_READ_TOKEN are not declared: they are secrets of the dashboard.
      env: {
        DB: bindings.d1(mode === 'dev' ? { id: '00000000-0000-4000-8000-000000000000' } : { name: `${name}-db` }),
        RP_ID: bindings.text(host),
        ORIGINS: bindings.text(origins),
        ...(mode === 'production' ? {} : { TEST_ACCOUNTS: bindings.text('1') }),
        ...devOnly,
      },
    },
  };
});
