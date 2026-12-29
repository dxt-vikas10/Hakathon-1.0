// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import EnergyPlanner from '../src/energy/EnergyPlanner';
import {initial} from '../src/services/network';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const schedule={gridKwh:10,batteryKwh:9,cost:60,peakKw:5,unmetGridKwh:0,
  slots:[{index:0,hour:18,dayOffset:0,peak:true,rate:10,gridKwh:5}]};
it('requests an authenticated scenario and clears results when inputs change',async()=>{
  const fetcher=vi.fn(async(_url:string,options?:RequestInit)=>{
    expect(new Headers(options?.headers).get('X-SwapNexus-Request')).toBe('1');
    expect(JSON.parse(String(options?.body)).stationId).toBe('S01');
    return new Response(JSON.stringify({stationId:'S01',stationName:'Central',requestedPacks:5,
      eligiblePacks:5,powerKw:5,requiredGridKwh:10,immediate:schedule,optimized:schedule,
      estimatedSaving:0,alerts:[]}));
  });
  vi.stubGlobal('fetch',fetcher);
  render(<EnergyPlanner stations={initial.stations}/>);
  fireEvent.click(screen.getByRole('button',{name:'Compare schedules'}));
  expect(await screen.findByRole('heading',{name:'Central · Charging comparison'})).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('Packs to charge'),{target:{value:'6'}});
  expect(screen.queryByRole('heading',{name:'Central · Charging comparison'})).toBeNull();
});
it('shows API errors without presenting a fabricated plan',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:'Station not found'}),{status:404})));
  render(<EnergyPlanner stations={initial.stations}/>);
  fireEvent.click(screen.getByRole('button',{name:'Compare schedules'}));
  expect((await screen.findByRole('alert')).textContent).toContain('Station not found');
  expect(screen.queryByRole('heading',{name:'Optimized hourly schedule'})).toBeNull();
});
