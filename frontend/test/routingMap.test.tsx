// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import IntelligentRouting from '../src/intelligentRouting/IntelligentRouting';
import RoutingMap from '../src/intelligentRouting/RoutingMap';
import type { Candidate, RoutingResult } from '../src/intelligentRouting/client';
import type { GeoStation, Route } from '../src/geospatial/model';
import { initial } from '../src/services/network';

vi.mock('../src/geospatial/StationMap',()=>({default:({stations,selected,route,routingRanks,onSelect}:{
    stations:GeoStation[];selected?:string;route?:Route;routingRanks:Record<string,number>;onSelect?:(id:string)=>void})=>
    <div data-testid="map">
        {stations.map(s=><button key={s.id} onClick={()=>onSelect?.(s.id)} aria-label={`Map rank ${routingRanks[s.id]} ${s.id}`}>{s.charged} charged</button>)}
        <span data-testid="selected">{selected??''}</span>
        <span data-testid="path">{route?JSON.stringify(route.points):''}</span>
    </div>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});

const origin={lat:28.6328,lon:77.2197};
const first:Candidate={stationId:'S02',name:'West',coordinate:{lat:28.6519,lon:77.1909},
    charged:7,capacity:30,queue:1,distanceKm:4,etaMinutes:10,queueMinutes:3,score:10,
    forecastDemandBeforeArrival:3,projectedChargedAtArrival:3,forecastStatus:'synthetic',riskLevel:'low',costBreakdown:{travel:1}};
const second:Candidate={...first,stationId:'S05',name:'East',coordinate:{lat:28.6345,lon:77.2766},score:22,charged:9};
const result:RoutingResult={success:true,mode:'synthetic-routing',snapshotAt:Date.now(),horizonMinutes:120,
    forecastCoverage:{available:2,total:2},weights:{travel:.25},policy:{minimumImprovement:8,cooldownMs:60000,maxReroutes:3},
    recommended:first,alternatives:[second],excluded:[],evaluation:null};
const osrm=(target:Candidate,distance=4000,duration=600)=>new Response(JSON.stringify({
    code:'Ok',routes:[{distance,duration,geometry:{coordinates:[[origin.lon,origin.lat],[target.coordinate.lon,target.coordinate.lat]]}}]
}));

it('ranks map pins, requests roads only on opt-in, redraws active reroute and removes unavailable route',async()=>{
    let rerouteCount=0;
    const roadCalls:string[]=[];
    const fetcher=vi.fn(async(url:string)=>{
        if(url.includes('/route/v1/driving/')){
            roadCalls.push(url);return osrm(url.includes(String(second.coordinate.lon))?second:first,
                url.includes(String(second.coordinate.lon))?6000:4000);
        }
        if(url.endsWith('/routing/reroute')){
            rerouteCount++;
            return new Response(JSON.stringify(rerouteCount===1?{...result,recommended:second,alternatives:[],
                evaluation:{action:'reroute',reason:'current-station-ineligible',activeStationId:'S05',improvement:null,
                    journey:{stationId:'S05',rerouteCount:1,lastRerouteAt:Date.now()}}}
                :{...result,recommended:null,alternatives:[],evaluation:{action:'no-alternative',reason:'no-eligible-stations',
                    activeStationId:null,improvement:null,journey:{stationId:'S05',rerouteCount:1,lastRerouteAt:Date.now()}}}));
        }
        return new Response(JSON.stringify(result));
    });
    vi.stubGlobal('fetch',fetcher);
    render(<IntelligentRouting stations={initial.stations}/>);
    fireEvent.click(screen.getByRole('button',{name:'Find best station'}));
    const pin=await screen.findByRole('button',{name:'Map rank 1 S02'});
    expect(pin.textContent).toContain('7 charged');
    expect(screen.getByRole('button',{name:'Map rank 2 S05'})).toBeTruthy();
    expect(roadCalls).toHaveLength(0);
    fireEvent.click(pin);
    fireEvent.click(screen.getByRole('button',{name:'Show road route'}));
    expect(await screen.findByText('4.0 km')).toBeTruthy();
    expect(screen.getByTestId('selected').textContent).toBe('S02');
    fireEvent.click(screen.getByRole('button',{name:'Re-evaluate route'}));
    expect(await screen.findByText('6.0 km')).toBeTruthy();
    expect(screen.queryByText('4.0 km')).toBeNull();
    expect(screen.getByTestId('selected').textContent).toBe('S05');
    expect(screen.getByTestId('path').textContent).toContain(String(second.coordinate.lon));
    expect(roadCalls).toHaveLength(2);
    fireEvent.click(screen.getByRole('button',{name:'Re-evaluate route'}));
    expect(await screen.findByText(/No eligible destinations to plot/)).toBeTruthy();
    expect(screen.getByTestId('path').textContent).toBe('');
    expect(screen.queryByText('6.0 km')).toBeNull();
    expect(roadCalls).toHaveLength(2);
});

it('cancels stale route requests and never shows a late old route',async()=>{
    let resolveOld:(value:Response)=>void=()=>{};
    let oldSignal:AbortSignal|undefined;
    vi.stubGlobal('fetch',vi.fn((url:string,options:RequestInit)=>{
        if(url.includes(String(first.coordinate.lon))) {
            oldSignal=options.signal??undefined;
            return new Promise<Response>(resolve=>{resolveOld=resolve});
        }
        return Promise.resolve(osrm(second,6000));
    }));
    const props={candidates:[first,second],origin};
    const {rerender}=render(<RoutingMap {...props} target={first}/>);
    fireEvent.click(screen.getByRole('button',{name:'Show road route'}));
    await waitFor(()=>expect(oldSignal).toBeTruthy());
    rerender(<RoutingMap {...props} target={second}/>);
    expect(await screen.findByText('6.0 km')).toBeTruthy();
    expect(oldSignal?.aborted).toBe(true);
    resolveOld(osrm(first));
    await waitFor(()=>expect(screen.getByTestId('path').textContent).toContain(String(second.coordinate.lon)));
    expect(screen.queryByText('4.0 km')).toBeNull();
    rerender(<RoutingMap {...props} target={second} unavailable/>);
    expect(screen.getByTestId('path').textContent).toBe('');
    expect(screen.queryByText('6.0 km')).toBeNull();
});

it('labels road-service failure as a straight-line estimate',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:503})));
    render(<RoutingMap candidates={[first]} origin={origin} target={first}/>);
    fireEvent.click(screen.getByRole('button',{name:'Show road route'}));
    expect(await screen.findByText(/Road routing unavailable or disabled/)).toBeTruthy();
    expect(screen.getByText('Straight-line distance')).toBeTruthy();
});

it('rejects non-geographic candidate coordinates',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({...result,recommended:{...first,coordinate:{lat:123,lon:77}}}))));
    render(<IntelligentRouting stations={initial.stations}/>);
    fireEvent.click(screen.getByRole('button',{name:'Find best station'}));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByTestId('map')).toBeNull();
});
