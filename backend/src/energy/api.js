import {validatePlan, planEnergy} from './planner.js';

export function createEnergyApi(db) {
  return (method, path, body) => {
    if (path !== '/energy/plan') return {status: 404, data: {error: 'Energy endpoint not found'}};
    if (method !== 'POST') return {status: 405, allow: 'POST', data: {error: 'Use POST'}};
    const error = validatePlan(body);
    if (error) return {status: 400, data: {error}};
    const station = db.getStation(body.stationId);
    if (!station) return {status: 404, data: {error: 'Station not found'}};
    return {status: 200, data: planEnergy(station, body)};
  };
}
