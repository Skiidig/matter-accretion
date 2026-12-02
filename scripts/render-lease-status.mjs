import { inspectRenderLease } from './render-lease.mjs';

const owner = await inspectRenderLease();
console.log(owner ? `HELD ${JSON.stringify(owner)}` : 'FREE');
