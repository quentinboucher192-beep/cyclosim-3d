// At Cloudflare: DB is the D1 database (migrations/), OWNER_CODE a secret.
import { handle } from './app.js';

export default { fetch: (request, env) => handle(request, env) };
