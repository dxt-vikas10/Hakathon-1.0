// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RecoveryDriverRouting from '../src/maintenance/RecoveryDriverRouting';
import { apiFetch } from '../src/auth/client';
import type { Station } from '../src/services/network';

vi.mock('../src/auth/client', () => ({ apiFetch: vi.fn() }));
vi.mock('../src/geospatial/DriverExperience', () => ({
  default: ({ stations }: { stations: Station[] }) => <div data-testid="routable">{stations.map(s => s.id).join(',')}</div>
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const stations = [
  { id: 'S01', name: 'Central', online: true, charged: 3 },
  { id: 'S02', name: 'West', online: true, charged: 2 }
] as Station[];

describe('recovery-aware driver routing', () => {
  it('excludes incident stations and shows alternatives', async () => {
    vi.mocked(apiFetch).mockImplementation(async path => path === '/maintenance/driver-recommendations'
      ? new Response(JSON.stringify({ stations: [{ id: 'S02', name: 'West', distanceKm: 2, travelMinutes: 5, queueMinutes: 0 }] }))
      : new Response(JSON.stringify({ stations: [
      { stationId: 'S01', available: false, alternatives: [{ id: 'S02', name: 'West', charged: 2 }] },
      { stationId: 'S02', available: true, alternatives: [] }
    ] })));
    render(<RecoveryDriverRouting stations={stations} />);
    expect((await screen.findByTestId('routable')).textContent).toBe('S02');
    expect(screen.getByText(/West \(2 charged\)/)).toBeTruthy();
  });
  it('pauses routing when the availability payload is malformed', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({ stations })));
    render(<RecoveryDriverRouting stations={stations} />);
    expect(await screen.findByText(/Cannot verify station availability/)).toBeTruthy();
    expect(screen.queryByTestId('routable')).toBeNull();
  });
});
