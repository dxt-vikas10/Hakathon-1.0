// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import MLForecast from '../src/components/MLForecast';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const model = 'Periodic Poisson (alpha 0.0001)';
const forecast = {
  station_id:'S01', model, data_source:'synthetic', timezone:'Asia/Kolkata',
  forecast_start:'2026-12-18T12:00:00+05:30', horizon_minutes:60,
  interval_minutes:15, total_predicted_demand:8,
  points:Array.from({length:4},(_,i)=>({
    interval_start:`2026-12-18T12:${String(i*15).padStart(2,'0')}:00+05:30`,
    time:`12:${String(i*15).padStart(2,'0')}`,predicted_demand:2
  }))
};
const metrics = {
  model, data_source:'synthetic',
  metrics:{mae:2.03,rmse:2.71,r2:.79,baseline_mae:2.06},
  outperforms_baseline:true,
  evaluation:{holdout_rows:17280,original_random_forest_holdout:{mae:2.09},
    validation_candidates:[{model,validation_mae:2.04},
      {model:'Historical average',validation_mae:2.07}]}
};
function mockApi(performance:object) {
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>new Response(
    JSON.stringify(url.includes('/ml/metrics') ? performance : forecast))));
}
it('shows the selected algorithm, holdout comparison and validation evidence',async()=>{
  mockApi(metrics);
  render(<MLForecast/>);
  expect(await screen.findByText(model)).toBeTruthy();
  expect(screen.getByText(/selected model outperforms/)).toBeTruthy();
  expect(screen.getByText(/Chronological model evaluation/)).toBeTruthy();
  expect(screen.getByText(model+' · selected')).toBeTruthy();
  expect(screen.queryByText(/Random Forest outperforms/)).toBeNull();
});
it('supports old metrics payloads and does not claim a losing model wins',async()=>{
  mockApi({...metrics,evaluation:null,outperforms_baseline:false});
  render(<MLForecast/>);
  expect(await screen.findByText(/does not outperform/)).toBeTruthy();
  expect(screen.queryByText(/Chronological model evaluation/)).toBeNull();
});
