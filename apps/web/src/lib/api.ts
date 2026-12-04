import { hc } from 'hono/client';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const api: any = hc('/', {
  init: { credentials: 'include' },
});
