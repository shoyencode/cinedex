/** What sign-in needs from the configuration (cloudflare.config.ts) and the secrets of the dashboard. */
export type AuthEnv = {
  DB: D1Database;
  /** Passkey domain: the full host name, fixed per mode and never read from a request. */
  RP_ID: string;
  /** Addresses the interface is served from, separated by spaces. */
  ORIGINS: string;
  /** Secret typed in the Cloudflare dashboard. Without it, nobody can become the owner. */
  OWNER_CODE?: string;
  /** "1" where test accounts can be created: never in production. */
  TEST_ACCOUNTS?: string;
  /** Mode "dev" only. */
  DEV_INVITATION?: string;
  DEV_OWNER_INVITATION?: string;
};
