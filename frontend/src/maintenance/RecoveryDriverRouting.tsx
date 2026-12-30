import { useEffect, useState } from 'react';
import { apiFetch } from '../auth/client';
import { recoveryRequest } from './recoveryClient';
import type { Station } from '../services/network';
import DriverExperience from '../geospatial/DriverExperience';
import './maintenance.css';

type Availability = { stationId: string; available: boolean; incident?: boolean; alternatives: { id: string; name: string; charged: number }[] };

function isAvailability(value: unknown): value is Availability {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.stationId === 'string' && typeof item.available === 'boolean' &&
    Array.isArray(item.alternatives) && item.alternatives.every((a: unknown) => {
      if (!a || typeof a !== 'object') return false;
      const alt = a as Record<string, unknown>;
      return typeof alt.id === 'string' && typeof alt.name === 'string' &&
        typeof alt.charged === 'number' && Number.isFinite(alt.charged) && alt.charged >= 0;
    });
}

export default function RecoveryDriverRouting({ stations, initialOrigin, canAcknowledge = false }: {
  stations: Station[]; initialOrigin?: string; canAcknowledge?: boolean;
}) {
  const [originId, setOriginId] = useState(initialOrigin || 'S01');
  const [batteryType, setBatteryType] = useState('standard');
  const [recommendations, setRecommendations] = useState<{ id: string; name: string; distanceKm: number; travelMinutes: number; queueMinutes: number }[] | null>(null);
  const [recommendationError, setRecommendationError] = useState('');
  useEffect(() => {
    let active = true;
    setRecommendations(null); setRecommendationError('');
    recoveryRequest<{ stations: { id: string; name: string; distanceKm: number; travelMinutes: number; queueMinutes: number }[] }>(
      '/maintenance/driver-recommendations', 'POST', { originStationId: originId, batteryType }
    ).then(data => { if (active) setRecommendations(data.stations); })
      .catch(() => { if (active) setRecommendationError('Unable to verify compatible alternatives.'); });
    const timer = window.setInterval(() => {
      recoveryRequest<{ stations: { id: string; name: string; distanceKm: number; travelMinutes: number; queueMinutes: number }[] }>(
        '/maintenance/driver-recommendations', 'POST', { originStationId: originId, batteryType }
      ).then(data => { if (active) { setRecommendations(data.stations); setRecommendationError(''); } })
        .catch(() => { if (active) { setRecommendations(null); setRecommendationError('Unable to verify compatible alternatives.'); } });
    }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [originId, batteryType]);
  const [adviceMessage, setAdviceMessage] = useState('');
  const [availability, setAvailability] = useState<Availability[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const response = await apiFetch('/maintenance/availability', { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error('Availability unavailable');
        const data = await response.json() as { stations?: unknown } | null;
        if (!data || !Array.isArray(data.stations) || !data.stations.every(isAvailability))
          throw new Error('Invalid availability');
        if (active) { setAvailability(data.stations); setError(''); }
      } catch {
        if (active) { setAvailability(null); setError('Cannot verify station availability. Routing is paused.'); }
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  async function acknowledge(stationId: string) {
    try {
      const response = await apiFetch('/maintenance/advisories/ack', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationId })
      });
      if (!response.ok) throw new Error('Unable to record acknowledgement.');
      setAdviceMessage('Alternative preference recorded.');
    } catch { setAdviceMessage('Unable to record acknowledgement.'); }
  }
  if (!availability) return <p role="status">{error || 'Checking station availability…'}</p>;
  const allowed = new Set(availability.filter(a => a.available).map(a => a.stationId));
  const blocked = availability.filter(a => !a.available);
  return <>
    <div className="recovery-banner" role="status">
      <strong>Recovery-aware routing</strong>
      <p>Stations with open cases, offline stations and stations without charged batteries are excluded. Availability is a snapshot.</p>
      {blocked.length > 0 && <details><summary>{blocked.length} unavailable station(s) · alternatives</summary>
        {blocked.map(b => <div key={b.stationId}><p><b>{b.stationId}</b> — {b.alternatives.map(a => `${a.name} (${a.charged} charged)`).join(' · ') || 'No available alternative recorded'}</p>
          {canAcknowledge && b.incident && b.alternatives.length > 0 &&
            <button className="secondary" onClick={() => void acknowledge(b.stationId)}>I will use an alternative</button>}
        </div>)}
        {adviceMessage && <p role="status">{adviceMessage}</p>}
      </details>}
    </div>
    <section className="recovery-card">
      <h3>Compatible alternatives</h3>
      <p>Ranked using approximate distance and queue time. Compatibility is simulated.</p>
      <label className="recovery-field">Starting station
        <select value={originId} onChange={e => setOriginId(e.target.value)}>
          {stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label className="recovery-field">Battery type
        <select value={batteryType} onChange={e => setBatteryType(e.target.value)}>
          <option value="standard">Standard</option><option value="extended">Extended</option>
        </select>
      </label>
      {recommendationError && <p role="alert">{recommendationError}</p>}
      {recommendations && <ol>{recommendations.slice(0, 3).map(r =>
        <li key={r.id}>{r.name} · {r.distanceKm} km · {r.travelMinutes} min travel · {r.queueMinutes} min queue</li>)}</ol>}
      {recommendations?.length === 0 && <p>No compatible available station.</p>}
    </section>
    {recommendations && <DriverExperience stations={stations.filter(s => allowed.has(s.id) && recommendations.some(r => r.id === s.id))} initialOrigin={initialOrigin} />}
  </>;
}
