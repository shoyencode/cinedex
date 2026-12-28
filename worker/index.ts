import { respond } from './api';
import type { AuthEnv } from './auth/env';

export default {
  fetch(request, env) {
    return respond(request, env);
  },
} satisfies ExportedHandler<AuthEnv>;
