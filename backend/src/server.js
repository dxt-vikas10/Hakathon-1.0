import http from 'node:http';
import { createEnergyApi } from './energy/api.js';
import { createMaintenanceApi } from './maintenance/api.js';
import { AuthStore, AuthError } from './auth/store.js';
import { createAuthApi, allowedRole } from './auth/api.js';
import { createOptimizationApi } from './optimization/optimizationApi.js';
import { createDecisionApi } from './decisionIntelligence/api.js';
import { createRoutingApi } from './routing/api.js';
import { createUnifiedApi } from './unifiedIntelligence/api.js';
import {
    createSimulationApi
} from './digitalTwin/simulationApi.js';
import {
    getMLForecast,
    getMLMetrics,
    getMLHealth
} from './mlClient.js';
import { NETWORK_LINKS } from './seed.js';
import {
  VALID_FORECAST_RANGES,
  VALID_SCENARIOS,
  computeForecast,
  computeStatus,
  computeSummary,
  enrichStation,
  recommendRoutes,
  simulateComparison,
  validateStationPatch
} from './domain/network.js';

const MAX_BODY_BYTES = 1024 * 1024;

class HttpError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} message
   */
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Resolve CORS header value from configured origins.
 * @param {string} corsConfig
 * @param {string | undefined} requestOrigin
 */
function resolveCorsOrigin(corsConfig, requestOrigin) {
  if (!corsConfig || corsConfig === '*') return '*';
  const allowed = corsConfig.split(',').map((item) => item.trim()).filter(Boolean);
  if (requestOrigin && allowed.includes(requestOrigin)) {
    return requestOrigin;
  }
  return allowed[0] ?? '*';
}

/**
 * @param {http.ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} body
 * @param {Record<string, string>} corsHeaders
 */
function sendJson(res, statusCode, body, corsHeaders) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...corsHeaders
  });
  res.end(payload);
}

/**
 * Parse optional JSON request body.
 * @param {http.IncomingMessage} req
 */
async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Request body too large');
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON request body');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return body;
}

