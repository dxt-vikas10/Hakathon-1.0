import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SEED_STATIONS } from '../seed.js';
import { computeNextStationTick } from '../domain/network.js';

/**
 * SQLite data access layer for stations and operational event logs.
 */
export class SwapDatabase {
  /**
   * @param {string} dbPath
   */
  constructor(dbPath) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.#initSchema();
    this.#seedIfEmpty();
  }

  #initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS stations (
        seq INTEGER NOT NULL,
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        zone TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        charged INTEGER NOT NULL CHECK (charged >= 0),
        capacity INTEGER NOT NULL CHECK (capacity > 0),
        demand INTEGER NOT NULL CHECK (demand >= 0),
        queue INTEGER NOT NULL CHECK (queue >= 0),
        online INTEGER NOT NULL CHECK (online IN (0, 1)),
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        station_id TEXT,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);

    this.selectAllStmt = this.db.prepare(`
      SELECT id, name, zone, x, y, charged, capacity, demand, queue, online
      FROM stations
      ORDER BY seq ASC
    `);

    this.selectByIdStmt = this.db.prepare(`
      SELECT id, name, zone, x, y, charged, capacity, demand, queue, online
      FROM stations
      WHERE id = ?
    `);

    this.updateStationStmt = this.db.prepare(`
      UPDATE stations
      SET name = ?, zone = ?, x = ?, y = ?, charged = ?, capacity = ?, demand = ?, queue = ?, online = ?, updated_at = ?
      WHERE id = ?
    `);

    this.insertEventStmt = this.db.prepare(`
      INSERT INTO events (event_type, station_id, payload, created_at)
      VALUES (?, ?, ?, ?)
    `);

    this.listEventsStmt = this.db.prepare(`
      SELECT id, event_type, station_id, payload, created_at
      FROM events
      ORDER BY id DESC
      LIMIT ?
    `);
  }

  #seedIfEmpty() {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM stations').get();
    if (row.count === 0) {
      this.#insertSeedStations(Date.now());
    }
  }

  #insertSeedStations(now) {
    const insert = this.db.prepare(`
      INSERT INTO stations (seq, id, name, zone, x, y, charged, capacity, demand, queue, online, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    SEED_STATIONS.forEach((s, index) => {
      insert.run(index, s.id, s.name, s.zone, s.x, s.y, s.charged, s.capacity, s.demand, s.queue, s.online ? 1 : 0, now);
    });
  }

  /**
   * Convert SQLite row to API Station object.
   * @param {object} row
   */
  #mapRow(row) {
    return {
      id: row.id,
      name: row.name,
      zone: row.zone,
      x: row.x,
      y: row.y,
      charged: row.charged,
      capacity: row.capacity,
      demand: row.demand,
      queue: row.queue,
      online: Boolean(row.online)
    };
  }

  listStations() {
    return this.selectAllStmt.all().map((row) => this.#mapRow(row));
  }

  /**
   * @param {string} id
   */
  getStation(id) {
    const row = this.selectByIdStmt.get(id);
    return row ? this.#mapRow(row) : null;
  }

  /**
   * Persist validated station fields and log an update event.
   * @param {string} id
   * @param {object} next
   */
  updateStation(id, next) {
    const now = Date.now();
    this.updateStationStmt.run(
      next.name,
      next.zone,
      next.x,
      next.y,
      next.charged,
      next.capacity,
      next.demand,
      next.queue,
      next.online ? 1 : 0,
      now,
      id
    );
    this.recordEvent('station_updated', id, {
      charged: next.charged,
      capacity: next.capacity,
      demand: next.demand,
      queue: next.queue,
      online: next.online
    }, now);
    return this.getStation(id);
  }

  /**
   * Execute battery swap(s) at a station inside a transaction.
   * @param {string} id
   * @param {number} count
   */
  recordSwap(id, count = 1) {
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const station = this.getStation(id);
      if (!station) {
        this.db.exec('ROLLBACK');
        return { status: 'not_found' };
      }
      if (!station.online) {
        this.db.exec('ROLLBACK');
        return { status: 'offline', station };
      }

      const served = Math.min(station.charged, count);
      const unserved = count - served;
      const nextCharged = station.charged - served;
      const nextQueue = Math.max(0, station.queue - served + unserved);

      this.db.prepare(`
        UPDATE stations
        SET charged = ?, queue = ?, updated_at = ?
        WHERE id = ?
      `).run(nextCharged, nextQueue, now, id);

      const updated = this.getStation(id);
      this.recordEvent('battery_swap', id, { requested: count, served, unserved }, now);
      this.db.exec('COMMIT');
      return { status: 'ok', served, unserved, station: updated };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Reset all stations to the initial seed snapshot.
   */
  resetStations() {
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM stations');
      this.#insertSeedStations(now);
      this.recordEvent('network_reset', null, { count: SEED_STATIONS.length }, now);
      this.db.exec('COMMIT');
      return this.listStations();
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Apply one telemetry tick across all stations in SQLite.
   * @param {() => number} [rng]
   */
  applyTick(rng = Math.random) {
    const now = Date.now();
    const stations = this.listStations();
    const updateTick = this.db.prepare(`
      UPDATE stations
      SET charged = ?, queue = ?, updated_at = ?
      WHERE id = ?
    `);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const s of stations) {
        if (!s.online) continue;
        const next = computeNextStationTick(s, rng);
        updateTick.run(next.charged, next.queue, now, s.id);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return this.listStations();
  }

  /**
   * @param {string} eventType
   * @param {string|null} stationId
   * @param {object} payload
   * @param {number} [createdAt]
   */
  recordEvent(eventType, stationId, payload, createdAt = Date.now()) {
    this.insertEventStmt.run(eventType, stationId, JSON.stringify(payload), createdAt);
  }

  /**
   * @param {number} [limit]
   */
  listEvents(limit = 50) {
    const safeLimit = Math.max(1, Math.min(200, limit));
    return this.listEventsStmt.all(safeLimit).map((row) => ({
      id: row.id,
      type: row.event_type,
      stationId: row.station_id,
      payload: JSON.parse(row.payload),
      createdAt: row.created_at
    }));
  }

  close() {
    this.db.close();
  }
}
