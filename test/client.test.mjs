import test from "node:test";
import { createBack } from "../public/back.js";
import { findCountries } from "../public/country.js";
import { lobbyLine } from "../public/lobby.js";
import { mapLine } from "../public/map-ask.js";
import { WHEELS, createCoach, wheelSpots, wheelsLine } from "../public/wheels.js";
import { createTimes } from "../public/times.js";
import { createRecord } from "../public/record.js";
import assert from "node:assert/strict";
import { createPhysics, WW, HH, WD } from "../public/physics.js";
import { connectRoom, findMap, interpolateShip, mapSlug, roomUrl, resolvePostRoundControls, resolvePostRoundActionPhase, resolvePostRoundSelection, postRoundActionsActive } from "../public/multiplayer.js";

function world(options = {}) {
  return createPhysics({ mask: new Uint8Array(WW * HH), pads: [], options });
}

test("a crash keeps the score and respawns at home only during play", () => {
  const physics = world();
  const ship = physics.spawn({ x: 200, py: 300, air: true }, "green");
  ship.n = 2;
  ship.x = 0;
  assert.equal(physics.step(ship, 0, 0, 0), "crash");
  assert.equal(physics.step(ship, 0, 0, 0, false), "dead");
  assert.equal(ship.dead, 100);
  for (let frame = 0; frame < 99; frame++) physics.step(ship, 0, 0, 0);
  assert.ok(ship.gy > 300);
  assert.equal(physics.step(ship, 0, 0, 0), "respawn");
  assert.deepEqual([ship.x, ship.y, ship.n, ship.dead], [200, 300, 2, 0]);
});

test("local and remote ships take the short route across a torus seam", () => {
  const physics = world({ torus: true });
  const ship = physics.spawn({ x: WD - 1, py: WD - 1, air: true }, "green");
  ship.vx = ship.vy = 2;
  assert.equal(physics.step(ship, 0, 0, 0), "flying");
  assert.ok(ship.x < 2 && ship.y < 2);
  const remote = { x: WD - 1, y: WD - 1, tx: 1, ty: 1, vx: 0, vy: 0 };
  interpolateShip(remote, true, true);
  assert.ok(remote.x > WD - 1 && remote.y > WD - 1);
});

test("client sends ordered seeds, scopes commands and applies wins without a frame between rounds", () => {
  const maps = [13, 7932].map((seed) => [0, 0, [], null, { seed }]);
  const url = roomUrl("https://example.test", "TEST", "me", maps);
  assert.equal(url.protocol, "wss:");
  assert.equal(url.searchParams.get("catalog"), "1.13.7932");
  const sent = [],
    events = [];
  const ws = { send: (data) => sent.push(JSON.parse(data)) };
  const room = connectRoom(ws, maps, { onOpen() {}, onMessage: (m) => events.push(m) });
  const receive = (m) => ws.onmessage({ data: JSON.stringify(m) });
  ws.onopen();
  receive({ t: "hello", slot: 1 });
  receive({ t: "go", map: 0, rid: 7, wins: [0, 0] });
  for (const t of ["take", "s", "next", "map"]) room.send({ t });
  assert.deepEqual(
    sent.map((m) => m.rid),
    [7, 7, 7, 7],
  );
  receive({ t: "result", rid: 7, winner: 1, wins: [0, 1] });
  receive({ t: "go", map: 1, rid: 8, wins: [0, 1] });
  for (const t of ["s", "took", "result", "go"]) receive({ t, rid: 7, map: 0 });
  assert.deepEqual(
    events.map((m) => m.t),
    ["go", "result", "go"],
  );
  assert.deepEqual(events[1].wins, [1, 0]);
  assert.deepEqual(events[2].wins, [1, 0]);
  assert.equal(room.rid, 8);
});

