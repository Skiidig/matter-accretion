import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';
const knownPorts = [4199, 5173, 5180, 5181];

function portIsListening(address, port) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: address, port });
    socket.setTimeout(1000, () => socket.destroy(new Error(`Could not inspect port ${port}.`)));
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', (error) => {
      if (['ECONNREFUSED', 'EADDRNOTAVAIL', 'ENETUNREACH'].includes(error.code)) resolve(false);
      else reject(error);
    });
  });
}

export async function startMatterServer({ mode = 'preview', accretion = false, signal, defer }) {
  const port = accretion ? 5184 : mode === 'dev' ? 5173 : 4199;
  const portsToCheck = [port];
  const existing = await Promise.all(portsToCheck.map(async (p) => {
    const listeners = await Promise.all([host, '::1'].map((address) => portIsListening(address, p)));
    return listeners.some(Boolean) ? p : null;
  }));
  const occupied = existing.filter((p) => p !== null);
  if (occupied.length) {
    throw new Error(`Loopback port(s) ${occupied.join(', ')} already in use. Close any previous MATTER server before starting a batch.`);
  }

  signal.throwIfAborted();
  const projectRoot = accretion ? join(root, 'prototype', 'accretion-lab') : root;
  const endpoint = { host, port, strictPort: true };
  if (mode === 'dev') {
    const server = await createServer({ root: projectRoot, server: endpoint });
    defer(() => server.close());
    await server.listen();
  } else {
    if (!existsSync(join(projectRoot, 'dist', 'index.html'))) {
      throw new Error(`Build the ${accretion ? 'accretion lab' : 'MATTER app'} before opening a preview.`);
    }
    const server = await preview({ root: projectRoot, preview: endpoint });
    defer(() => server.close());
  }
  signal.throwIfAborted();
  return `http://${host}:${port}/`;
}
