import { useEffect, useState } from 'react';
import { apiFetch } from '../auth/client';
import type { Station } from '../services/network';
import DriverExperience from '../geospatial/DriverExperience';
import './maintenance.css';

type Availability = { stationId: string; available: boolean; alternatives: { id: string; name: string; charged: number }[] };

export default function RecoveryDriverRouting({ stations, initialOrigin }: { stations: Station[]; initialOrigin?: string }) {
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
        const data = await response.json() as { stations: Availability[] };
        if (!Array.isArray(data.stations)) throw new Error('Invalid availability');
        if (active) { setAvailability(data.stations); setError(''); }
      } catch {
        if (active) { setAvailability(null); setError('Cannot verify station availability. Routing is paused.'); }
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  if (!availability) return <p role="status">{error || 'Checking station availability…'}</p>;
  const allowed = new Set(availability.filter(a => a.available).map(a => a.stationId));
  const blocked = availability.filter(a => !a.available);
  return <>
    <div className="recovery-banner" role="status">
      <strong>Recovery-aware routing</strong>
      <p>Stations with open cases, offline stations and stations without charged batteries are excluded. Availability is a snapshot.</p>
      {blocked.length > 0 && <details><summary>{blocked.length} unavailable station(s) · alternatives</summary>
        {blocked.map(b => <p key={b.stationId}><b>{b.stationId}</b> — {b.alternatives.map(a => `${a.name} (${a.charged} charged)`).join(' · ') || 'No available alternative recorded'}</p>)}
      </details>}
    </div>
    <DriverExperience stations={stations.filter(s => allowed.has(s.id))} initialOrigin={initialOrigin} />
  </>;
}
