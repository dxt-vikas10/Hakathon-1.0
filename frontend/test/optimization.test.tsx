// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import NetworkOptimization from "../src/components/NetworkOptimization";
import { runOptimization } from "../src/services/optimization";
import type { VirtualStation } from "../src/services/simulation";

vi.mock("../src/geospatial/StationMap",()=>({default:()=> <div aria-label="Mock station map"/>}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const stations: VirtualStation[] = [
    { id: "S01", name: "Central", capacity: 10, charged: 8, depleted: 2,
        chargingSlots: 2, chargingMinutes: 30, maxWaitMinutes: 20, online: true },
    { id: "S02", name: "West", capacity: 10, charged: 2, depleted: 8,
        chargingSlots: 2, chargingMinutes: 30, maxWaitMinutes: 20, online: true }
];
const baseline = { arrived: 10, served: 4, expired: 3, totalQueueMinutes: 30,
    fulfillmentRate: .4, conservationPassed: true };
const optimized = { arrived: 10, served: 6, expired: 2, totalQueueMinutes: 20,
    fulfillmentRate: .6, conservationPassed: true };
const trial = { seed: 42, arrivalCount: 10, arrivalScheduleHash: "a".repeat(64),
    outcome: "improved", baseline, optimized };
function fixture(minutes = 60, trials = 3) {
    const results = Array.from({length: trials}, (_, i) => ({ ...trial, seed: 42+i }));
    return {
        success: true, mode: "synthetic-paired-benchmark", dataSource: "synthetic",
        horizonMinutes: minutes, maxTransfers: 3, forecastStart: "2026-12-18T08:00:00+05:30",
        demandByStation: { S01: 4, S02: 6 },
        plan: {
            baseline: { allocation: { stations } },
            optimized: { allocation: { stations: stations.map(s =>
                ({...s, charged: 5, depleted: 5})) } },
            improvement: { uncoveredDemandBefore: 4, uncoveredDemandAfter: 1 },
            transfers: [{ fromStationId: "S01", toStationId: "S02", batteries: 3 }],
            transfersUsed: 3
        },
        primary: trial, trials: results,
        benchmark: { trials, improved: trials, tied: 0, regressed: 0, preferredPolicy: "optimized", baseline, optimized }
    };
}

it("configures and runs a paired benchmark, then clears stale results on edits", async () => {
    const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
        if (url.endsWith("/simulation/stations")) return new Response(JSON.stringify({ stations, count: 2 }));
        expect(options?.credentials).toBe("include");
        expect(new Headers(options?.headers).get("X-SwapNexus-Request")).toBe("1");
        const body = JSON.parse(String(options?.body));
        expect(body.stations[0].charged).toBe(7);
        expect(body.stations[0].depleted).toBe(3);
        expect(body.maxTransfers).toBe(3);
        expect(body.disruptions[0].factor).toBe(2);
        return new Response(JSON.stringify(fixture(body.minutes, body.trials)));
    });
    vi.stubGlobal("fetch", fetcher);
    render(<NetworkOptimization/>);
    const charged = await screen.findByLabelText("Central charged batteries");
    fireEvent.change(charged, { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText("Disruption (first 15 min)"), { target: { value: "demand-surge" } });
    fireEvent.click(screen.getByRole("button", { name: "Run optimization benchmark" }));
    expect(await screen.findByText("Candidate preferred")).toBeTruthy();
    expect(screen.getByText(/Battery and driver conservation passed/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Virtual exchange plan" })).toBeTruthy();
    expect(screen.getByRole("button",{name:/Central → West/})).toBeTruthy();
    expect(screen.getByLabelText("Mock station map")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Transfer budget"), { target: { value: "2" } });
    expect(screen.queryByText("Candidate preferred")).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
});

it("shows the backend error without displaying invented results", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/simulation/stations")
        ? new Response(JSON.stringify({stations,count:2}))
        : new Response(JSON.stringify({error:"ML forecast service unavailable"}),{status:503})));
    render(<NetworkOptimization/>);
    await screen.findByLabelText("Central charged batteries");
    fireEvent.click(screen.getByRole("button",{name:"Run optimization benchmark"}));
    expect((await screen.findByRole("alert")).textContent).toContain("ML forecast service unavailable");
    expect(screen.queryByRole("heading",{name:"Paired simulation benchmark"})).toBeNull();
});

it("validates malformed optimization responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({success:true}))));
    await expect(runOptimization({ minutes: 60, seed: 42, maxTransfers: 3, trials: 3 }))
        .rejects.toThrow("Invalid optimization response");
});
