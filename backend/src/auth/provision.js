import { getConfig, loadEnvFile } from '../config.js';
import { SwapDatabase } from '../db/database.js';
import { AuthStore } from './store.js';

loadEnvFile();
const [role, username, ...name] = process.argv.slice(2);
if (!['admin','operator'].includes(role) || !username || !name.length || !process.env.AUTH_ACCOUNT_PASSWORD) {
  console.error('Usage: set AUTH_ACCOUNT_PASSWORD privately; npm run provision-user -- admin username Display Name (or operator).');
  process.exitCode = 1;
} else {
  const db = new SwapDatabase(getConfig().dbPath);
  try {
    const user = await new AuthStore(db.db).createUser({ username, name:name.join(' '), password:process.env.AUTH_ACCOUNT_PASSWORD },role);
    console.log(`Created ${user.role} account: ${user.username}`);
  } catch(error) {
    console.error(error.message); process.exitCode=1;
  } finally { db.close(); }
}