test("an invite link can name a map", () => {
  const names = ["Seven Seas", "L'Hexagone", "Das U"];
  assert.deepEqual(names.map(mapSlug), ["seven-seas", "lhexagone", "das-u"]);
  names.forEach((name, i) => assert.equal(findMap(names, mapSlug(name)), i));
  for (const typed of ["Seven Seas", "sevenseas", "SEVEN_SEAS"]) assert.equal(findMap(names, typed), 0);
  for (const none of [null, undefined, "", "--", "atlantis"]) assert.equal(findMap(names, none), null);
  const maps = names.map((_, i) => [0, 0, [], null, { seed: i }]);
  assert.equal(roomUrl("https://example.test", "TEST", "me", maps, 0).searchParams.get("map"), "0");
  assert.equal(roomUrl("https://example.test", "TEST", "me", maps).searchParams.has("map"), false);
});

test("post-round controls preserve rotation, disable thrust, and allow next/rematch gestures in every mode", () => {
  const cases = [
    ["keyboard", { keyboard: { l: true, r: false } }],
    ["stick", { aimStick: { l: false, r: true } }],
    ["multi", { multi: { l: true, r: false } }],
    ["slider", { slider: { l: false, r: true } }],
  ];
  for (const [mode, inputs] of cases) {
    const controls = resolvePostRoundControls(mode, inputs);
    assert.equal(controls.t, false, `${mode}: thrust must remain disabled after over`);
    if (mode == "multi") {
      assert.equal(controls.l || controls.r, false, "multi-touch rotation yields to reliable next/rematch gestures after over");
    } else {
      assert.equal(controls.l || controls.r, true, `${mode}: held rotation must remain available after over`);
    }
  }

  assert.equal(resolvePostRoundActionPhase(2999), "steering", "throttle steering for three seconds");
  assert.equal(resolvePostRoundActionPhase(3000), "actions", "buttons appear after three seconds");
  assert.equal(postRoundActionsActive("play", 5000), false, "buttons stay hidden during the next map");
  assert.equal(postRoundActionsActive("over", 2999), false, "buttons stay hidden during post-round steering");
  assert.equal(postRoundActionsActive("over", 3000), true, "buttons appear only after post-round steering");
  assert.equal(resolvePostRoundSelection("ArrowLeft", "next"), "rematch", "left key selects rematch");
  assert.equal(resolvePostRoundSelection("ArrowRight", "rematch"), "next", "right key selects next map");
  assert.equal(resolvePostRoundSelection("Enter", "next"), "next", "Enter activates the current selection");
  assert.equal(resolvePostRoundSelection("Enter"), "next", "Next Map is the default post-round selection");

  for (const mode of ["keyboard", "stick", "multi", "slider"]) {
    assert.equal(resolvePostRoundControls(mode, { keyboard: { t: true }, slider: { t: true }, multi: { t: true }, aimStick: { t: true } }).t, false,
      `${mode}: thrust input cannot survive the post-round state`);
  }
});

test("Seven Seas North Pole wrap reflects y and shifts longitude", () => {
  const physics = world({ wrap: true });
  const ship = physics.spawn({ x: 1000, py: 300, air: true }, "green");
  ship.y = -1;
  ship.vy = -2;
  ship.vx = 0;
  assert.equal(physics.step(ship, 0, 0, 0), "flying");
  assert.ok(ship.y > 0, "ship should reflect down from the North Pole");
  assert.ok(ship.vy > 0, "vertical velocity should reflect");
  assert.equal(ship.x, 1000 + 2016, "longitude should shift by half the world on reflection");
});

test("an unknown online map requires a refresh instead of wrapping to a local map", () => {
  const ws = { close: (code) => ws.onclose({ code }) };
  let reason;
  const room = connectRoom(ws, [{}], {
    onClose: (text) => {
      reason = text;
    },
    onMessage: assert.fail,
  });
  ws.onmessage({ data: JSON.stringify({ t: "go", map: 1, rid: 1, wins: [0, 0] }) });
  assert.match(reason, /refresh/i);
  assert.ok(room.closed && room.full);
});

