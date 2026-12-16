import test from "node:test";
import assert from "node:assert/strict";

import {
    VirtualStation
} from "../src/digitalTwin/station.js";


function createStation() {

    return new VirtualStation({
        id: "S01",
        name: "Connaught Place",
        capacity: 10,
        charged: 8,
        depleted: 2
    });

}


// TEST 1

test("Station initializes correctly", () => {

    const station = createStation();

    assert.equal(station.id, "S01");
    assert.equal(station.charged, 8);
    assert.equal(station.depleted, 2);
    assert.equal(station.online, true);

});


// TEST 2

test("Successful battery swap updates inventory", () => {

    const station = createStation();

    const result = station.processSwap();

    assert.equal(result.success, true);
    assert.equal(station.charged, 7);
    assert.equal(station.depleted, 3);
    assert.equal(station.completedSwaps, 1);

});


// TEST 3

test("Battery swaps preserve total inventory", () => {

    const station = createStation();

    for (let i = 0; i < 5; i++) {
        station.processSwap();
    }

    assert.equal(station.getInventory().total, 10);

});


// TEST 4

test("Station rejects requests during stockout", () => {

    const station = createStation();

    for (let i = 0; i < 8; i++) {
        station.processSwap();
    }

    const result = station.processSwap();

    assert.equal(result.success, false);
    assert.equal(result.reason, "Battery stockout");
    assert.equal(station.charged, 0);
    assert.equal(station.unservedSwaps, 1);

});


// TEST 5

test("Offline station rejects driver requests", () => {

    const station = createStation();

    station.setOnline(false);

    const result = station.processSwap();

    assert.equal(result.success, false);
    assert.equal(result.reason, "Station offline");
    assert.equal(station.charged, 8);

});


// TEST 6

test("Offline station can restore operations", () => {

    const station = createStation();

    station.setOnline(false);
    station.setOnline(true);

    assert.equal(station.processSwap().success, true);

});


// TEST 7

test("Station calculates battery availability", () => {

    const station = createStation();

    assert.equal(station.getAvailability(), 0.8);

});


// TEST 8

test("Station calculates request service rate", () => {

    const station = createStation();

    for (let i = 0; i < 10; i++) {
        station.processSwap();
    }

    assert.equal(station.completedSwaps, 8);
    assert.equal(station.unservedSwaps, 2);
    assert.equal(station.getServiceRate(), 0.8);

});


// TEST 9

test("Station rejects invalid capacity", () => {

    assert.throws(() => {

        new VirtualStation({
            id: "S02",
            name: "Test Station",
            capacity: 5,
            charged: 10
        });

    }, /Capacity exceeded/);

});


// TEST 10

test("Station rejects negative inventory", () => {

    assert.throws(() => {

        new VirtualStation({
            id: "S02",
            name: "Test Station",
            capacity: 10,
            charged: -1
        });

    }, /Invalid inventory/);

});


// TEST 11

test("Station returns complete state", () => {

    const station = createStation();

    const state = station.getState();

    assert.equal(state.id, "S01");
    assert.equal(state.inventory.capacity, 10);
    assert.equal(state.availability, 0.8);
    assert.equal(state.serviceRate, null);

});