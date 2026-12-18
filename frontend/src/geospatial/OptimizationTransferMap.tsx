import type { VirtualStation } from '../services/simulation';
import type { Transfer } from '../services/optimization';
import type { Station } from '../services/network';
import RedistributionMap from './RedistributionMap';

type Props = {
  baseline: VirtualStation[];
  candidate: VirtualStation[];
  transfers: Transfer[];
  transfersUsed: number;
  demand: Record<string, number>;
  selectedPolicy: 'baseline' | 'optimized';
};

const validInventory = (s: VirtualStation) => s && typeof s.id === 'string' &&
  typeof s.name === 'string' && typeof s.online === 'boolean' &&
  [s.capacity, s.charged, s.depleted].every(n => Number.isSafeInteger(n) && n >= 0) &&
  s.capacity > 0 && s.charged + s.depleted <= s.capacity;

/** Replay the actual exchanges to avoid presenting inconsistent allocations as a valid map. */
export function validateExchange({baseline, candidate, transfers, transfersUsed, demand}: Props) {
  if (!Array.isArray(baseline) || !Array.isArray(candidate) || !Array.isArray(transfers) ||
      !baseline.length || baseline.length !== candidate.length ||
      !baseline.every(validInventory) || !candidate.every(validInventory)) return false;
  const current = new Map(baseline.map(s => [s.id, {...s}]));
  const next = new Map(candidate.map(s => [s.id, s]));
  if (current.size !== baseline.length || next.size !== candidate.length ||
      !baseline.every(s => next.has(s.id) && Number.isFinite(demand[s.id]) && demand[s.id] >= 0)) return false;
  let total = 0;
  for (const t of transfers) {
    if (!t) return false;
    const from = current.get(t.fromStationId), to = current.get(t.toStationId);
    if (!from || !to || from === to || !from.online || !to.online ||
        !Number.isSafeInteger(t.batteries) || t.batteries <= 0 ||
        from.charged < t.batteries || to.depleted < t.batteries) return false;
    from.charged -= t.batteries; from.depleted += t.batteries;
    to.charged += t.batteries; to.depleted -= t.batteries;
    total += t.batteries;
  }
  return total === transfersUsed && candidate.every(s => {
    const expected = current.get(s.id);
    return expected && s.charged === expected.charged && s.depleted === expected.depleted &&
      s.capacity === expected.capacity && s.online === expected.online;
  });
}

export default function OptimizationTransferMap(props: Props) {
  if (!validateExchange(props)) return <p role="alert">Redistribution map unavailable: inconsistent virtual exchange data.</p>;
  const {baseline, candidate, transfers, transfersUsed, demand, selectedPolicy} = props;
  const byId = new Map(candidate.map(s => [s.id,s]));
  const stations: Station[] = candidate.map(s => ({
    id:s.id, name:s.name, charged:s.charged, capacity:s.capacity, online:s.online,
    demand:demand[s.id], zone:'Virtual', x:0, y:0, queue:0
  }));
  return <div className="geo-optimization">
    <p className="geo-note"><strong>{selectedPolicy === 'optimized' ? 'Candidate selected for virtual review.' : 'Baseline retained; candidate not selected.'}</strong>
      {' '}Map markers show candidate charged inventory; purple arrows show candidate charged-battery movement. No physical dispatch or inventory update.</p>
    <p>{transfersUsed ? `${transfersUsed} charged batteries exchanged for an equal number of depleted batteries.` : 'No exchanges proposed.'}</p>
    <RedistributionMap stations={stations} transferPlan={transfers.map(t => ({
      from:t.fromStationId,to:t.toStationId,amount:t.batteries
    }))} inventoryOnly/>
    <h3>Initial virtual inventory comparison</h3>
    <div className="geo-inventory-table"><table>
      <thead><tr><th>Station</th><th>Expected swaps</th><th>Charged (before → candidate)</th><th>Depleted (before → candidate)</th><th>Selected charged</th></tr></thead>
      <tbody>{baseline.map(s => {
        const after=byId.get(s.id)!;
        return <tr key={s.id}><td>{s.name} ({s.id}){!s.online?' · offline':''}</td>
          <td>{demand[s.id].toLocaleString('en-IN',{maximumFractionDigits:1})}</td>
          <td>{s.charged} → {after.charged}</td><td>{s.depleted} → {after.depleted}</td>
          <td>{selectedPolicy==='optimized'?after.charged:s.charged}</td></tr>;
      })}</tbody>
    </table></div>
    <p className="geo-note">Station inventory totals are preserved. Route previews are optional estimates, not transport constraints or evidence of operational savings.</p>
  </div>;
}
