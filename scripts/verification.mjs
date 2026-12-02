import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { chromium } from 'playwright-core';
import { startMatterServer } from './matter-server.mjs';
import { withRenderLease } from './render-lease.mjs';

function browserLaunchOptions() {
  const brave = process.env.MATTER_BROWSER_PATH ?? join(
    homedir(), 'AppData', 'Local', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe',
  );
  if (process.env.MATTER_BROWSER_PATH && !existsSync(brave)) {
    throw new Error(`MATTER_BROWSER_PATH does not exist: ${brave}`);
  }
  return existsSync(brave) ? { executablePath: brave } : { channel: 'msedge' };
}

function oneTabBrowser(browser) {
  let creatingPage = false;
  let activePage = null;
  return {
    version: () => browser.version(),
    async newContext(options) {
      const context = await browser.newContext(options);
      context.setDefaultTimeout(30_000);
      context.setDefaultNavigationTimeout(30_000);
      return {
        close: () => context.close(),
        async newPage() {
          if (creatingPage || activePage) throw new Error('Close the current MATTER tab before opening another.');
          creatingPage = true;
          try {
            const page = await context.newPage();
            activePage = page;
            page.once('close', () => { activePage = null; });
            page.on('popup', (popup) => { void popup.close().catch(() => {}); });
            return page;
          } finally {
            creatingPage = false;
          }
        },
      };
    },
  };
}

async function runUntilAborted(signal, run) {
  signal.throwIfAborted();
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([run(), cancelled]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

export async function withVerification(run, { accretion = false, timeoutMs = 360_000 } = {}) {
  return withRenderLease(basename(process.argv[1] ?? 'verification'), async ({ signal, defer }) => {
    const baseUrl = await startMatterServer({ accretion, signal, defer });
    const launch = browserLaunchOptions();
    const owner = await chromium.launchServer({
      ...launch,
      host: '127.0.0.1',
      headless: true,
      timeout: 30_000,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      args: [
        '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
      ],
    });
    defer(async () => {
      try {
        await owner.close();
      } catch (error) {
        await owner.kill().catch((killError) => {
          throw new AggregateError([error, killError], 'Could not close the owned verification browser.');
        });
      }
    });
    signal.throwIfAborted();
    const browser = await chromium.connect(owner.wsEndpoint(), { timeout: 30_000 });
    const browserLabel = launch.executablePath ? basename(launch.executablePath) : launch.channel;
    const resources = { batchPid: process.pid, browserPid: owner.process().pid, preview: baseUrl };
    return runUntilAborted(signal, () => run({
      browser: oneTabBrowser(browser), baseUrl, browserLabel, resources, signal,
    }));
  }, { timeoutMs });
}
