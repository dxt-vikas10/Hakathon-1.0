import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(__dirname, '..');

/**
 * Load key=value pairs from a local .env file without overriding existing env vars.
 * @param {string} [envPath]
 */
export function loadEnvFile(envPath = path.join(BACKEND_ROOT, '.env')) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

/**
 * Build runtime configuration from environment variables.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function getConfig(env = process.env) {
  const port = Number.parseInt(env.PORT ?? '8000', 10);
  const intervalMs = Number.parseInt(env.SIMULATION_INTERVAL_MS ?? '4000', 10);
  const rawDbPath = env.DB_PATH ?? './data/swapnexus.db';
  const dbPath = rawDbPath === ':memory:'
    ? ':memory:'
    : path.isAbsolute(rawDbPath)
      ? rawDbPath
      : path.resolve(BACKEND_ROOT, rawDbPath);

  return {
    host: env.HOST || '127.0.0.1',
    port: Number.isFinite(port) && port >= 0 ? port : 8000,
    corsOrigin: env.CORS_ORIGIN || '*',
    authAllowedOrigins: env.AUTH_ALLOWED_ORIGINS,
    authSecureCookie: env.NODE_ENV === 'production' || env.AUTH_SECURE_COOKIE === 'true',
    dbPath,
    autoTick: (env.AUTO_TICK ?? 'true').toLowerCase() !== 'false',
    simulationIntervalMs: Number.isFinite(intervalMs) && intervalMs >= 250 ? intervalMs : 4000
  };
}
