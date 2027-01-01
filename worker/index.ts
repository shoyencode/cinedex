import { respond } from './api';
import { deleteOldTests } from './data/accounts';
import type { Env } from './env';
import { keepFilms } from './films';

export default {
  fetch(request, env) {
    return respond(request, env);
  },
  // Every hour (cloudflare.config.ts).
  async scheduled(_controller, env) {
    await deleteOldTests(env.DB, Date.now());
    await keepFilms(env, Date.now());
  },
} satisfies ExportedHandler<Env>;
