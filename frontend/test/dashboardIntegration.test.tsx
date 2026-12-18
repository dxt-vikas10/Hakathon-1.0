// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from '../src/App';
import {initial} from '../src/services/network';
import type {User} from '../src/auth/client';
import {buildReviewRequest,defaultConfig,validConfig} from '../src/unifiedIntelligence/useUnifiedReview';

vi.mock('../src/geospatial/StationMap',()=>({default:()=> <div aria-label="Mock station map"/>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const user:User={id:'operator',username:'operator',name:'Operator',role:'operator'};
const point={lat:28.6328,lon:77.2197};
const candidate={stationId:'S01',name:'Connaught Place',score:12,charged:8,capacity:10,queue:0,coordinate:point,forecastDemandBeforeArrival:1,etaMinutes:0,simulatedRisk:10};
const ranking={recommended:candidate,alternatives:[],excluded:[]};
const inventory=[{id:'S01',name:'Connaught Place',charged:8,depleted:2,capacity:10,online:true},
    {id:'S02',name:'Karol Bagh',charged:2,depleted:8,capacity:10,online:true}];
const fixture=()=>({
    success:true,mode:'synthetic-unified-review',dataSource:'synthetic',horizonMinutes:120,model:'Periodic Poisson',
    forecastStart:'2026-12-18T12:00:00+05:30',selectedPolicy:'baseline',
    forecast:inventory.map(s=>({stationId:s.id,predictedDemand:8,points:Array.from({length:8},(_,i)=>({
        intervalStart:new Date(Date.parse('2026-12-18T12:00:00+05:30')+900000*i).toISOString(),predictedDemand:1
    }))})),
    decision:{trialCount:3,allocations:{baseline:inventory,candidate:inventory},stationRisks:inventory.map(s=>({stationId:s.id,name:s.name,predictedDemand:8,baseline:{riskScore:10,initialCharged:s.charged},candidate:{riskScore:10,initialCharged:s.charged}})),
        alerts:[{id:'alert',stationName:'Karol Bagh',title:'Stockout',frequency:.8,severity:'critical'}],
        benchmark:{baseline:{served:20},optimized:{served:20},trials:3,regressed:0},
        recommendations:{network:{title:'Keep baseline allocation',explanation:'No gain',transfers:[],transfersUsed:0}}},
    routing:{scope:'virtual-initial-allocation',origin:point,baseline:ranking,selected:ranking,evaluation:{action:'keep',activeStationId:'S01',reason:'stable'}},
    limitations:['Synthetic only']
});
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status});
const renderApp=(role:User['role']='operator')=>render(<App user={{...user,role}} onLogout={()=>{}} logoutBusy={false}/>);

it('shares one authenticated review across dashboard and detailed view and clears stale outputs on edit',async()=>{
    const review=vi.fn(async(_url:string,options?:RequestInit)=>{
        expect(options?.credentials).toBe('include');
        expect(new Headers(options?.headers).get('X-SwapNexus-Request')).toBe('1');
        expect(JSON.parse(String(options?.body))).toEqual(buildReviewRequest(defaultConfig));
        return json(fixture());
    });
    vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>url.endsWith('/intelligence/review')?review(url,options):json(initial)));
    renderApp();
    const dashboard=screen.getByRole('region',{name:'Intelligence dashboard'});
    expect(within(dashboard).queryByText('16')).toBeNull();
    fireEvent.click(within(dashboard).getByRole('button',{name:'Run intelligence review'}));
    expect(await within(dashboard).findByText('16')).toBeTruthy();
    expect(within(dashboard).getByText('1 high / critical · empirical trial events')).toBeTruthy();
    expect(within(dashboard).getByText('0 selected')).toBeTruthy();
    expect(within(dashboard).getByRole('list',{name:'Forecast intervals'}).children).toHaveLength(8);
    fireEvent.click(within(dashboard).getByRole('button',{name:'View full review'}));
    expect(await screen.findByRole('heading',{name:'Shared forecast snapshot'})).toBeTruthy();
    expect(screen.getByRole('heading',{name:'Redistribution decision'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Overview',exact:true}));
    expect(await screen.findByText('0 selected')).toBeTruthy();
    expect(review).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button',{name:'View full review'}));
    fireEvent.change(await screen.findByLabelText('Exchange budget'),{target:{value:'2'}});
    fireEvent.click(screen.getByRole('button',{name:'Overview',exact:true}));
    expect(await screen.findByRole('button',{name:'Run intelligence review'})).toBeTruthy();
    expect(screen.queryByText('0 selected')).toBeNull();
});

it('clears output for failed reruns instead of presenting stale recommendations',async()=>{
    let failed=false;
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.endsWith('/intelligence/review')?
        failed?json({error:'ML forecast service unavailable'},503):json(fixture()):json(initial)));
    renderApp('admin');
    fireEvent.click(screen.getByRole('button',{name:'Run intelligence review'}));
    await screen.findByText('0 selected');
    failed=true;
    fireEvent.click(screen.getByRole('button',{name:'Rerun intelligence review'}));
    expect((await screen.findByRole('alert')).textContent).toContain('ML forecast service unavailable');
    expect(screen.queryByText('0 selected')).toBeNull();
});

it('keeps the intelligence dashboard restricted to operators/admins',async()=>{
    const fetcher=vi.fn(async()=>json(initial));
    vi.stubGlobal('fetch',fetcher);
    renderApp('driver');
    expect(screen.queryByRole('button',{name:'Overview',exact:true})).toBeNull();
    expect(screen.queryByRole('button',{name:'Run intelligence review'})).toBeNull();
    await waitFor(()=>expect(fetcher).toHaveBeenCalled());
    expect(fetcher.mock.calls.some(args=>String(args[0]).endsWith('/intelligence/review'))).toBe(false);
});

it('rejects invalid shared configuration and malformed counts before displaying outputs',async()=>{
    expect(validConfig({...defaultConfig,charged:[-1,5]})).toBe(false);
    expect(()=>buildReviewRequest({...defaultConfig,trials:0})).toThrow('Check the review configuration');
    const malformed=fixture();malformed.decision.recommendations.network.transfersUsed=-1;
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.endsWith('/intelligence/review')?json(malformed):json(initial)));
    renderApp();
    fireEvent.click(screen.getByRole('button',{name:'Run intelligence review'}));
    expect((await screen.findByRole('alert')).textContent).toContain('Invalid unified review response');
    expect(screen.queryByText('0 selected')).toBeNull();
});
