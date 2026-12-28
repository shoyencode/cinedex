import { bindings, defineConfig } from 'cf/config';
import app from './app.json' with { type: 'json' };
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

// Three modes: "dev" on a computer and in CI, then "staging" and "production", two separate applications online.
export default defineConfig(({ mode }) => {
  const name = mode === 'production' ? app.name : `${app.name}-staging`;
  // Passkeys are bound to this host name: changing it locks every member out.
  const host = mode === 'dev' ? 'localhost' : `${name}.shoyencode.workers.dev`;
  // In dev: the ports of the preview (acceptance tests) and of the development server.
  const origins = mode === 'dev' ? 'http://localhost:4173 http://localhost:5173' : `https://${host}`;
  // Invitation links that work any number of times, to try the application and test it. Never online.
  const devInvitations =
    mode === 'dev'
      ? { DEV_INVITATION: bindings.text('dev-member'), DEV_OWNER_INVITATION: bindings.text('dev-owner') }
      : {};
  return {
    worker: {
      name,
      entrypoint,
      compatibilityDate: '2026-12-17',
      assets: { notFoundHandling: 'single-page-application' },
      // No invocation logs: they would keep the IP address of members.
      observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
      // The first deployment creates the database, and every deployment applies the SQL files of migrations/.
      // The fixed id of dev is the one of scripts/db.sh. OWNER_CODE is not declared: it is a secret of the dashboard.
      env: {
        DB: bindings.d1(mode === 'dev' ? { id: '00000000-0000-4000-8000-000000000000' } : { name: `${name}-db` }),
        RP_ID: bindings.text(host),
        ORIGINS: bindings.text(origins),
        ...devInvitations,
      },
    },
  };
});
