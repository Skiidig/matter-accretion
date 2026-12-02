import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

function leaseEndpoint(cwd) {
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd, encoding: 'utf8', windowsHide: true,
  }).trim();
  const path = realpathSync.native(resolve(cwd, common));
  const name = process.platform === 'win32' ? path.toLowerCase() : path;
  const hash = createHash('sha256').update(name).digest('hex');
  const address = process.platform === 'win32'
    ? { path: `\\\\.\\pipe\\matter-render-${hash}` }
    : { host: '127.0.0.1', port: 20000 + Number.parseInt(hash.slice(0, 8), 16) % 20000 };
  return { address, hash };
}

function readOwner({ address, hash }) {
  return new Promise((resolveOwner, reject) => {
    const socket = createConnection(address);
    let message = '';
    socket.setEncoding('utf8');
    socket.setTimeout(1000, () => socket.destroy(new Error('MATTER render lease owner did not respond.')));
    socket.on('error', (error) => {
      if (error.code === 'ENOENT' || error.code === 'ECONNREFUSED') resolveOwner(null);
      else reject(error);
    });
    socket.on('data', (chunk) => {
      message += chunk;
      if (message.length > 4096) socket.destroy(new Error('Invalid MATTER render lease response.'));
    });
    socket.once('end', () => {
      try {
        const owner = JSON.parse(message);
        if (owner.repository !== hash || !Number.isSafeInteger(owner.pid)) {
          throw new Error('The lease endpoint belongs to another process.');
        }
        resolveOwner(owner);
      } catch (error) {
        reject(error);
      }
    });
  });
}

export function inspectRenderLease(cwd = projectRoot) {
  return readOwner(leaseEndpoint(cwd));
}

export async function acquireRenderLease({ cwd = projectRoot, task }) {
  const endpoint = leaseEndpoint(cwd);
  const token = randomUUID();
  const owner = {
    repository: endpoint.hash,
    pid: process.pid,
    startedAt: new Date().toISOString(),
    task: String(task).slice(0, 200),
  };
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    socket.setTimeout(1000, () => socket.destroy());
    socket.end(JSON.stringify(owner), () => socket.destroy());
  });

  // The kernel owns the lock. A dead process cannot leave a stale PID/file to
  // unlink, and two worktrees resolve the same Git common directory.
  try {
    await new Promise((listening, reject) => {
      server.once('error', reject);
      server.listen({ ...endpoint.address, exclusive: true }, () => {
        server.removeListener('error', reject);
        listening();
      });
    });
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const active = await readOwner(endpoint).catch(() => null);
    const detail = active ? `by PID ${active.pid} (${active.task})` : 'by another listener';
    const conflict = new Error(`MATTER render lease held ${detail}.`, { cause: error });
    conflict.code = 'ELEASEHELD';
    throw conflict;
  }

  let closing;
  return {
    token,
    async release(candidate) {
      if (candidate !== token) throw new Error('Cannot release MATTER render lease without its owner token.');
      closing ??= new Promise((closed, reject) => {
        server.close((error) => error ? reject(error) : closed());
      });
      await closing;
    },
  };
}

export async function withRenderLease(task, run, { cwd = projectRoot, timeoutMs } = {}) {
  const lease = await acquireRenderLease({ cwd, task });
  const controller = new AbortController();
  const { signal } = controller;
  const cleanup = [];
  const listeners = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((name) => {
    const listener = () => controller.abort(new Error(`MATTER batch cancelled (${name}).`));
    process.on(name, listener);
    return [name, listener];
  });
  const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
    controller.abort(new Error(`MATTER batch timed out after ${timeoutMs} ms.`));
  }, timeoutMs);

  const errors = [];
  let result;
  try {
    result = await run({ signal, defer: (dispose) => cleanup.push(dispose) });
    signal.throwIfAborted();
  } catch (error) {
    errors.push(error);
  } finally {
    clearTimeout(timer);
    for (const dispose of cleanup.reverse()) {
      try { await dispose(); } catch (error) { errors.push(error); }
    }
    try { await lease.release(lease.token); } catch (error) { errors.push(error); }
    for (const [name, listener] of listeners) process.removeListener(name, listener);
  }

  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, 'MATTER batch or cleanup failed.');
  return result;
}
