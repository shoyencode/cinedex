import { respond } from './api';
import type { Env } from './env';

export default {
  fetch(request, env) {
    return respond(request, env);
  },
} satisfies ExportedHandler<Env>;
