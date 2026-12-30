import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const options = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };
const digest = token => createHash('sha256').update(token).digest('hex');
const roles = new Set(['driver', 'operator', 'admin', 'technician', 'partner']);
const ttl = 8 * 60 * 60 * 1000;
const publicUser = row => ({ id: row.id, username: row.username, name: row.name, role: row.role });
export class AuthError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function validateCredentials(input, signup = false) {
  if (!input || typeof input.username !== 'string' || typeof input.password !== 'string') throw new AuthError(400, 'Username and password are required.');
  const username = input.username.trim().toLowerCase();
  if (!/^[a-z0-9_][a-z0-9_.-]{2,31}$/.test(username)) throw new AuthError(400, 'Choose a 3–32 character username using letters, numbers, dots, underscores or hyphens.');
  if (input.password.length < 12 || Buffer.byteLength(input.password) > 256) throw new AuthError(400, 'Password must have at least 12 characters and at most 256 bytes.');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (signup && (!name || name.length > 80)) throw new AuthError(400, 'Enter a display name of 1–80 characters.');
  return { username, password: input.password, name };
}

let inFlight = 0;
async function hashPassword(password, salt) {
  if (inFlight >= 2) throw new AuthError(429, 'Authentication is busy. Try again shortly.');
  inFlight++;
  try { return await derive(password, salt, 64, options); }
  finally { inFlight--; }
}
export class AuthStore {
  constructor(database, { now = Date.now } = {}) {
    this.db = database;
    this.now = now;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS auth_users (
        id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('driver','operator','admin','technician','partner')),
        salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires_at);
      CREATE TABLE IF NOT EXISTS recovery_identities (
        user_id TEXT PRIMARY KEY, technician_id TEXT, station_id TEXT
      );
    `);
    const schema = this.db.prepare("SELECT sql FROM sqlite_master WHERE name='auth_users'").get().sql;
    if (!schema.includes("'technician'")) {
      this.db.exec('PRAGMA foreign_keys=OFF');
      try { this.db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE auth_users_v2 (
          id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('driver','operator','admin','technician','partner')),
          salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL
        );
        INSERT INTO auth_users_v2 SELECT * FROM auth_users;
        DROP TABLE auth_users;
        ALTER TABLE auth_users_v2 RENAME TO auth_users;
        COMMIT;
      `); } catch (error) {
        try { this.db.exec('ROLLBACK'); } catch {}
        throw error;
      } finally { this.db.exec('PRAGMA foreign_keys=ON'); }
    }
  }
  scopedUser(row) {
    const user = publicUser(row);
    if (['technician','partner'].includes(user.role)) {
      const scope = this.db.prepare('SELECT technician_id,station_id FROM recovery_identities WHERE user_id=?').get(user.id);
      user.technicianId = scope?.technician_id || null;
      user.stationId = scope?.station_id || null;
    }
    return user;
  }
  setRecoveryIdentity(userId, technicianId, stationId) {
    this.db.prepare('INSERT INTO recovery_identities VALUES (?,?,?)').run(userId, technicianId || null, stationId || null);
  }
  async createUser(input, role = 'driver') {
    if (!roles.has(role)) throw new AuthError(400, 'Invalid role.');
    const {username,password,name} = validateCredentials(input,true);
    const salt = randomBytes(16);
    const passwordHash = await hashPassword(password,salt);
    const id = randomBytes(16).toString('hex');
    try {
      this.db.prepare('INSERT INTO auth_users (id,username,name,role,salt,password_hash,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(id,username,name,role,salt.toString('hex'),passwordHash.toString('hex'),this.now());
    } catch (error) {
      if (this.db.prepare('SELECT 1 FROM auth_users WHERE username = ?').get(username)) throw new AuthError(409,'Username is unavailable.');
      throw error;
    }
    return {id,username,name,role};
  }
  async verify(input) {
    const {username,password} = validateCredentials(input);
    const row = this.db.prepare('SELECT * FROM auth_users WHERE username = ?').get(username);
    const actual = await hashPassword(password, row ? Buffer.from(row.salt,'hex') : Buffer.alloc(16));
    const expected = row ? Buffer.from(row.password_hash,'hex') : Buffer.alloc(64);
    if (!timingSafeEqual(actual,expected) || !row) throw new AuthError(401,'Invalid username or password.');
    return this.scopedUser(row);
  }
  createSession(userId) {
    this.db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(this.now());
    const token = randomBytes(32).toString('hex');
    this.db.prepare('INSERT INTO auth_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(digest(token),userId,this.now()+ttl);
    return token;
  }
  getUser(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const row = this.db.prepare('SELECT u.id,u.username,u.name,u.role FROM auth_users u JOIN auth_sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>?').get(digest(token),this.now());
    return row ? this.scopedUser(row) : null;
  }
  revoke(token) {
    if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) this.db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(digest(token));
  }
}
export const sessionSeconds = ttl / 1000;