/**
 * Create the SwapNexus HTTP application with lifecycle controls.
 * @param {{ db: import('./db/database.js').SwapDatabase, config: ReturnType<import('./config.js').getConfig> }} deps
 */
  export function createApp({

    db,

    config,

    simulationApi = createSimulationApi(),
    authRequired = false,
    mlHealth,

    optimizationApi = createOptimizationApi(),

    decisionApi = createDecisionApi(),
    routingApi,
    unifiedApi = createUnifiedApi()

  }) {
  /** @type {NodeJS.Timeout | null} */
  const energyApi = createEnergyApi(db);
  const maintenanceApi = createMaintenanceApi(db);
  const routing = routingApi ?? createRoutingApi({
    getStations: () => maintenanceApi.routingStations?.() ?? db.listStations()
  });
  let tickTimer = null;
  let recoveryTimer = null;
  if (authRequired && !db.db) throw new Error('Session authentication requires a SQLite database');
  const auth = createAuthApi({store:db.db ? new AuthStore(db.db) : null,config:{...config,authRequired},db,mlHealth});

  const server = http.createServer(async (req, res) => {
    const credentialed = auth.origins.has(req.headers.origin);
    const corsOrigin = credentialed ? req.headers.origin : authRequired ? null : resolveCorsOrigin(config.corsOrigin, req.headers.origin);
    const corsHeaders = {
      ...(corsOrigin ? { 'Access-Control-Allow-Origin': corsOrigin } : {}),
      ...(credentialed ? { 'Access-Control-Allow-Credentials': 'true' } : {}),
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-SwapNexus-Request',
      Vary: 'Origin'
    };

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const method = req.method || 'GET';
      if (pathname.startsWith('/auth/')) {
        const result = await auth.handle(req,res,pathname,method,readJsonBody);
        return sendJson(res,result.status,result.data,corsHeaders);
      }
      if (authRequired && !['/health','/'].includes(pathname)) {
        const current=auth.user(req);
        if (!current) throw new AuthError(401,'Sign in required.');
        if (!allowedRole(current,method,pathname)) throw new AuthError(403,'Insufficient permissions.');
        auth.protectMutation(req,method);
      }
      if (pathname === '/maintenance' || pathname.startsWith('/maintenance/')) {
        const body = method === 'POST' || method === 'PATCH' ? await readJsonBody(req) : {};
        const result = maintenanceApi(method, pathname, body, auth.user(req) || {});
        if (result.allow) res.setHeader('Allow', result.allow);
        return sendJson(res, result.status, result.data, corsHeaders);
      }
      if (pathname === '/energy' || pathname.startsWith('/energy/')) {
        const body = method === 'POST' ? await readJsonBody(req) : {};
        const result = energyApi(method, pathname, body);
        if (result.allow) res.setHeader('Allow', result.allow);
        return sendJson(res, result.status, result.data, corsHeaders);
      }
      if (pathname === '/service-status' && method === 'GET') {
        if (!auth.user(req)) throw new AuthError(401,'Sign in required.');
        return sendJson(res,200,await auth.serviceStatus(),corsHeaders);
      }
      if (pathname === '/intelligence' || pathname.startsWith('/intelligence/')) {
        const body = method === 'POST' ? await readJsonBody(req) : {};
        const result = await unifiedApi(method, pathname, body);
        if (result.allow) res.setHeader('Allow', result.allow);
        return sendJson(res,result.status,result.data,corsHeaders);
      }
      if (pathname === '/routing' || pathname.startsWith('/routing/')) {
        const body = method === 'POST' ? await readJsonBody(req) : {};
        const result = await routing(method, pathname, body);
        if (result.allow) res.setHeader('Allow', result.allow);
        return sendJson(res, result.status, result.data, corsHeaders);
      }
      if (pathname === '/decisions' || pathname.startsWith('/decisions/')) {
        const body = pathname === '/decisions/review' && method === 'POST'
          ? await readJsonBody(req) : {};
        const result = await decisionApi(method, pathname, body);
        if (result.allow) res.setHeader('Allow', result.allow);
        return sendJson(res, result.status, result.data, corsHeaders);
      }

      if (pathname === '/optimization' || pathname.startsWith('/optimization/')) {
        const body = pathname === '/optimization/run' && method === 'POST'
          ? await readJsonBody(req) : {};
        const result = await optimizationApi(method, pathname, body);
        if (result.allow) res.setHeader('Allow', result.allow);
        return sendJson(res, result.status, result.data, corsHeaders);
      }

      // =============================// ADVANCED DIGITAL TWIN SIMULATION API
// =============================
if (
    pathname === '/simulation' ||
    pathname.startsWith('/simulation/')
) {

    const body =
        pathname === '/simulation/run' &&
        method === 'POST'

            ? await readJsonBody(req)

            : {};

    const result = await simulationApi(
        method,
        pathname,
        body
    );

    if (result.allow) {

        res.setHeader('Allow', result.allow);

    }

    return sendJson(
        res,
        result.status,
        result.data,
        corsHeaders
    );

}

      if (pathname === '/' && method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          service: 'swapnexus-backend',
          message: 'SwapNexus AI backend is running',
          endpoints: [
            'GET /health',
            'GET /maintenance/faults',
            'POST /maintenance/faults',
            'POST /maintenance/faults/:id/assess',
            'POST /maintenance/faults/:id/assign',
            'PATCH /maintenance/faults/:id',
            'POST /maintenance/faults/:id/verify',
            'POST /energy/plan',
            'GET /network',
            'GET /network/summary',
            'GET /stations',
            'GET /stations/:id',
            'PATCH /stations/:id',
            'POST /stations/:id/swap',
            'POST /stations/reset',
            'GET /alerts',
            'GET /forecast',
            'POST /simulate',
            'POST /optimization/run',
            'POST /decisions/review',
            'POST /intelligence/review',
            'POST /routing/recommendations',
            'POST /routing/alternatives',
            'POST /routing/reroute',
            'GET /routes',
            'GET /events',
            'GET /ml/health',
            'GET /ml/forecast',
            'GET /ml/metrics',
            'GET /simulation/health',
            'GET /simulation/stations',
            'GET /simulation/scenarios',
            'POST /simulation/run'
          ],
          timestamp: Date.now()
        }, corsHeaders);
      }

      if (pathname === '/health' && method === 'GET') {
        const stations = db.listStations();
        return sendJson(res, 200, {
          ok: true,
          service: 'swapnexus-backend',
          database: 'sqlite',
          autoTick: config.autoTick,
          stationsCount: stations.length,
          timestamp: Date.now()
        }, corsHeaders);
      }

      if (pathname === '/network' && method === 'GET') {
        return sendJson(res, 200, {
          timestamp: Date.now(),
          stations: db.listStations()
        }, corsHeaders);
      }

      if (pathname === '/network/summary' && method === 'GET') {
        const stations = db.listStations();
        return sendJson(res, 200, {
          timestamp: Date.now(),
          summary: computeSummary(stations),
          links: NETWORK_LINKS
        }, corsHeaders);
      }

      if (pathname === '/stations' && method === 'GET') {
        const statusFilter = url.searchParams.get('status');
        const zoneFilter = url.searchParams.get('zone');
        const queryFilter = (url.searchParams.get('q') || '').trim().toLowerCase();

        const stations = db.listStations()
          .map(enrichStation)
          .filter((s) => !statusFilter || statusFilter === 'All' || s.status === statusFilter)
          .filter((s) => !zoneFilter || zoneFilter === 'All' || s.zone.toLowerCase() === zoneFilter.toLowerCase())
          .filter((s) => !queryFilter || `${s.name} ${s.id} ${s.zone}`.toLowerCase().includes(queryFilter));

        return sendJson(res, 200, {
          timestamp: Date.now(),
          count: stations.length,
          stations
        }, corsHeaders);
      }

      if (pathname === '/stations/reset' && method === 'POST') {
        await readJsonBody(req);
        const stations = db.resetStations();
        return sendJson(res, 200, {
          timestamp: Date.now(),
          stations
        }, corsHeaders);
      }

      const swapMatch = pathname.match(/^\/stations\/([^/]+)\/swap$/);
      if (swapMatch && method === 'POST') {
        const stationId = decodeURIComponent(swapMatch[1]);
        const body = await readJsonBody(req);
        const count = body.count === undefined ? 1 : body.count;
        if (!Number.isInteger(count) || count < 1 || count > 50) {
          throw new HttpError(400, 'count must be an integer between 1 and 50');
        }

        const effective = maintenanceApi.routingStations?.().find(s => s.id === stationId);
        if (effective && !effective.online) {
          throw new HttpError(409, `Station ${stationId} is unavailable or under maintenance`);
        }
        const outcome = db.recordSwap(stationId, count);
        if (outcome.status === 'not_found') {
          throw new HttpError(404, `Station ${stationId} not found`);
        }
        if (outcome.status === 'offline') {
          throw new HttpError(409, `Station ${stationId} is offline`);
        }

        return sendJson(res, 200, {
          timestamp: Date.now(),
          served: outcome.served,
          unserved: outcome.unserved,
          station: enrichStation(outcome.station)
        }, corsHeaders);
      }

      const stationMatch = pathname.match(/^\/stations\/([^/]+)$/);
      if (stationMatch) {
        const stationId = decodeURIComponent(stationMatch[1]);

        if (method === 'GET') {
          const station = db.getStation(stationId);
          if (!station) {
            throw new HttpError(404, `Station ${stationId} not found`);
          }
          return sendJson(res, 200, enrichStation(station), corsHeaders);
        }

        if (method === 'PATCH') {
          // Read the entire body before reading station state. No await between read and write.
          const body = await readJsonBody(req);
          const existing = db.getStation(stationId);
          if (!existing) {
            throw new HttpError(404, `Station ${stationId} not found`);
          }
          const validated = validateStationPatch(existing, body);
          if (validated.error) {
            throw new HttpError(400, validated.error);
          }
          const updated = db.updateStation(stationId, validated.value);
          return sendJson(res, 200, enrichStation(updated), corsHeaders);
        }
      }

      if (pathname === '/alerts' && method === 'GET') {
        const alerts = db.listStations()
          .map(enrichStation)
          .filter((s) => s.status === 'At risk' || s.status === 'Offline');

        return sendJson(res, 200, {
          timestamp: Date.now(),
          count: alerts.length,
          alerts
        }, corsHeaders);
      }
            // =============================      // MACHINE LEARNING FORECAST API
      // =============================
      if (
        pathname === '/ml/forecast' &&
        method === 'GET'
      ) {

        const stationId = (
          url.searchParams.get('station_id') ||
          'S01'
        ).trim().toUpperCase();

        const minutes = Number(
          url.searchParams.get('minutes') || 60
        );

        if (![30, 60, 120].includes(minutes)) {

          return sendJson(res, 400, {
            error: 'Use 30, 60 or 120 minutes'
          }, corsHeaders);

        }

        try {

          const result = await getMLForecast(
            stationId,
            minutes
          );

          return sendJson(
            res,
            result.status,
            result.data,
            corsHeaders
          );

        } catch (error) {

          return sendJson(res, 503, {
            error: 'ML service unavailable'
          }, corsHeaders);

        }

      }


      // =============================      // ML MODEL PERFORMANCE API
      // =============================
      if (
        pathname === '/ml/metrics' &&
        method === 'GET'
      ) {

        try {

          const result = await getMLMetrics();

          return sendJson(
            res,
            result.status,
            result.data,
            corsHeaders
          );

        } catch (error) {

          return sendJson(res, 503, {
            error: 'Unable to retrieve ML metrics'
          }, corsHeaders);

        }

      }


      // =============================      // ML SERVICE HEALTH API
      // =============================
      if (
        pathname === '/ml/health' &&
        method === 'GET'
      ) {

        try {

          const result = await getMLHealth();

          return sendJson(
            res,
            result.status,
            result.data,
            corsHeaders
          );

        } catch (error) {

          return sendJson(res, 503, {
            status: 'unavailable',
            model_loaded: false
          }, corsHeaders);

        }

      }
      if (pathname === '/forecast' && method === 'GET') {
        const range = url.searchParams.get('range') || '60m';
        if (!VALID_FORECAST_RANGES.has(range)) {
          throw new HttpError(400, 'range must be one of: 30m, 60m, 120m');
        }
        const stations = db.listStations();
        return sendJson(res, 200, {
          timestamp: Date.now(),
          ...computeForecast(stations, range)
        }, corsHeaders);
      }

      if (pathname === '/simulate' && method === 'POST') {
        const body = await readJsonBody(req);
        const scenario = body.scenario;
        if (typeof scenario !== 'string' || !VALID_SCENARIOS.has(scenario)) {
          throw new HttpError(400, 'scenario must be one of: rush, outage, shortage');
        }

        const intensity = body.intensity === undefined ? 50 : body.intensity;
        if (!Number.isFinite(intensity) || intensity < 10 || intensity > 90) {
          throw new HttpError(400, 'intensity must be a number between 10 and 90');
        }

        const stations = db.listStations();
        const comparison = simulateComparison(stations, scenario, intensity);
        db.recordEvent('simulation_run', null, {
          scenario,
          intensity,
          reductionPercent: comparison.reductionPercent,
          transfers: comparison.after.transfers
        });

        return sendJson(res, 200, {
          timestamp: Date.now(),
          ...comparison
        }, corsHeaders);
      }

      if (pathname === '/routes' && method === 'GET') {
        const stations = db.listStations();
        const origin = url.searchParams.get('origin') || stations[0]?.id || 'S01';
        const rawMaxDist = url.searchParams.get('maxDistance');
        const maxDistance = rawMaxDist === null ? 8 : Number(rawMaxDist);

        if (!Number.isFinite(maxDistance) || maxDistance <= 0) {
          throw new HttpError(400, 'maxDistance must be a positive number');
        }

        const routes = recommendRoutes(stations, origin, maxDistance);
        if (!routes) {
          throw new HttpError(404, `Origin station ${origin} not found`);
        }

        return sendJson(res, 200, {
          timestamp: Date.now(),
          origin,
          maxDistance,
          count: routes.length,
          routes
        }, corsHeaders);
      }

      if (pathname === '/events' && method === 'GET') {
        const rawLimit = url.searchParams.get('limit');
        const limit = rawLimit === null ? 50 : Number.parseInt(rawLimit, 10);
        if (!Number.isInteger(limit) || limit < 1) {
          throw new HttpError(400, 'limit must be a positive integer');
        }

        return sendJson(res, 200, {
          timestamp: Date.now(),
          events: db.listEvents(limit)
        }, corsHeaders);
      }

      throw new HttpError(404, `Route not found: ${method} ${pathname}`);
    } catch (err) {
      if (err instanceof AuthError) {
        return sendJson(res, err.status, { error: err.message }, corsHeaders);
      }
      if (err instanceof HttpError) {
        return sendJson(res, err.statusCode, { error: err.message }, corsHeaders);
      }
      return sendJson(res, 500, { error: 'Internal server error' }, corsHeaders);
    }
  });

  async function start() {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.port, config.host, () => {
        server.off('error', reject);
        resolve();
      });
    });

    if (maintenanceApi.tick) {
      maintenanceApi.tick();
      recoveryTimer = setInterval(() => maintenanceApi.tick(), 15000);
      recoveryTimer.unref();
    }

    if (config.autoTick) {
      tickTimer = setInterval(() => {
        db.applyTick();
      }, config.simulationIntervalMs);
      tickTimer.unref();
    }

    const address = server.address();
    return {
      host: typeof address === 'object' && address ? address.address : config.host,
      port: typeof address === 'object' && address ? address.port : config.port
    };
  }

  async function stop() {
    if (recoveryTimer) {
      clearInterval(recoveryTimer);
      recoveryTimer = null;
    }
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  }

  return { server, start, stop, computeStatus };
}

