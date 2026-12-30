import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planEnergy, validatePlan} from '../src/energy/planner.js';
import {createEnergyApi} from '../src/energy/api.js';
import {allowedRole} from '../src/auth/api.js';

const station = {id:'S01', name:'Central', online:true, capacity:20, charged:10};
const input = {stationId:'S01', packs:4, packKwh:3, efficiency:0.75,
  chargerCount:2, chargerKw:3, siteKw:5, offPeakRate:5, peakRate:10,
  startHour:18, hours:6, peakStart:18, peakEnd:22};

test('cost scheduling respects power, losses and equal delivered energy', () => {
  const p=planEnergy(station,input);
  assert.equal(p.requiredGridKwh,16);
  assert.equal(p.powerKw,5);
  assert.equal(p.immediate.gridKwh,16);
  assert.equal(p.optimized.gridKwh,16);
  assert.equal(p.optimized.batteryKwh,12);
  assert.equal(p.optimized.cost,110);
  assert.equal(p.immediate.cost,160);
  assert.equal(p.estimatedSaving,50);
  assert.ok(p.optimized.slots.every(s=>s.gridKwh>=0 && s.gridKwh<=5));
  assert.equal(p.optimized.slots.filter(s=>!s.peak).reduce((n,s)=>n+s.gridKwh,0),10);
});
test('power and time limits report unmet energy',()=>{
  const p=planEnergy(station,{...input,hours:1});
  assert.equal(p.optimized.unmetGridKwh,11);
  assert.ok(p.alerts.some(a=>a.includes('Power or time')));
});
test('offline and inventory limits never schedule excess',()=>{
  const p=planEnergy({...station,online:false},{...input,packs:30});
  assert.equal(p.eligiblePacks,10);
  assert.equal(p.optimized.gridKwh,0);
  assert.equal(p.estimatedSaving,0);
  assert.equal(p.alerts.length,3);
  assert.equal(planEnergy({...station,charged:20},input).requiredGridKwh,0);
});
test('peak periods wrap midnight and equal prices use earliest slots',()=>{
  const p=planEnergy(station,{...input,startHour:23,peakStart:22,peakEnd:2,peakRate:5});
  assert.deepEqual(p.optimized.slots.map(s=>s.peak),[true,true,true,false,false,false]);
  assert.deepEqual(p.optimized.slots,p.immediate.slots);
});
test('reject invalid, missing, extra and non-finite inputs',()=>{
  for (const bad of [null,[],{}, {...input,efficiency:0}, {...input,packs:1.5},
    {...input,siteKw:Infinity},{...input,peakEnd:18},{...input,stationId:'../x'},
    {...input,unexpected:true}]) assert.ok(validatePlan(bad));
  assert.equal(validatePlan(input),null);
});
test('API resolves station, rejects invalid requests and restricts operator access',()=>{
  const api=createEnergyApi({getStation:id=>id==='S01'?station:null});
  assert.equal(api('POST','/energy/plan',input).status,200);
  assert.equal(api('POST','/energy/plan',{...input,stationId:'missing'}).status,404);
  assert.equal(api('POST','/energy/plan',{}).status,400);
  assert.equal(api('GET','/energy/plan',{}).status,405);
  assert.equal(api('POST','/energy/other',input).status,404);
  assert.equal(allowedRole({role:'operator'},'POST','/energy/plan'),true);
  assert.equal(allowedRole({role:'driver'},'POST','/energy/plan'),false);
});
