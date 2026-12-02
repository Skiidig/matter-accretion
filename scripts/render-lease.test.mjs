import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { acquireRenderLease, inspectRenderLease, withRenderLease } from './render-lease.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });

async function repository(t) {
  const root = await mkdtemp(join(tmpdir(), 'matter-lease-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  git(root, 'init', '-q');
  return root;
}

test('one simultaneous acquisition wins and identifies its live owner', async (t) => {
  const cwd = await repository(t);
  const results = await Promise.allSettled(
    ['first', 'second'].map((task) => acquireRenderLease({ cwd, task })),
  );
  const owners = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
  try {
    assert.equal(owners.length, 1);
    assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'ELEASEHELD');
    assert.equal((await inspectRenderLease(cwd)).pid, process.pid);
  } finally {
    await Promise.all(owners.map((owner) => owner.release(owner.token)));
  }
});

test('release rejects another token and a stale token cannot release a new owner', async (t) => {
  const cwd = await repository(t);
  const first = await acquireRenderLease({ cwd, task: 'first' });
  try {
    await assert.rejects(first.release('unrelated-token'), /owner token/);
    assert.equal((await inspectRenderLease(cwd)).task, 'first');
  } finally {
    await first.release(first.token);
  }

  const second = await acquireRenderLease({ cwd, task: 'second' });
  try {
    await assert.rejects(second.release(first.token), /owner token/);
    assert.equal((await inspectRenderLease(cwd)).task, 'second');
  } finally {
    await second.release(second.token);
  }
});

test('the operating system releases a dead owner without a stale PID decision', async (t) => {
  const cwd = await repository(t);
  const moduleUrl = new URL('./render-lease.mjs', import.meta.url).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { acquireRenderLease } from ${JSON.stringify(moduleUrl)};
    await acquireRenderLease({ cwd: process.cwd(), task: 'child' });
    console.log('ready');
  `], { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  try {
    const firstEvent = await Promise.race([once(child.stdout, 'data'), exited]);
    assert.equal(String(firstEvent[0]).trim(), 'ready');
    assert.equal((await inspectRenderLease(cwd)).pid, child.pid);
    await assert.rejects(acquireRenderLease({ cwd, task: 'overlapping' }), { code: 'ELEASEHELD' });
  } finally {
    child.kill();
    await exited;
  }

  await withRenderLease('recovered', async () => {
    assert.equal((await inspectRenderLease(cwd)).pid, process.pid);
  }, { cwd });
});

test('an exception or a timed-out batch cleans owned resources before releasing', async (t) => {
  const cwd = await repository(t);
  const cleaned = [];
  await assert.rejects(withRenderLease('exception', async ({ defer }) => {
    defer(async () => {
      assert.equal((await inspectRenderLease(cwd)).task, 'exception');
      cleaned.push('exception');
    });
    throw new Error('test failure');
  }, { cwd }), /test failure/);
  assert.equal(await inspectRenderLease(cwd), null);

  await assert.rejects(withRenderLease('timeout', async ({ signal, defer }) => {
    defer(async () => {
      assert.equal((await inspectRenderLease(cwd)).task, 'timeout');
      cleaned.push('timeout');
    });
    await once(signal, 'abort');
    signal.throwIfAborted();
  }, { cwd, timeoutMs: 20 }), /timed out/);
  assert.deepEqual(cleaned, ['exception', 'timeout']);
  assert.equal(await inspectRenderLease(cwd), null);
});

test('linked worktrees use the same repository lease', async (t) => {
  const root = await repository(t);
  const linked = join(root, 'linked-worktree');
  git(root, '-c', 'user.name=MATTER test', '-c', 'user.email=test@example.invalid',
    'commit', '--allow-empty', '-qm', 'test checkpoint');
  git(root, 'worktree', 'add', '--detach', linked, 'HEAD');
  await withRenderLease('main worktree', async () => {
    assert.equal((await inspectRenderLease(linked)).task, 'main worktree');
    await assert.rejects(acquireRenderLease({ cwd: linked, task: 'other worktree' }), { code: 'ELEASEHELD' });
  }, { cwd: root });
  assert.equal(await inspectRenderLease(linked), null);
});

test('a launcher started from another repository locks the project that owns its script', async (t) => {
  const project = await repository(t);
  const elsewhere = await repository(t);
  const scripts = join(project, 'scripts');
  await mkdir(scripts);
  const modulePath = join(scripts, 'render-lease.mjs');
  await copyFile(new URL('./render-lease.mjs', import.meta.url), modulePath);
  await withRenderLease('project owner', async () => {
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      import { inspectRenderLease } from ${JSON.stringify(pathToFileURL(modulePath).href)};
      console.log((await inspectRenderLease()).task);
    `], { cwd: elsewhere, encoding: 'utf8' });
    assert.equal(stdout.trim(), 'project owner');
  }, { cwd: project });
});

test('sequential batches acquire new tokens and release the same address', async (t) => {
  const cwd = await repository(t);
  const tokens = new Set();
  for (let index = 0; index < 3; index += 1) {
    const owner = await acquireRenderLease({ cwd, task: `run ${index}` });
    tokens.add(owner.token);
    await owner.release(owner.token);
    await owner.release(owner.token);
    assert.equal(await inspectRenderLease(cwd), null);
  }
  assert.equal(tokens.size, 3);
});

test('handled cancellation cleans resources under the lease', async (t) => {
  const cwd = await repository(t);
  let cleaned = false;
  await assert.rejects(withRenderLease('cancelled', async ({ signal, defer }) => {
    defer(async () => { cleaned = (await inspectRenderLease(cwd)).task === 'cancelled'; });
    process.emit('SIGINT');
    signal.throwIfAborted();
  }, { cwd }), /cancelled \(SIGINT\)/);
  assert.equal(cleaned, true);
  assert.equal(await inspectRenderLease(cwd), null);
});

test('verification launchers and package servers enter through the lease', async () => {
  const scripts = new URL('./', import.meta.url);
  const files = (await readdir(scripts)).filter((name) => name.endsWith('.mjs'));
  const rawLaunchers = [];
  const rawBrowserLaunch = /\b(?:chromium|firefox|webkit)\.(?:launch\w*|connect\w*)\s*\(/;
  for (const file of files) {
    const source = await readFile(new URL(file, scripts), 'utf8');
    if (rawBrowserLaunch.test(source)) rawLaunchers.push(file);
  }
  assert.deepEqual(rawLaunchers, ['verification.mjs']);
  for (const manifest of ['../package.json']) {
    const { scripts: commands } = JSON.parse(await readFile(new URL(manifest, import.meta.url), 'utf8'));
    assert.match(commands.dev, /serve-matter\.mjs dev/);
    assert.match(commands.preview, /serve-matter\.mjs preview/);
  }
  for (const entry of ['verification.mjs', 'serve-matter.mjs']) {
    assert.match(await readFile(new URL(entry, scripts), 'utf8'), /withRenderLease\(/);
  }
});
