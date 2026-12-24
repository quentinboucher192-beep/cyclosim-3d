// The server of the group at Cloudflare. See LISEZMOI.md
import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './src/index.js' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'cyclosim-amis',
    compatibilityDate: '2026-12-24',
    entrypoint,
    observability: { enabled: true, redactQueryString: true, logs: { enabled: true, invocationLogs: false }, traces: { enabled: true } },
    env: {
      DB: bindings.d1({ name: 'cyclosim-amis' }),
      OWNER_CODE: bindings.secret(),
    },
  },
});