test("a one-pixel terrain discrepancy cannot crash a parked ship", () => {
  const pad = { x: 1824, py: 1250, x0: 1780, x1: 1868 };
  for (const shift of [-1, 1]) {
    const mask = new Uint8Array(WW * HH);
    mask.fill(1, (pad.py / 2 + shift) * WW);
    const physics = createPhysics({ mask, pads: [pad], options: {} });
    const ship = physics.spawn(pad, "green");
    const parked = { ...ship };
    for (let frame = 0; frame < 600; frame++) {
      assert.equal(physics.step(ship, 0, 0, 0), "landed");
    }
    assert.deepEqual(ship, parked);
  }
});

test("a gentle landing stops drift and relaunches from rest, while a fast impact still crashes", () => {
  const pad = { x: 1824, py: 1250, x0: 1780, x1: 1868 };
  const mask = new Uint8Array(WW * HH);
  mask.fill(1, (pad.py / 2) * WW);
  const physics = createPhysics({ mask, pads: [pad], options: {} });
  const ship = physics.spawn(pad, "green");
  Object.assign(ship, { land: 0, vx: 0.5, vy: 1.1 });
  const fast = { ...ship, vy: 2 };
  assert.equal(physics.step(fast, 0, 0, 0), "crash");
  physics.step(ship, 0, 0, 0);
  assert.ok(ship.land);
  const { x, y } = ship;
  for (let frame = 0; frame < 100; frame++) physics.step(ship, 0, 0, 0);
  assert.deepEqual([ship.x, ship.y, ship.vx, ship.vy], [x, y, 0, 0]);
  physics.step(ship, 0, 0, 1);
  assert.ok(!ship.land && ship.y < y && ship.vy < 0);
});

test("only a waiting player's transition to two peers is a join alert", () => {
  const ws = {};
  const joins = [];
  connectRoom(ws, [], { onMessage: m => joins.push(m.friendJoined) });
  const peers = (n, me, them) => ws.onmessage({ data: JSON.stringify({ t: "peer", n, me, them }) });
  peers(2, true, false); // Joined someone else's lobby.
  peers(1, false, false);
  peers(2, false, true);
  peers(2, false, true); // Duplicate presence update.
  peers(2, true, true);
  peers(1, false, false);
  peers(2, false, true);
  assert.deepEqual(joins, [false, false, true, false, false, false, true]);
});

test("the online line is empty when alone and puts a challenge to you first", () => {
  const cname = (c) => ({ DE: "Germany" })[c];
  const here = { c: "DE", n: "" }, asker = { c: "DE", n: "Ann" };
  const words = (o) => { const { who, text } = lobbyLine(o, cname); return `${who}: ${text}`; };
  assert.equal(lobbyLine({}, cname), null);
  assert.equal(words({ here }), "Germany: Someone is here");
  assert.equal(lobbyLine({ here, asking: here }, cname).kind, "wait");
  assert.equal(words({ here, asking: here, asker }), "Ann: from Germany wants to race");
  assert.equal(words({ asker: here }), "Germany: wants to race");
});

test("the map line names the map, and says so when it's the one you're on", () => {
  const words = (o) => mapLine({ who: "Ann", current: "Sands", ...o })?.text;
  assert.equal(words({}), undefined);
  assert.equal(words({ asker: "Swirl" }), "wants to switch to Swirl");
  assert.equal(words({ asker: "Sands" }), "wants to restart this map");
  assert.equal(words({ asking: "Swirl" }), "has been asked to switch to Swirl\u2026");
  assert.equal(words({ note: "didn't answer" }), "didn't answer");
});

test("the ranking ignores late answers for a map you've left and survives being offline", async () => {
  const waiting = [];
  const times = createTimes({ pid: "player0001", country: () => "DE", fetch: (url, o) => new Promise((ok, no) => waiting.push({ url, o, ok, no })) });
  const reply = (top) => ({ ok: true, json: async () => ({ top }) });
  const first = times.load(13), second = times.load(7932);
  waiting[1].ok(reply([{ c: "FR", f: 900 }]));
  waiting[0].ok(reply([{ c: "IT", f: 800 }]));
  await Promise.all([first, second]);
  assert.deepEqual(times.data.top, [{ c: "FR", f: 900 }]);
  const sent = times.submit(7932, 1000);
  assert.deepEqual(JSON.parse(waiting[2].o.body), { pid: "player0001", c: "DE", f: 1000 });
  waiting[2].no(new Error("offline"));
  await sent;
  assert.deepEqual(times.data.top, [{ c: "FR", f: 900 }]);
});

