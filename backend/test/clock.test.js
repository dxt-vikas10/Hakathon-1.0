import test from "node:test";
import assert from "node:assert/strict";

import {
    SimulationClock
} from "../src/digitalTwin/clock.js";


test("Clock starts at zero", () => {

    const clock = new SimulationClock();

    assert.equal(clock.getTime(), 0);
    assert.equal(clock.running, false);

});


test("Clock advances correctly", () => {

    const clock = new SimulationClock();

    clock.start();
    clock.advance(15);
    clock.advance(30);

    assert.equal(clock.getTime(), 45);

});


test("Paused clock does not advance", () => {

    const clock = new SimulationClock();

    clock.start();
    clock.advance(10);

    clock.pause();
    clock.advance(20);

    assert.equal(clock.getTime(), 10);

});


test("Clock formats time correctly", () => {

    const clock = new SimulationClock();

    clock.start();
    clock.advance(125);

    assert.equal(
        clock.getFormattedTime(),
        "02:05"
    );

});


test("Clock resets correctly", () => {

    const clock = new SimulationClock();

    clock.start();
    clock.advance(60);
    clock.reset();

    assert.equal(clock.getTime(), 0);
    assert.equal(clock.running, false);

});


test("Clock rejects negative time intervals", () => {

    const clock = new SimulationClock();

    clock.start();

    assert.throws(
        () => clock.advance(-5),
        /Invalid time interval/
    );

});