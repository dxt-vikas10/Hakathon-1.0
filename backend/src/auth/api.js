import { AuthError, sessionSeconds } from './store.js';
import { getMLHealth } from '../mlClient.js';
export const defaultOrigins = ['http://127.0.0.1:5173','http://localhost:5173','http://127.0.0.1:4173','http://localhost:4173'];
export function authOrigins(config) {
  return new Set((config.authAllowedOrigins ?? defaultOrigins.join(',')).split(',').map(s=>s.trim()).filter(Boolean));
}
const mutating = method => !['GET','HEAD','OPTIONS'].includes(method);
export function allowedRole(user, method, path) {
  if (user.role === 'admin') return true;
  if (user.role === 'technician') return Boolean(user.technicianId) && (
    (method === 'GET' && path === '/maintenance/technician/tasks') ||
    (method === 'POST' && /^\/maintenance\/faults\/\d+\/acknowledge$/.test(path)) ||
    (method === 'PATCH' && /^\/maintenance\/faults\/\d+$/.test(path))
  );
  if (user.role === 'partner') return Boolean(user.stationId) && (
    (method === 'GET' && path === '/maintenance/partner/cases') ||
    (method === 'POST' && path === '/maintenance/faults') ||
    (method === 'POST' && /^\/maintenance\/faults\/\d+\/checks$/.test(path))
  );
  if (user.role === 'driver' && method === 'POST' && ['/maintenance/advisories/ack','/maintenance/driver-recommendations'].includes(path)) return true;
  if (user.role === 'operator' && (
    (method === 'GET' && path === '/maintenance/operations') ||
    (method === 'PATCH' && /^\/maintenance\/technicians\/[A-Z0-9]+\/availability$/.test(path)) ||
    (method === 'POST' && path === '/maintenance/simulator/events') ||
    (method === 'POST' && path === '/maintenance/driver-recommendations')
  )) return true;
  if (method === 'GET' && path === '/maintenance/availability' &&
      ['driver','operator'].includes(user.role)) return true;
  if (['driver','operator'].includes(user.role) && method === 'POST' &&
      ['/routing/recommendations','/routing/alternatives','/routing/reroute'].includes(path)) return true;
  if (user.role === 'operator') {
    if (path === '/maintenance/faults' && ['GET','POST'].includes(method)) return true;
    if (/^\/maintenance\/faults\/\d+$/.test(path) && ['GET','PATCH'].includes(method)) return true;
    if (/^\/maintenance\/faults\/\d+\/(assess|checks|assign)$/.test(path) && method === 'POST') return true;
    if (method === 'GET') return ['/network','/network/summary','/stations','/routes','/alerts','/service-status','/events','/forecast','/ml/health','/ml/forecast','/ml/metrics','/simulation/health','/simulation/stations','/simulation/scenarios'].includes(path) || /^\/stations\/[^/]+$/.test(path);
    if (method === 'PATCH') return /^\/stations\/[^/]+$/.test(path) && path !== '/stations/reset';
    return method === 'POST' && (['/energy/plan','/simulate','/simulation/run','/optimization/run','/decisions/review','/intelligence/review'].includes(path) || /^\/stations\/[^/]+\/swap$/.test(path));
  }
  return method === 'GET' && (['/network','/network/summary','/stations','/routes','/alerts','/service-status'].includes(path) || /^\/stations\/[^/]+$/.test(path));
}
export function createAuthApi({ store, config, db, mlHealth = getMLHealth }) {
  const origins = authOrigins(config);
  const secure = config.authSecureCookie === true;
  const name = secure ? '__Host-swapnexus_session' : 'swapnexus_session';
  const cookie = (value, maxAge) => `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure?'; Secure':''}`;
  const readToken = req => {
    const raw = req.headers.cookie;
    if (typeof raw !== 'string') return null;
    return raw.split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1) ?? null;
  };
  const attempts = new Map();
  const windowMs = 10 * 60 * 1000;
  function rateLimit(req) {
    const now = Date.now(), key = req.socket.remoteAddress || 'unknown';
    for (const [address, item] of attempts) if (item.until <= now) attempts.delete(address);
    if (!attempts.has(key) && attempts.size >= 10000) throw new AuthError(429,'Too many requests. Try again later.');
    const item = attempts.get(key) ?? { count: 0, until: now + windowMs };
    if (item.count >= 15) throw new AuthError(429,'Too many authentication attempts. Try again later.');
    item.count++; attempts.set(key,item);
  }
  function protectMutation(req, method) {
    if (!mutating(method)) return;
    const origin = req.headers.origin;
    if (origin && !origins.has(origin)) throw new AuthError(403,'Origin not allowed.');
    if (req.headers['x-swapnexus-request'] !== '1') throw new AuthError(403,'Missing request verification header.');
  }
  function user(req) { return store?.getUser(readToken(req)) ?? null; }
  async function handle(req,res,path,method,readBody) {
    if (!store) throw new AuthError(503,'Authentication database unavailable.');
    if (path === '/auth/me' && method === 'GET') {
      const current = user(req);
      if (!current) throw new AuthError(401,'Sign in required.');
      return {status:200,data:{user:current}};
    }
    if (path === '/auth/logout' && method === 'POST') {
      protectMutation(req,method); store.revoke(readToken(req));res.setHeader('Set-Cookie',cookie('',0));
      return {status:200,data:{ok:true}};
    }
    if (method === 'POST' && ['/auth/login','/auth/signup'].includes(path)) {
      protectMutation(req,method); rateLimit(req);
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new AuthError(415,'JSON request required.');
      const input = await readBody(req);
      if ('role' in input) throw new AuthError(400,'Account role cannot be selected publicly.');
      const current = path.endsWith('signup') ? await store.createUser(input,'driver') : await store.verify(input);
      store.revoke(readToken(req));
      res.setHeader('Set-Cookie',cookie(store.createSession(current.id),sessionSeconds));
      return {status:path.endsWith('signup')?201:200,data:{user:current}};
    }
    throw new AuthError(404,'Auth endpoint not found.');
  }
  async function serviceStatus() {
    let sqlite = 'unavailable', stations = null, online = null;
    try { const rows=db.listStations();sqlite='connected';stations=rows.length;online=rows.filter(s=>s.online).length; } catch {}
    let ml='unavailable';
    try { const result=await mlHealth(); if(result.status===200 && result.data?.model_loaded===true) ml='connected'; } catch {}
    return { backend:'connected', sqlite, ml, stations, online, timestamp:Date.now(), mode:'synthetic', authRequired:config.authRequired!==false };
  }
  return { origins,user,handle,protectMutation,serviceStatus };
}