test("wins and losses are kept per map, survive a reload and add up across tabs", () => {
  const saved = new Map([["sa_record", '{"bot":[7,3],"humans":[1,2]}']]); // totals from before the counts were per map
  const store = { get: (k) => saved.get(k) ?? null, set: (k, v) => saved.set(k, v) };
  const totals = () => JSON.parse(saved.get("sa_record"));
  const one = createRecord(store), two = createRecord(store);
  const none = { bot: [0, 0], humans: [0, 0] };
  assert.deepEqual(one.on(13), none);
  one.add(13, "bot", true);
  two.add(13, "bot", false);
  one.add(7932, "humans", false);
  assert.deepEqual(one.on(13), { bot: [1, 1], humans: [0, 0] });
  assert.deepEqual(createRecord(store).on(7932), { bot: [0, 0], humans: [0, 1] });
  assert.deepEqual(one.on(15851), none);
  assert.deepEqual(totals(), { bot: [8, 4], humans: [1, 3] });
  for (const broken of ["{", "null", "5", '{"13":{"bot":[-1,"x"]}}']) {
    saved.set("sa_record_maps", broken);
    assert.deepEqual(one.on(13), none);
    one.add(13, "bot", true);
    assert.deepEqual(one.on(13).bot, [1, 0]);
  }
});

test("countries are found by any word, without accents, and by their other names", () => {
  const list = [
    { code: "AX", name: "Åland Islands" },
    { code: "DE", name: "Germany", also: ["DE", "Deutschland"] },
    { code: "NE", name: "Niger" },
    { code: "NG", name: "Nigeria" },
    { code: "GB", name: "United Kingdom", also: ["GB", "UK"] },
    { code: "US", name: "United States", also: ["US", "USA"] },
  ];
  const codes = (q) => findCountries(list, q).map((c) => c.code).join(" ");
  assert.equal(codes(" "), "AX DE NE NG GB US");
  assert.equal(codes("aland"), "AX");
  assert.equal(codes("deutsch"), "DE");
  assert.equal(codes("niger"), "NE NG");
  assert.equal(codes("king"), "GB");
  assert.equal(codes("uk"), "GB");
  assert.equal(codes("usa"), "US");
  assert.equal(codes("land"), "", "only from the start of a word");
});

test("training wheels are suggested after many crashes or rough races, and taken down after wins", () => {
  const times = (n, f) => { for (let i = 0; i < n; i++) f(); };
  const coach = createCoach();
  coach.start(0);
  times(7, coach.crash);
  coach.circle();
  times(7, coach.crash);
  assert.equal(coach.offer, null);
  coach.crash();
  assert.equal(coach.offer, 1);
  assert.match(wheelsLine(0, 1).text, /Small/);
  // Two rough races in a row, though not two clean ones that you just lost.
  coach.start(1);
  times(2, () => { coach.finish(false); coach.start(1); });
  assert.equal(coach.offer, null);
  times(2, () => { coach.start(1); times(4, coach.crash); coach.circle(); coach.finish(false); });
  assert.equal(coach.offer, 2);
  // After a no it doesn't bring up larger ones again.
  coach.decline();
  times(20, coach.crash);
  assert.equal(coach.offer, null);
  // Wins take them down, one step at a time. A no puts that off for three more.
  coach.start(1);
  coach.finish(true);
  assert.equal(coach.offer, null);
  coach.finish(true);
  assert.equal(coach.offer, 0);
  assert.match(wheelsLine(1, 0).text, /take them off/);
  coach.decline();
  times(2, () => coach.finish(true));
  assert.equal(coach.offer, null);
  coach.finish(true);
  assert.equal(coach.offer, 0);
  // Nothing beyond either end.
  const top = createCoach();
  top.start(WHEELS.length - 1);
  times(8, top.crash);
  assert.equal(top.offer, null);
  // Whoever skipped the tutorial is offered the largest ones.
  const skipped = createCoach();
  skipped.start(0, true);
  times(8, skipped.crash);
  assert.equal(skipped.offer, WHEELS.length - 1);
  const off = createCoach();
  off.start(0);
  times(5, () => off.finish(true));
  assert.equal(off.offer, null);
});

