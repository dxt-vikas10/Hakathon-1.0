// @vitest-environment jsdom
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { afterEach,describe,expect,it,vi } from 'vitest';
import AuthGate from '../src/auth/AuthGate';
import ServiceNetwork from '../src/auth/ServiceNetwork';

vi.mock('../src/App',()=>({default:({user,onLogout}:{user:{role:string};onLogout:()=>void})=><><div>Workspace role: {user.role}</div><button onClick={onLogout}>Sign out</button></>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
const user={id:'test',username:'sample',name:'Test Driver',role:'driver'};
const json=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
describe('auth gate',()=>{
  it('requires login and signs out through the API',async()=>{
    const fetcher=vi.fn(async(url:string,_options?:RequestInit)=>url.endsWith('/auth/me')?json(401,{error:'Sign in required'}):url.endsWith('/auth/login')?json(200,{user}):json(200,{ok:true}));
    vi.stubGlobal('fetch',fetcher);
    render(<AuthGate/>);
    await screen.findByRole('heading',{name:'Welcome back'});
    fireEvent.change(screen.getByLabelText('Username'),{target:{value:'sample'}});
    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'SyntheticTestPass-123!'}});
    fireEvent.click(screen.getByRole('button',{name:'Sign in'}));
    expect(await screen.findByText('Workspace role: driver')).toBeTruthy();
    const options=fetcher.mock.calls.find(([url])=>url.endsWith('/auth/login'))?.[1] as RequestInit;
    expect(options.credentials).toBe('include');
    expect(new Headers(options.headers).get('X-SwapNexus-Request')).toBe('1');
    fireEvent.click(screen.getByRole('button',{name:'Sign out'}));
    expect(await screen.findByRole('heading',{name:'Welcome back'})).toBeTruthy();
  });
  it('offers driver registration without privileged role selection',async()=>{
    vi.stubGlobal('fetch',vi.fn(async(url:string,_options?:RequestInit)=>url.endsWith('/auth/me')?json(401,{}):json(201,{user})));
    render(<AuthGate/>);
    await screen.findByRole('heading',{name:'Welcome back'});
    fireEvent.click(screen.getByRole('button',{name:'Create driver account'}));
    fireEvent.change(screen.getByLabelText('Display name'),{target:{value:'Test Driver'}});
    fireEvent.change(screen.getByLabelText('Username'),{target:{value:'sample'}});
    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'SyntheticTestPass-123!'}});
    fireEvent.click(screen.getByRole('button',{name:'Create account'}));
    expect(await screen.findByText('Workspace role: driver')).toBeTruthy();
  });
  it('reports unavailable services accurately',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>json(200,{backend:'connected',sqlite:'connected',ml:'unavailable',stations:10,online:8,timestamp:Date.now(),mode:'synthetic',authRequired:true})));
    render(<ServiceNetwork/>);
    await waitFor(()=>expect(screen.getByText('8 of 10 stations operational in the snapshot')).toBeTruthy());
    expect(screen.getByText('unavailable')).toBeTruthy();
  });
});
