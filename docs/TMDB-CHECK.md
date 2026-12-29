# Check that the TMDB key works

To do by hand on staging, after a deployment that changes film search, or after the key changes. It never shows the key.

1. Open <https://cinedex-staging.shoyencode.workers.dev> and sign in.
2. Open "Ajouter un film", check that posters show under "Films populaires du moment", then type the title of a well-known film.

| What the screen shows | What it means |
|---|---|
| Films with their posters | The key works. |
| "La recherche n'est pas configurée" | The secret `TMDB_API_READ_TOKEN` is missing on `cinedex-staging`. |
| "TMDB refuse la clé de cinedex" | The secret is there but wrong: copy the "API Read Access Token" again, not the "API Key". |
| "TMDB ne répond pas" or "trop de demandes" | TMDB is unreachable or busy: try again later. |

The secret is entered in the Cloudflare dashboard: Workers & Pages, `cinedex-staging`, Settings, Variables and Secrets, type **Secret**.
