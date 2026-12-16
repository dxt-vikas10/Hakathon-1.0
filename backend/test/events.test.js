import test from "node:test";
import assert from "node:assert/strict";

import {
    EventQueue,
    DriverWaitingQueue
} from "../src/digitalTwin/events.js";

import {
    VirtualStation
} from "../src/digitalTwin/station.js";

import {
    ChargingManager
} from "../src/digitalTwin/battery.js";


function setup(charged = 2) {

    const station = new VirtualStation({
        id: "S01",
        name: "Connaught Place",
        capacity: 10,
        charged,
        depleted: 10 - charged
    });

    const queue = new DriverWaitingQueue(
        station,
        { maxWaitMinutes: 20 }
    );

    return { station, queue };
}


function driver(id, minute = 0) {

    return {
        driverId: id,
        stationId: "S01",
        arrivalMinute: minute,
        status: "scheduled"
    };
}


// TEST 1

test("Events are released in chronological order", () => {

    const events = new EventQueue();

    events.schedule({
        type: "arrival",
        minute: 10
    });

    events.schedule({
        type: "arrival",
        minute: 5
    });

    const ready = events.drain(10);

    assert.deepEqual(
        ready.map(event => event.minute),
        [5, 10]
    );

});


// TEST 2

test("Future events remain scheduled", () => {

    const events = new EventQueue();

    events.schedule({
        type: "arrival",
        minute: 20
    });

    assert.equal(events.drain(10).length, 0);
    assert.equal(events.getState().pendingEvents, 1);
    assert.equal(events.drain(20).length, 1);
    assert.equal(events.drain(21).length, 0);

});


// TEST 3

test("Event queue rejects events in the past", () => {

    const events = new EventQueue();

    events.drain(10);

    assert.throws(() => {

        events.schedule({
            type: "arrival",
            minute: 5
        });

    }, /Invalid simulation event/);

});


// TEST 4

test("Driver receives immediate service", () => {

    const { station, queue } = setup();

    queue.enqueue(driver("D01"));

    const result = queue.process(0);

    assert.equal(result.served.length, 1);
    assert.equal(result.served[0].waitMinutes, 0);
    assert.equal(station.charged, 1);
    assert.equal(queue.getState().waiting, 0);

});


// TEST 5

test("Drivers are served in FIFO order", () => {

    const { queue } = setup(1);

    queue.enqueue(driver("D02", 2));
    queue.enqueue(driver("D01", 0));

    const result = queue.process(2);

    assert.equal(
        result.served[0].driverId,
        "D01"
    );

    assert.equal(result.waiting, 1);

});


// TEST 6

test("Stockout creates waiting requests", () => {

    const { station, queue } = setup(0);

    queue.enqueue(driver("D01"));

    const result = queue.process(5);

    assert.equal(result.served.length, 0);
    assert.equal(result.waiting, 1);
    assert.equal(station.unservedSwaps, 0);

});


// TEST 7

test("Charging completion serves waiting drivers", () => {

    const { station, queue } = setup(0);

    const manager = new ChargingManager(station, {
        chargingSlots: 1,
        chargingMinutes: 10
    });

    manager.tick(0);

    queue.enqueue(driver("D01"));

    queue.process(0);

    manager.tick(10);

    const result = queue.process(10);

    assert.equal(result.served.length, 1);
    assert.equal(result.served[0].waitMinutes, 10);
    assert.equal(station.getInventory().total, 10);
    assert.equal(station.unservedSwaps, 0);

});


// TEST 8

test("Expired drivers are counted exactly once", () => {

    const { station, queue } = setup(0);

    queue.enqueue(driver("D01"));

    queue.process(19);

    const result = queue.process(20);

    assert.equal(result.expired.length, 1);
    assert.equal(result.waiting, 0);
    assert.equal(station.unservedSwaps, 1);

    queue.process(25);

    assert.equal(station.unservedSwaps, 1);

});


// TEST 9

test("Offline station serves drivers after recovery", () => {

    const { station, queue } = setup();

    station.setOnline(false);

    queue.enqueue(driver("D01"));

    assert.equal(queue.process(5).waiting, 1);

    station.setOnline(true);

    const result = queue.process(10);

    assert.equal(result.served.length, 1);
    assert.equal(result.served[0].waitMinutes, 10);

});


// TEST 10

test("Duplicate driver requests are rejected", () => {

    const { queue } = setup();

    queue.enqueue(driver("D01"));

    assert.throws(
        () => queue.enqueue(driver("D01")),
        /Duplicate driver/
    );

});


// TEST 11

test("Drivers cannot be served before arrival", () => {

    const { station, queue } = setup();

    queue.enqueue(driver("D01", 10));

    const result = queue.process(5);

    assert.equal(result.served.length, 0);
    assert.equal(station.charged, 2);

    assert.equal(queue.process(10).served.length, 1);

});


// TEST 12

test("Queue calculates average waiting time", () => {

    const { queue } = setup(2);

    queue.enqueue(driver("D01", 0));
    queue.enqueue(driver("D02", 5));

    queue.process(10);

    const state = queue.getState();

    assert.equal(state.served, 2);
    assert.equal(state.totalWaitMinutes, 15);
    assert.equal(state.averageWaitMinutes, 7.5);

});