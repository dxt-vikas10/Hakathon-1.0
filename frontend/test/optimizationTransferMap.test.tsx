// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import OptimizationTransferMap, { validateExchange } from '../src/geospatial/OptimizationTransferMap';
import type { VirtualStation } from '../src/services/simulation';

const map=vi.hoisted(()=>vi.fn());
vi.mock('../src/geospatial/StationMap',()=>({default:(props:unknown)=>{map(props);return <div aria-label="Mock station map"/>}}));
afterEach(()=>{cleanup();map.mockClear();});
const baseline:VirtualStation[]=[
  {id:'S01',name:'Donor',charged:7,depleted:1,capacity:10,online:true,chargingSlots:2,chargingMinutes:30,maxWaitMinutes:20},
  {id:'S02',name:'Receiver',charged:1,depleted:5,capacity:10,online:true,chargingSlots:2,chargingMinutes:30,maxWaitMinutes:20}
];
const candidate=baseline.map((s,i)=>({...s,charged:i===0?5:3,depleted:i===0?3:3}));
const props={baseline,candidate,transfers:[{fromStationId:'S01',toStationId:'S02',batteries:2}],
  transfersUsed:2,demand:{S01:1,S02:7},selectedPolicy:'optimized' as const};

it('uses exact optimizer legs and candidate inventory; no manual edit or dispatch',()=>{
  render(<OptimizationTransferMap {...props}/>);
  expect(map.mock.lastCall?.[0].transfers).toEqual([{from:'S01',to:'S02',amount:2}]);
  expect(map.mock.lastCall?.[0].stations.map((s:VirtualStation)=>s.charged)).toEqual([5,3]);
  expect(map.mock.lastCall?.[0].inventoryOnly).toBe(true);
  expect(screen.queryByRole('button',{name:'Add transfer'})).toBeNull();
  expect(screen.getByText('Candidate selected for virtual review.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Donor → Receiver/}));
  expect(screen.getByRole('button',{name:'Plan selected transfer route'})).toBeTruthy();
  const donor=screen.getByRole('row',{name:/Donor/});
  expect(within(donor).getByText('7 → 5')).toBeTruthy();
  expect(within(donor).getByText('1 → 3')).toBeTruthy();
});

it('labels a rejected candidate and reports selected baseline inventory',()=>{
  render(<OptimizationTransferMap {...props} selectedPolicy="baseline"/>);
  expect(screen.getByText('Baseline retained; candidate not selected.')).toBeTruthy();
  expect(within(screen.getByRole('row',{name:/Donor/})).getAllByRole('cell').at(-1)?.textContent).toBe('7');
});

it('supports a zero-transfer plan without inventing links',()=>{
  render(<OptimizationTransferMap {...props} candidate={baseline} transfers={[]} transfersUsed={0} selectedPolicy="baseline"/>);
  expect(screen.getByText('No exchanges proposed.')).toBeTruthy();
  expect(map.mock.lastCall?.[0].transfers).toEqual([]);
});

it('rejects mismatches, impossible transfers and missing stations',()=>{
  expect(validateExchange({...props,transfersUsed:1})).toBe(false);
  expect(validateExchange({...props,transfers:[{...props.transfers[0],batteries:6}]})).toBe(false);
  expect(validateExchange({...props,candidate:[candidate[0]]})).toBe(false);
  render(<OptimizationTransferMap {...props} candidate={baseline}/>);
  expect(screen.getByRole('alert').textContent).toContain('inconsistent virtual exchange data');
  expect(map).not.toHaveBeenCalled();
});
