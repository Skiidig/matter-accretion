import { once } from 'node:events';
import { startMatterServer } from './matter-server.mjs';
import { withRenderLease } from './render-lease.mjs';

const [mode, variant] = process.argv.slice(2);
if (mode !== 'dev' && mode !== 'preview') throw new Error('Expected dev or preview.');
const accretion = variant === 'accretion';

await withRenderLease(`${accretion ? 'accretion lab' : 'MATTER'} ${mode}`, async ({ signal, defer }) => {
  const baseUrl = await startMatterServer({ mode, accretion, signal, defer });
  console.log(`MATTER ${mode} · ${baseUrl}`);
  if (!signal.aborted) await once(signal, 'abort');
}).catch((error) => {
  if (!/^MATTER batch cancelled/.test(error.message)) throw error;
});
