// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import IntelligentRouting from '../src/intelligentRouting/IntelligentRouting';
import { fetchRouting, type Candidate, type RoutingResult } from '../src/intelligentRouting/client';
import { initial } from '../src/services/network';

vi.mock('../src/geospatial/StationMap',()=>({default:()=> <div aria-label="Mock station map"/>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const first:Candidate={stationId:'S01',name:'Central demo',coordinate:{lat:28.63,lon:77.22},
  charged:20,capacity:40,queue:1,distanceKm:2,etaMinutes:4.8,queueMinutes:3,score:10,
  forecastDemandBeforeArrival:1,projectedChargedAtArrival:18,forecastStatus:'synthetic',riskLevel:'low',
  costBreakdown:{travel:1,queue:1,risk:1,availability:5,forecast:1,distance:1,capacity:0}};
const second:Candidate={...first,stationId:'S02',name:'West demo',score:22};
const result:RoutingResult={success:true,mode:'synthetic-routing',snapshotAt:Date.now(),horizonMinutes:120,
  forecastCoverage:{available:2,total:2},weights:{travel:.25},policy:{minimumImprovement:8,cooldownMs:60000,maxReroutes:3},
  recommended:first,alternatives:[second],excluded:[],evaluation:null};
it('uses authenticated API and displays ranking, then reevaluates the selected destination',async()=>{
  const fetcher=vi.fn(async(url:string,options?:RequestInit)=>{
    expect(options?.credentials).toBe('include');
    expect(new Headers(options?.headers).get('x-swapnexus-request')).toBe('1');
    if(url.endsWith('/routing/reroute')){
      expect(JSON.parse(String(options?.body)).journey.stationId).toBe('S01');
      return new Response(JSON.stringify({...result,recommended:second,alternatives:[],
        evaluation:{action:'reroute',reason:'current-station-ineligible',activeStationId:'S02',improvement:null,
          journey:{stationId:'S02',rerouteCount:1,lastRerouteAt:Date.now()}}}));
    }
    return new Response(JSON.stringify(result));
  });
  vi.stubGlobal('fetch',fetcher);
  render(<IntelligentRouting stations={initial.stations}/>);
  fireEvent.click(screen.getByRole('button',{name:'Find best station'}));
  expect(await screen.findByRole('heading',{name:'Central demo'})).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button',{name:'Select destination'})[0]);
  fireEvent.click(screen.getByRole('button',{name:'Re-evaluate route'}));
  expect(await screen.findByText(/Rerouted/)).toBeTruthy();
  expect(screen.getByText(/1\/3 changes used/)).toBeTruthy();
  expect(screen.queryByRole('heading',{name:'Central demo'})).toBeNull();
});
it('shows missing forecasts as unknown',async()=>{
  const unknown:Candidate={...first,forecastStatus:'unavailable',riskLevel:'unknown',projectedChargedAtArrival:null};
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({...result,recommended:unknown,alternatives:[],
    forecastCoverage:{available:0,total:1}}))));
  render(<IntelligentRouting stations={initial.stations}/>);
  fireEvent.click(screen.getByRole('button',{name:'Find best station'}));
  expect(await screen.findByText(/Missing forecasts receive conservative penalties/)).toBeTruthy();
  expect(screen.getByText(/Projected at arrival: Unknown/)).toBeTruthy();
});
it('rejects malformed API responses',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({success:true,mode:'synthetic-routing'}))));
  await expect(fetchRouting({origin:{lat:28.63,lon:77.22},radiusKm:20,maxQueueMinutes:30})).rejects.toThrow('Invalid routing response');
});

it('shows an honest empty search instead of a fabricated station',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({...result,recommended:null,alternatives:[],
    forecastCoverage:{available:0,total:0}}))));
  render(<IntelligentRouting stations={initial.stations}/>);
  fireEvent.click(screen.getByRole('button',{name:'Find best station'}));
  expect(await screen.findByText(/No eligible stations/)).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Select destination'})).toBeNull();
});
