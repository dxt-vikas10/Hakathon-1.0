import test from "node:test";
import assert from "node:assert/strict";

import {
    SimulationClock
} from "../src/digitalTwin/clock.js";

import {
    VirtualStation
} from "../src/digitalTwin/station.js";

import {
    ChargingManager
} from "../src/digitalTwin/battery.js";


function setup() {

    const station = new VirtualStation({
        id: "S01",
        name: "Connaught Place",
        capacity: 10,
        charged: 4,
        depleted: 6
    });

    const manager = new ChargingManager(station, {
        chargingSlots: 2,
        chargingMinutes: 30
    });

    return { station, manager };
}


// TEST 1

test("Charging starts correctly", () => {

    const { station, manager } = setup();

    const result = manager.tick(0);

    assert.equal(result.started, 2);
    assert.equal(station.charging, 2);
    assert.equal(station.depleted, 4);

});


// TEST 2

test("Charging slot limit is respected", () => {

    const { station, manager } = setup();

    manager.tick(0);
    manager.tick(10);

    assert.equal(station.charging, 2);
    assert.equal(manager.jobs.length, 2);

});


// TEST 3

test("Batteries do not complete charging early", () => {

    const { station, manager } = setup();

    manager.tick(0);
    manager.tick(29);

    assert.equal(station.charged, 4);
    assert.equal(manager.completedCharges, 0);

});


// TEST 4

test("Completed charging restores inventory", () => {

    const { station, manager } = setup();

    manager.tick(0);

    const result = manager.tick(30);

    assert.equal(result.completed, 2);
    assert.equal(station.charged, 6);
    assert.equal(manager.completedCharges, 2);

});


// TEST 5

test("Freed charging slots are reused", () => {

    const { station, manager } = setup();

    manager.tick(0);
    manager.tick(30);

    assert.equal(station.charging, 2);
    assert.equal(station.depleted, 2);

});


// TEST 6

test("Battery lifecycle preserves total inventory", () => {

    const { station, manager } = setup();

    const clock = new SimulationClock();

    clock.start();

    for (let i = 0; i <= 120; i++) {

        manager.tick(clock.getTime());

        assert.equal(
            station.getInventory().total,
            10
        );

        clock.advance(1);
    }

    assert.equal(station.charged, 10);
    assert.equal(station.charging, 0);
    assert.equal(station.depleted, 0);

});


// TEST 7

test("Offline station starts no new charging jobs", () => {

    const { station, manager } = setup();

    station.setOnline(false);

    manager.tick(0);

    assert.equal(station.charging, 0);
    assert.equal(station.depleted, 6);

});


// TEST 8

test("Charging manager rejects backward time", () => {

    const { manager } = setup();

    manager.tick(20);

    assert.throws(
        () => manager.tick(10),
        /Invalid simulation time/
    );

});


// TEST 9

test("Charging manager rejects invalid duration", () => {

    const { station } = setup();

    assert.throws(
        () => new ChargingManager(station, {
            chargingMinutes: -10
        }),
        /Invalid charging duration/
    );

});


// TEST 10

test("Battery swap and charging work together", () => {

    const { station, manager } = setup();

    manager.tick(0);

    station.processSwap();

    manager.tick(30);

    assert.equal(station.charged, 5);
    assert.equal(station.completedSwaps, 1);
    assert.equal(station.getInventory().total, 10);

});