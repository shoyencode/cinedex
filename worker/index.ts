import { respond } from './api';
import type { Env } from './env';
import { keepFilms } from './films';

export default {
  fetch(request, env) {
    return respond(request, env);
  },
  // Once a day (cloudflare.config.ts).
  async scheduled(_controller, env) {
    await keepFilms(env, Date.now());
  },
} satisfies ExportedHandler<Env>;