test("with training wheels the pull and the thrust shrink and nothing else does", () => {
  const mask = new Uint8Array(WW * HH);
  const fly = (options) => {
    const physics = createPhysics({ mask, pads: [], options });
    const s = physics.spawn({ x: 2000, py: 2000, air: 1 }, "x");
    physics.step(s, 0, 0, 1);
    return [physics.gravAt(0, 0)[1], s.vy];
  };
  const [pull, up] = fly({}), [eased, slower] = fly({ ease: [0.5, 0.5] });
  assert.ok(Math.abs(eased - pull / 2) < 1e-9);
  assert.ok(Math.abs(slower - up / 2) < 1e-9);
});

test("Back stays in the game while there is something to go back from, and leaves from the main menu", () => {
  const entries = [null],
    on = {};
  let i = 0,
    wanted = true,
    backs = 0;
  const pop = () => on.popstate(),
    history = {
      get state() {
        return entries[i];
      },
      pushState(s) {
        entries.splice(++i, Infinity, s);
      },
      replaceState(s) {
        entries[i] = s;
      },
      go(n) {
        i += n;
        pop();
      },
    };
  const key = createBack({ wanted: () => wanted, back: () => backs++, history, target: { addEventListener: (t, f) => (on[t] = f) } });
  key.sync();
  assert.equal(i, 0, "nothing is added before a touch or a key");
  on.pointerup();
  on.keydown();
  assert.equal(i, 2);
  history.go(-1);
  history.go(-1);
  assert.equal(backs, 2, "twice in a row, without a touch in between");
  on.pointerup();
  assert.equal(i, 2);
  history.go(-1);
  history.go(1);
  assert.equal(backs, 3, "Forward does nothing");
  wanted = false;
  key.sync();
  assert.equal(i, 0, "the main menu drops the spare entries");
  assert.equal(backs, 3);
});

test("training wheels stop a slow drift into a wall, more so when they're bigger, but not a crash with the nose first", () => {
  const mask = new Uint8Array(WW * HH);
  for (let y = 0; y < HH; y++) mask.fill(1, y * WW + 1100, (y + 1) * WW); // rock from x = 2200 on
  // Drifting at the wall with the nose up, or pointing at it, for ten seconds without gravity.
  const survives = (level, speed, a = -Math.PI / 2) => {
    const physics = createPhysics({ mask, pads: [], options: { ease: [0, 1] }, wheels: wheelSpots(level), bump: WHEELS[level].bump });
    const s = Object.assign(physics.spawn({ x: 2150, py: 2000, air: 1 }, "x"), { a, vx: speed });
    for (let i = 0; i < 600; i++) if (physics.step(s, 0, 0, 0) === "crash") return false;
    assert.ok(s.vx < 0 && s.vx > -speed, "it bounces off more slowly than it came");
    return true;
  };
  const fastest = WHEELS.map((_, level) => {
    let v = 0;
    while (v < 10 && survives(level, v + 0.1)) v += 0.1;
    return v;
  });
  assert.equal(fastest[0], 0);
  for (let i = 1; i < fastest.length; i++) assert.ok(fastest[i] > fastest[i - 1] + 0.2, String(fastest));
  assert.ok(fastest[1] > 1 && fastest[3] < 4, String(fastest));
  assert.equal(survives(3, 1, 0), false);
});
