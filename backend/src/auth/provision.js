import { getConfig, loadEnvFile } from '../config.js';
import { SwapDatabase } from '../db/database.js';
import { AuthStore } from './store.js';

loadEnvFile();
const [role, username, ...name] = process.argv.slice(2);
if (!['admin','operator','technician','partner'].includes(role) || !username || !name.length || !process.env.AUTH_ACCOUNT_PASSWORD) {
  console.error('Usage: set AUTH_ACCOUNT_PASSWORD privately; npm run provision-user -- admin username Display Name (or operator, technician, partner).');
  process.exitCode = 1;
} else {
  const db = new SwapDatabase(getConfig().dbPath);
  try {
    const store = new AuthStore(db.db);
    const technicianId = process.env.AUTH_TECHNICIAN_ID;
    const stationId = process.env.AUTH_STATION_ID;
    if (role === 'technician' && !['T01','T02','T03','T04'].includes(technicianId))
      throw new Error('Set AUTH_TECHNICIAN_ID to a roster ID (T01–T04).');
    if (role === 'partner' && !db.getStation(stationId || ''))
      throw new Error('Set AUTH_STATION_ID to a valid station ID.');
    const user = await store.createUser({ username, name:name.join(' '), password:process.env.AUTH_ACCOUNT_PASSWORD },role);
    if (role === 'technician' || role === 'partner')
      store.setRecoveryIdentity(user.id, role === 'technician' ? technicianId : null, role === 'partner' ? stationId : null);
    console.log(`Created ${user.role} account: ${user.username}`);
  } catch(error) {
    console.error(error.message); process.exitCode=1;
  } finally { db.close(); }
}
