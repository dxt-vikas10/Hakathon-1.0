// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DriverExperience from '../src/geospatial/DriverExperience';
import RedistributionMap from '../src/geospatial/RedistributionMap';
import type { Station } from '../src/services/network';
vi.mock('../src/geospatial/StationMap',()=>({default:({stations,transfers=[]}: {stations:Station[];transfers:unknown[]})=><div data-testid="map">{stations.length} stations, {transfers.length} transfers</div>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
const stations:Station[]=[
  {id:'S01',name:'Central',zone:'Central',x:1,y:1,charged:6,capacity:10,demand:4,queue:1,online:true},
  {id:'S02',name:'West',zone:'West',x:2,y:2,charged:3,capacity:10,demand:4,queue:0,online:true},
  {id:'S03',name:'Offline',zone:'West',x:3,y:3,charged:4,capacity:10,demand:4,queue:0,online:false},
];
describe('driver experience',()=>{
  it('lists available stations, selects a destination, shows road ETA and clears stale route on stockout',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({code:'Ok',routes:[{distance:4000,duration:600,geometry:{coordinates:[[77.2197,28.6328],[77.1909,28.6519]]}}]}))));
    const {rerender}=render(<DriverExperience stations={stations} initialOrigin="S01"/>);
    expect(screen.queryByRole('button',{name:/Offline/})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:/West/}));
    fireEvent.click(screen.getByRole('button',{name:'Plan route'}));
    expect(await screen.findByText('4.0 km')).toBeTruthy();
    expect(screen.getByText('10 min')).toBeTruthy();
    rerender(<DriverExperience stations={stations.map(s=>s.id==='S02'?{...s,charged:0}:s)} initialOrigin="S01"/>);
    expect(screen.queryByText('10 min')).toBeNull();
    expect((screen.getByRole('button',{name:'Plan route'}) as HTMLButtonElement).disabled).toBe(true);
  });
  it('shows no available stations and handles a missing location API',()=>{
    vi.stubGlobal('navigator',{geolocation:undefined});
    render(<DriverExperience stations={stations.map(s=>({...s,charged:0}))}/>);
    expect(screen.getByText(/No online stations/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Use my location'}));
    expect(screen.getByText(/Location is not supported/)).toBeTruthy();
  });
});
describe('transfer preview',()=>{
  it('adds and removes a manual directed transfer without editing inventory',()=>{
    render(<RedistributionMap stations={stations}/>);
    fireEvent.change(screen.getByLabelText('From'),{target:{value:'S01'}});
    fireEvent.change(screen.getByLabelText('To'),{target:{value:'S02'}});
    fireEvent.change(screen.getByLabelText('Batteries'),{target:{value:'2'}});
    fireEvent.click(screen.getByRole('button',{name:'Add transfer'}));
    expect(screen.getByText('Central → West')).toBeTruthy();
    expect(screen.getByText('2 batteries')).toBeTruthy();
    expect(screen.getByTestId('map').textContent).toContain('1 transfers');
    fireEvent.click(screen.getByRole('button',{name:'Remove transfer 1'}));
    expect(screen.queryByText('Central → West')).toBeNull();
    expect(stations[0].charged).toBe(6);
  });
  it('takes optimizer-provided transfer plan as read-only',()=>{
    render(<RedistributionMap stations={stations} transferPlan={[{from:'S01',to:'S02',amount:3}]}/>);
    expect(screen.getByText('3 batteries')).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Add transfer'})).toBeNull();
  });
});
