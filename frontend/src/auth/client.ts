export type Role = 'driver' | 'operator' | 'admin' | 'technician' | 'partner';
export type User = {id:string;username:string;name:string;role:Role; technicianId?:string|null; stationId?:string|null};
export type ServiceStatus = {
  backend:'connected'; sqlite:'connected'|'unavailable'; ml:'connected'|'unavailable';
  stations:number|null; online:number|null; timestamp:number; mode:'synthetic'; authRequired:boolean;
};
export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');
export class ApiError extends Error {
  constructor(public status:number,message:string) {super(message);}
}
export async function apiFetch(endpoint:string,options:RequestInit={}) {
  const headers = new Headers(options.headers);
  if (options.method && !['GET','HEAD','OPTIONS'].includes(options.method.toUpperCase())) headers.set('X-SwapNexus-Request','1');
  const response=await fetch(`${API_BASE}${endpoint}`,{...options,headers,credentials:'include'});
  if(response.status===401 && !endpoint.startsWith('/auth/')) window.dispatchEvent(new Event('swapnexus-session-expired'));
  return response;
}
async function json<T>(endpoint:string,options:RequestInit={}) {
  const timeout=AbortSignal.timeout(10000);
  const response=await apiFetch(endpoint,{...options,signal:options.signal?AbortSignal.any([options.signal,timeout]):timeout});
  const body=await response.json().catch(()=>null);
  if(!response.ok)throw new ApiError(response.status,body?.error||`Request failed (${response.status})`);
  if(body===null)throw new Error('Invalid service response.');
  return body as T;
}
function post<T>(endpoint:string,body:object) {return json<T>(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
function validatedUser(data:{user:User}):User {
  const u=data.user;
  if(!u||typeof u.id!=='string'||typeof u.username!=='string'||typeof u.name!=='string'||!['admin','operator','driver','technician','partner'].includes(u.role))throw new Error('Invalid session response.');
  return u;
}
export async function getSession(signal?:AbortSignal) { return validatedUser(await json<{user:User}>('/auth/me',{signal})); }
export async function signIn(username:string,password:string) {return validatedUser(await post<{user:User}>('/auth/login',{username,password}));}
export async function signUp(name:string,username:string,password:string) {return validatedUser(await post<{user:User}>('/auth/signup',{name,username,password}));}
export async function signOut() {await post('/auth/logout',{});}
export function getServiceStatus(signal?:AbortSignal){return json<ServiceStatus>('/service-status',{signal});}
