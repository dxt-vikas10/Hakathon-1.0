// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import UnifiedIntelligence from '../src/unifiedIntelligence/UnifiedIntelligence';

vi.mock('../src/geospatial/StationMap',()=>({default:()=> <div aria-label="Mock station map"/>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const candidate={stationId:'S01',name:'Connaught Place',score:12,charged:8,capacity:10,queue:0,coordinate:{lat:28.6328,lon:77.2197},forecastDemandBeforeArrival:1,etaMinutes:0,simulatedRisk:10};
const ranking={recommended:candidate,alternatives:[],excluded:[{stationId:'S02',name:'Karol Bagh',reason:'offline'}]};
const inventory=[{id:'S01',name:'Connaught Place',charged:8,depleted:2,capacity:10,online:true},
    {id:'S02',name:'Karol Bagh',charged:2,depleted:8,capacity:10,online:true}];
const result={
    success:true,mode:'synthetic-unified-review',dataSource:'synthetic',horizonMinutes:120,model:'Periodic Poisson',
    forecastStart:'2026-12-18T12:00:00+05:30',selectedPolicy:'baseline',
    forecast:['S01','S02'].map(stationId=>({stationId,predictedDemand:8,points:Array.from({length:8},(_,i)=>({
        intervalStart:new Date(Date.parse('2026-12-18T12:00:00+05:30')+900000*i).toISOString(),predictedDemand:1
    }))})),
    decision:{trialCount:3,allocations:{baseline:inventory,candidate:inventory},stationRisks:inventory.map(s=>({stationId:s.id,name:s.name,predictedDemand:8,baseline:{riskScore:10,initialCharged:s.charged},candidate:{riskScore:10,initialCharged:s.charged}})),
        alerts:[],benchmark:{baseline:{served:20},optimized:{served:20},trials:3,regressed:0},
        recommendations:{network:{title:'Keep baseline allocation',explanation:'No gain',transfers:[],transfersUsed:0}}},
    routing:{scope:'virtual-initial-allocation',origin:{lat:28.6328,lon:77.2197},baseline:ranking,selected:ranking,evaluation:{action:'reroute',activeStationId:'S01',reason:'current-station-ineligible'}},
    limitations:['Virtual advisory only']
};

it('submits a single authenticated review and displays all pipeline stages',async()=>{
    const fetcher=vi.fn(async(_url:string,options?:RequestInit)=>{
        expect(options?.credentials).toBe('include');
        expect(new Headers(options?.headers).get('x-swapnexus-request')).toBe('1');
        const body=JSON.parse(String(options?.body));
        expect(body.minutes).toBe(120);
        expect(body.routing.currentStationId).toBe('S02');
        return new Response(JSON.stringify(result));
    });
    vi.stubGlobal('fetch',fetcher);
    render(<UnifiedIntelligence/>);
    fireEvent.click(screen.getByRole('button',{name:'Run unified review'}));
    expect(await screen.findByRole('heading',{name:'Shared forecast snapshot'})).toBeTruthy();
    expect(screen.getByRole('heading',{name:'Predictive risk and inventory'})).toBeTruthy();
    expect(screen.getByRole('heading',{name:'Redistribution decision'})).toBeTruthy();
    expect(screen.getByRole('heading',{name:'Destination review'})).toBeTruthy();
    expect(screen.getByText('No exchanges proposed.')).toBeTruthy();
    expect(screen.getByText('Baseline retained; candidate not selected.')).toBeTruthy();
    expect(screen.getAllByLabelText('Mock station map')).toHaveLength(2);
    expect(screen.getByText('Suggest reroute:')).toBeTruthy();
    expect(fetcher).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('Exchange budget'),{target:{value:'2'}});
    expect(screen.queryByRole('heading',{name:'Shared forecast snapshot'})).toBeNull();
});
it('shows a service failure without fabricated results',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:'ML forecast service unavailable'}),{status:503})));
    render(<UnifiedIntelligence/>);
    fireEvent.click(screen.getByRole('button',{name:'Run unified review'}));
    expect((await screen.findByRole('alert')).textContent).toContain('ML forecast service unavailable');
    expect(screen.queryByRole('heading',{name:'Destination review'})).toBeNull();
});
