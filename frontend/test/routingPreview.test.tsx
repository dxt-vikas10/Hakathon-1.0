// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { previewRouting } from '../src/intelligentRouting/preview';
import IntelligentRouting from '../src/intelligentRouting/IntelligentRouting';
import { initial } from '../src/services/network';
import { DEFAULT_CENTER } from '../src/geospatial/model';
vi.mock('../src/geospatial/StationMap',()=>({default:()=> <div aria-label="Mock station map"/>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.unstubAllEnvs();});
const input={origin:DEFAULT_CENTER,radiusKm:20,maxQueueMinutes:60};
it('preview ranks eligible stations without pretending it has a forecast',()=>{
  const rows=initial.stations.map(s=>({...s}));
  rows[0].online=false;
  const before=structuredClone(rows);
  const result=previewRouting(rows,input,1000);
  expect(result.recommended).not.toBeNull();
  expect(result.forecastCoverage.available).toBe(0);
  expect(result.recommended?.forecastStatus).toBe('unavailable');
  expect(result.excluded).toContainEqual({stationId:'S01',name:'Connaught Place',reason:'offline'});
  expect(rows).toEqual(before);
});
it('preview reroutes after an outage and does not exceed the limit',()=>{
  const first=previewRouting(initial.stations,input,1000).recommended!;
  const rows=initial.stations.map(s=>s.id===first.stationId?{...s,online:false}:s);
  const journey={stationId:first.stationId,rerouteCount:0,lastRerouteAt:null};
  expect(previewRouting(rows,{...input,journey},2000).evaluation?.action).toBe('reroute');
  expect(previewRouting(rows,{...input,journey:{...journey,rerouteCount:3,lastRerouteAt:1000}},2000).evaluation?.action).toBe('no-alternative');
});
it('explicit public preview works without an API request and simulates a station outage',async()=>{
  vi.stubEnv('VITE_PUBLIC_PREVIEW','true');vi.stubEnv('VITE_DATA_MODE','demo');
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  render(<IntelligentRouting stations={initial.stations}/>);
  fireEvent.click(screen.getByRole('button',{name:'Find best station'}));
  expect(await screen.findByRole('heading',{name:'Routing results'})).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button',{name:'Select destination'})[0]);
  fireEvent.click(screen.getByRole('button',{name:'Simulate selected station outage'}));
  expect(await screen.findByText('Rerouted')).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
});
