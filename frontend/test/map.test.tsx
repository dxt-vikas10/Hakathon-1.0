// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import StationMap from '../src/geospatial/StationMap';
import { locateStations } from '../src/geospatial/model';
vi.mock('react-leaflet',()=>({
  MapContainer:({children}: {children:ReactNode})=><div>{children}</div>,
  TileLayer:()=>null,
  Marker:({title,children}: {title?:string;children?:ReactNode})=><div aria-label={title}>{children}</div>,
  Popup:({children}: {children:ReactNode})=><div>{children}</div>,
  Tooltip:({children}: {children:ReactNode})=><div>{children}</div>,
  Polyline:({children}: {children:ReactNode})=><div>{children}</div>,
  useMap:()=>({fitBounds:vi.fn(),getContainer:()=>document.body,invalidateSize:vi.fn()}),
  useMapEvents:()=>{},
}));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it('updates station marker status and battery counts from fresh snapshots',()=>{
  vi.stubGlobal('ResizeObserver', class { observe(){} disconnect(){} });
  const source={id:'S01',name:'Central',zone:'Central',x:1,y:1,charged:8,capacity:10,demand:4,queue:1,online:true};
  const {rerender}=render(<StationMap stations={locateStations([source])}/>);
  expect(screen.getByLabelText('Central: Available, 8 charged')).toBeTruthy();
  rerender(<StationMap stations={locateStations([{...source,charged:0}])}/>);
  expect(screen.getByLabelText('Central: No charged batteries, 0 charged')).toBeTruthy();
  rerender(<StationMap stations={locateStations([{...source,online:false}])}/>);
  expect(screen.getByLabelText('Central: Offline, 8 charged')).toBeTruthy();
});

it('adds recommendation rank to the station marker without changing its charged count',()=>{
  vi.stubGlobal('ResizeObserver', class { observe(){} disconnect(){} });
  const source={id:'S01',name:'Central',zone:'Central',x:1,y:1,charged:8,capacity:10,demand:4,queue:1,online:true};
  render(<StationMap stations={locateStations([source])} selected="S01" routingRanks={{S01:1}}/>);
  expect(screen.getByLabelText('Central: Available, 8 charged, rank 1')).toBeTruthy();
  expect(screen.getByLabelText('Central: Available, 8 charged, rank 1').textContent).toContain('Recommendation rank 1');
});
