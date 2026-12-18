import { describe, expect, it, vi } from 'vitest';
import { haversine, locateStations, markerState, rankStations, resolveTransfers, validCoordinate } from '../src/geospatial/model';
import { planRoute } from '../src/geospatial/routing';
import type { Station } from '../src/services/network';

const station = (id: string, overrides: Partial<Station & {lat:number;lon:number}> = {}) => ({
  id, name:id,zone:'Central',x:0,y:0,charged:5,capacity:10,demand:4,queue:0,online:true,...overrides
});
const a={lat:0,lon:0},b={lat:0,lon:1};
describe('geographic model',()=>{
  it('uses geographic rather than schematic coordinates',()=>{
    const result=locateStations([station('S01'),station('X',{lat:0,lon:0}),station('Y'),station('S02',{lat:999,lon:1})]);
    expect(result.map(s=>[s.id,s.approximate])).toEqual([['S01',true],['X',false]]);
    expect(result[1].coordinate).toEqual(a);
  });
  it('validates points and distance including antimeridian',()=>{
    expect(validCoordinate({lat:NaN,lon:0})).toBe(false);
    expect(validCoordinate({lat:0,lon:181})).toBe(false);
    expect(haversine(a,b)).toBeCloseTo(111.195,2);
    expect(haversine({lat:0,lon:179},{lat:0,lon:-179})).toBeCloseTo(222.39,2);
    expect(haversine(a,a)).toBe(0);
  });
  it('filters unavailable stations and ranks without mutating input',()=>{
    const mapped=locateStations([station('A',{lat:0,lon:0.1,queue:3}),station('B',{lat:0,lon:0.05}),station('C',{lat:0,lon:0,online:false}),station('D',{lat:0,lon:0,charged:0}),station('E',{lat:0,lon:1})]);
    expect(rankStations(mapped,a,20).map(r=>r.station.id)).toEqual(['B','A']);
    expect(mapped.map(s=>s.id)).toEqual(['A','B','C','D','E']);
    expect(rankStations(mapped,a,1)).toEqual([]);
  });
  it('distinguishes stockout, low supply and offline',()=>{
    expect(markerState(station('A'))).toBe('available');
    expect(markerState(station('A',{charged:2}))).toBe('low');
    expect(markerState(station('A',{charged:0}))).toBe('empty');
    expect(markerState(station('A',{online:false,charged:0}))).toBe('offline');
  });
  it('resolves only valid directed transfer legs',()=>{
    const mapped=locateStations([station('S01'),station('S02')]);
    const links=resolveTransfers(mapped,[{from:'S01',to:'S02',amount:3},{from:'S02',to:'S02',amount:2},{from:'S03',to:'S02',amount:1},{from:'S02',to:'S01',amount:-1}]);
    expect(links).toHaveLength(1);expect(links[0].from.id).toBe('S01');expect(links[0].to.id).toBe('S02');expect(links[0].transfer.amount).toBe(3);
  });
});
describe('route provider',()=>{
  it('parses OSRM longitude-first geometry, distances and seconds',async()=>{
    const fetcher=vi.fn(async()=>new Response(JSON.stringify({code:'Ok',routes:[{distance:123000,duration:5400,geometry:{coordinates:[[0,0],[1,0]]}}]})));
    const route=await planRoute([a,b],{baseUrl:'https://routing.test/',fetcher});
    expect(route).toEqual({points:[a,b],distanceKm:123,minutes:90,source:'road'});
    expect(fetcher.mock.calls[0][0]).toContain('/route/v1/driving/0,0;1,0?');
  });
  it('returns explicitly marked estimate for offline, missing and malformed service',async()=>{
    for(const options of [
      {baseUrl:''},
      {baseUrl:'https://routing.test',fetcher:vi.fn(async()=>{throw Error('offline')})},
      {baseUrl:'https://routing.test',fetcher:vi.fn(async()=>new Response(JSON.stringify({code:'Ok',routes:[{distance:-1}]})))},
    ]) {
      const route=await planRoute([a,b],options);
      expect(route.source).toBe('estimate');expect(route.distanceKm).toBeCloseTo(111.195,2);
    }
  });
  it('supports multi-waypoint route order and rejects invalid coordinates',async()=>{
    const c={lat:1,lon:1};
    const route=await planRoute([a,b,c],{baseUrl:''});
    expect(route.points).toEqual([a,b,c]);expect(route.distanceKm).toBeCloseTo(222.39,2);
    await expect(planRoute([{lat:99,lon:0},b],{baseUrl:''})).rejects.toThrow();
  });
  it('propagates cancellation instead of presenting a fallback',async()=>{
    const controller=new AbortController();controller.abort();
    await expect(planRoute([a,b],{baseUrl:'https://routing.test',signal:controller.signal})).rejects.toThrow();
  });
});
