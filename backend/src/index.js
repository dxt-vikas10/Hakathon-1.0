import { getConfig, loadEnvFile } from './config.js';
import { SwapDatabase } from './db/database.js';
import { createApp } from './server.js';

loadEnvFile();
const config = getConfig();
const db = new SwapDatabase(config.dbPath);
const app = createApp({ db, config, authRequired: process.env.AUTH_REQUIRED !== 'false' || process.env.NODE_ENV === 'production' });

const bound = await app.start();
console.log(`SwapNexus backend listening on http://${bound.host}:${bound.port}`);
console.log(`SQLite database: ${config.dbPath}`);
console.log(`Auto telemetry tick: ${config.autoTick ? `enabled (${config.simulationIntervalMs}ms)` : 'disabled'}`);

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nReceived ${signal}, shutting down...`);
  await app.stop();
  db.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
