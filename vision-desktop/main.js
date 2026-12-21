'use strict';

/**
 * Vision desktop shell — step 1: prove the packaging path.
 *
 * This shell owns the window and the process lifecycle only. The UI it shows is
 * the stock AnythingLLM frontend; the Vision interface replaces it in a later
 * step. The AnythingLLM server and collector run as child processes on
 * loopback, using Electron's own Node (ELECTRON_RUN_AS_NODE) so no separate
 * Node install is required on the user's machine.
 */

const { app, BrowserWindow, shell, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const isDev = !app.isPackaged;
const children = [];
let mainWindow = null;

/* ------------------------------------------------------------------ paths */

function appRoot() {
  // Packaged: resources/app is the shell, resources/server etc. sit beside it.
  return app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
}

function serverDir() {
  return path.join(appRoot(), 'server');
}

function collectorDir() {
  return path.join(appRoot(), 'collector');
}

function dataDir() {
  const dir = path.join(app.getPath('appData'), 'Vision');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function log(...args) {
  const line = `${new Date().toISOString()} ${args.join(' ')}`;
  console.log(line);
  try {
    fs.appendFileSync(path.join(dataDir(), 'logs', 'shell.log'), `${line}\n`);
  } catch {}
}

/* --------------------------------------------------------------- processes */

function freePort(preferred) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(freePort(0)));
    server.listen(preferred, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function waitFor(url, timeoutMs = 120000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, { timeout: 3000 }, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) return resolve(true);
        retry();
      });
      req.on('error', retry);
      req.on('timeout', () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - started > timeoutMs) return reject(new Error(`Timed out waiting for ${url}`));
      setTimeout(attempt, 700);
    };
    attempt();
  });
}

function writeServerEnv(serverPort, collectorPort) {
  const envPath = path.join(serverDir(), '.env');
  if (fs.existsSync(envPath)) return;
  const secret = () => crypto.randomBytes(24).toString('hex');
  const body = [
    `SERVER_PORT=${serverPort}`,
    `STORAGE_DIR=${path.join(dataDir(), 'storage')}`,
    `JWT_SECRET="${secret()}"`,
    `SIG_KEY="${secret()}"`,
    `SIG_SALT="${secret()}"`,
    `COLLECTOR_PORT=${collectorPort}`,
    `NODE_ENV=production`
  ].join('\n');
  fs.writeFileSync(envPath, `${body}\n`, 'utf8');
}

// The backend is a Node program. Running it on Electron's own Node works, but
// native modules (better-sqlite3, lancedb, onnx) are compiled against a
// specific ABI, so the shell prefers a real Node runtime shipped in
// resources/vendor/node.exe and falls back to Electron-as-Node.
function nodeRuntime() {
  if (app.isPackaged) {
    const bundled = path.join(process.resourcesPath, 'vendor', 'node.exe');
    if (fs.existsSync(bundled)) return { exec: bundled, env: {} };
  }
  return { exec: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

function startChild(name, dir, entry, env) {
  const runtime = nodeRuntime();
  const child = spawn(runtime.exec, [entry], {
    cwd: dir,
    env: {
      ...process.env,
      ...runtime.env,
      NODE_ENV: 'production',
      ...env
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });

  child.stdout.on('data', (d) => log(`[${name}]`, d.toString().trim()));
  child.stderr.on('data', (d) => log(`[${name}:err]`, d.toString().trim()));
  child.on('exit', (code, signal) => log(`[${name}] exited`, String(code), String(signal || '')));
  children.push(child);
  return child;
}

function stopChildren() {
  for (const child of children) {
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
      } else {
        child.kill('SIGTERM');
      }
    } catch {}
  }
}

/* ------------------------------------------------------------------ window */

async function boot() {
  fs.mkdirSync(path.join(dataDir(), 'logs'), { recursive: true });

  const serverPort = await freePort(3001);
  const collectorPort = await freePort(8888);
  writeServerEnv(serverPort, collectorPort);

  log('backend runtime:', nodeRuntime().exec);
  log('starting collector on', collectorPort);
  startChild('collector', collectorDir(), path.join(collectorDir(), 'index.js'), {
    STORAGE_DIR: path.join(dataDir(), 'collector-storage'),
    COLLECTOR_PORT: String(collectorPort)
  });

  log('starting server on', serverPort);
  startChild('server', serverDir(), path.join(serverDir(), 'index.js'), {
    SERVER_PORT: String(serverPort),
    STORAGE_DIR: path.join(dataDir(), 'storage'),
    COLLECTOR_PORT: String(collectorPort)
  });

  const url = `http://127.0.0.1:${serverPort}`;
  try {
    await waitFor(`${url}/api/ping`);
  } catch (err) {
    log('server did not come up:', err.message);
    dialog.showErrorBox(
      'Vision could not start',
      `The local AI server did not answer.\n\nLogs: ${path.join(dataDir(), 'logs', 'shell.log')}\n\n${err.message}`
    );
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0e17',
    title: 'Vision',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadURL(url);
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target);
    return { action: 'deny' };
  });
}

/* -------------------------------------------------------------- lifecycle */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(boot).catch((err) => {
    dialog.showErrorBox('Vision failed to start', String(err && err.stack ? err.stack : err));
    app.quit();
  });

  app.on('before-quit', stopChildren);
  app.on('window-all-closed', () => {
    stopChildren();
    app.quit();
  });
  process.on('exit', stopChildren);
}
