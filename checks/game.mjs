import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://localhost") return route.abort();
    const path = fileURLToPath(new URL("../public" + url.pathname, import.meta.url));
    return route.fulfill({ path });
  });
  // Run the game clock manually so a six-minute race takes only a few seconds.
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => {};
    // The same luck every time. On Fission, ships split by themselves.
    let n = 1;
    Math.random = () => (n = (n * 16807) % 2147483647) / 2147483647;
  });
  await page.goto("http://localhost/index.html");
  assert.deepEqual(errors, []);
  const races = await page.evaluate(async () => {
    const game = await import("/game.js");
    const probe = document.createElement("canvas").getContext("2d");
    return MAPS.map((map, i) => {
      game.changeMap(i);
      game.draw();
      const { physics, pads, openPath } = game;
      for (const pad of pads) {
        const label = NAMES[i] + " pad " + pad.mx + "," + pad.my;
        // Sample both sides of the visible edge and the rebuilt collision mask,
        // including the first and last columns and the upside-down pads.
        for (let along = 0.5 - pad.hw; along < pad.hw; along++) {
          for (const side of [-1, 1]) {
            // A pad on a wall (pad.side) runs down instead of across.
            const x = pad.side ? pad.mx - side * pad.side * 0.05 : pad.mx + along;
            const y = pad.side ? pad.my + along : pad.my + side * physics.GD * 0.05;
            const open = probe.isPointInPath(openPath, x, y, "evenodd");
            if (open !== (side < 0) || Boolean(physics.solid(x * 2, y * 2)) !== (side > 0)) {
              throw new Error(label + " is uneven at " + x + "," + y);
            }
          }
        }
        if (NAMES[i] === "All Hallows") {
          // The pumpkin should meet both ends of the strip without a vertical step.
          for (const side of [-1, 1]) {
            const x = pad.mx + side * (pad.hw + 0.5);
            if (!probe.isPointInPath(openPath, x, pad.my - 0.25, "evenodd") ||
                probe.isPointInPath(openPath, x, pad.my + 0.25, "evenodd")) {
              throw new Error(label + " has a step at x=" + x);
            }
          }
        }
        if (map[4].wide && pad === pads[0]) {
          if (pad.hw <= 35) throw new Error(label + " is no wider than a standard pad");
          // A straight wall meets each end. A step or crag would cross one of
          // these rays between the corner and the surrounding slope.
          for (const side of [-1, 1]) {
            const edge = pad.mx + side * pad.hw;
            for (let deg = 5; deg < 360; deg += 10) {
              const a = deg * Math.PI / 180;
              const open = (r) => probe.isPointInPath(openPath, edge + r * Math.cos(a), pad.my + r * Math.sin(a), "evenodd");
              if (open(1) !== open(10)) throw new Error(label + " has a step near x=" + edge);
            }
          }
        }
        const ship = physics.spawn(pad, "green");
        const { x, y, a } = ship;
        for (let frame = 0; frame < 60 * 60; frame++) {
          physics.step(ship, 0, 0, 0);
          if (ship.dead || !ship.land || ship.x !== x || ship.y !== y || ship.a !== a || ship.vx || ship.vy) {
            throw new Error(label + " moved or crashed while parked at frame " + frame);
          }
        }
        for (let frame = 0; frame < 15; frame++) {
          physics.step(ship, 0, 0, 1);
          if (ship.dead || ship.land || (pad.side ? -ship.vx * pad.side : ship.vy * physics.GD) >= 0) {
            throw new Error(label + " failed to lift off at frame " + frame);
          }
        }
      }
      for (let frame = 0; frame < 6 * 60 * 60 && game.state === "play"; frame++) game.update();
      return {
        name: NAMES[i],
        pads: pads.length,
        score: game.P2.n,
        need: game.need,
        circles: game.circ.length,
        expected: map[4].circ?.length ?? 13,
      };
    });
  });
  // On Fission, ships that touch fly on and each makes a grey ship, a circle makes one too, and a circle that a grey ship collects moves and counts for nobody.
  const fission = await page.evaluate(async () => {
    const game = await import("/game.js");
    const { random } = Math;
    game.changeMap(NAMES.indexOf("Fission"));
    for (let i = 0; i < 180; i++) game.update();
    Math.random = () => 0.5; // no ship splits by itself
    const { P1, P2, circ, fission } = game;
    const greys = () => fission.greys.length;
    Object.assign(P1, { x: 2000, y: 2200, vx: 1 });
    Object.assign(P2, { x: 2020, y: 2200, vx: -1 });
    game.update();
    const counts = [greys()];
    const through = P1.vx > 0.9 && P2.vx < -0.9;
    Object.assign(P1, { x: circ[0].x, y: circ[0].y, vx: 0, vy: 0 });
    game.update();
    counts.push(greys());
    const c = circ[1], { x, y } = c;
    Math.random = () => 0.1 + 0.9 * random(); // a random place for the circle, but still no ship splits by itself
    Object.assign(fission.greys[0], { x, y, vx: 0, vy: 0 });
    game.update();
    counts.push(greys());
    const moved = [c.x !== x || c.y !== y, !!c.t, P1.n, P2.n];
    for (const s of [...fission.greys]) Object.assign(s, { x: 10, y: 10 });
    game.update();
    game.draw();
    const left = greys();
    Math.random = () => 0.5;
    Object.assign(P1, { x: 1195, y: 1600 }); // a player crashes, and two grey ships come out of it
    Object.assign(P2, { x: 2000, y: 2200, vx: 0, vy: 0 });
    game.update();
    const burst = [P1.dead > 0, greys()];
    // Control rods are walls too, but nothing comes out of a crash there, from whichever side and whichever way the ship points.
    let atRods = 0;
    for (const [x, y, w, h] of MAPS[NAMES.indexOf("Fission")][4].fission.rods)
      for (const side of [-1, 1])
        for (let a = 0; a < 6; a++) {
          const s = { x: (side < 0 ? x : x + w) * 2 + side * 40, y: (y + h) * 2 - 60, vx: -side * 4, vy: 0, a, dead: 0 };
          for (let i = 0; i < 30 && !s.dead; i++) game.physics.step(s, 0, 0, 0);
          fission.burst(s);
          if (s.dead) atRods++;
        }
    const calm = [atRods, greys()];
    game.changeMap(NAMES.indexOf("Fission"));
    for (let i = 0; i < 180; i++) game.update();
    let met = false; // they start flying at each other
    for (let i = 0; i < 60; i++) {
      game.update();
      if (Math.hypot(game.P1.x - game.P2.x, game.P1.y - game.P2.y) < 30) met = true;
    }
    Math.random = random;
    // After a crash, they launch from the pad.
    const parked = (s) => !!s.land && s.pad === game.pads[0] && s.x === 2016;
    Object.assign(game.P1, { x: 1195, y: 1600 });
    for (let i = 0; i < 102; i++) game.update();
    const pad = parked(game.P1);
    return { counts, through, moved, left, burst, calm, met, pad };
  });
  assert.deepEqual(fission.counts, [2, 3, 4]);
  assert.ok(fission.through);
  assert.deepEqual(fission.moved, [true, false, 1, 0]);
  assert.equal(fission.left, 0, "a grey ship that crashes is gone");
  assert.deepEqual(fission.burst, [true, 2]);
  assert.deepEqual(fission.calm, [84, 2]);
  assert.ok(fission.met);
  assert.ok(fission.pad);
  // On Penrose, the bot turns the world for closer circles, instead of first collecting all that are on.
  const left = await page.evaluate(async () => {
    const game = await import("/game.js");
    game.changeMap(NAMES.indexOf("Penrose"));
    const on = () => game.circ.filter((c) => !c.t && !c.off);
    const [{ side }] = on();
    let before;
    for (let frame = 0; frame < 6 * 60 * 60 && game.state === "play"; frame++) {
      before = on().length;
      game.update();
      if (game.circ.some((c) => !c.off && c.side !== side)) return before;
    }
    return 0;
  });
  assert.ok(left > 0, "the bot leaves circles behind when others are closer");
  // The ship stays at the centre of the screen in every corner of every map, and beyond the North Pole there is only ocean.
  const camera = await page.evaluate(async () => {
    const game = await import("/game.js");
    const g = document.getElementById("c").getContext("2d");
    const problems = [];
    MAPS.forEach((map, i) => {
      game.changeMap(i);
      const { P1 } = game;
      for (const x of [30, 2016, 4002])
        for (const y of [30, 2016, 4002]) {
          Object.assign(P1, { x, y });
          game.draw();
          if (x - game.camx !== game.W / 2 || y - game.camy !== game.H / 2) problems.push(`${NAMES[i]}: off centre at ${x},${y}`);
        }
      if (!map[4].wrap) return;
      const scale = g.canvas.height / game.H;
      const ocean = (label) => {
        // Sample the left half between the score and the ship, above the pole.
        const pole = -game.camy;
        for (let y = 100; y < pole - 2; y += 5) {
          const [r, gr, b] = g.getImageData(Math.round(20 * scale), Math.round(y * scale), 1, 1).data;
          if (r || gr || b) return problems.push(`${NAMES[i]}: land beyond the pole ${label}`);
        }
      };
      for (let x = 0; x < 4032; x += 252) {
        Object.assign(P1, { x, y: 30, dead: 0 });
        game.draw();
        ocean("in flight at x=" + x);
        Object.assign(P1, { dead: 50, gx: x, gy: -150 }); // a wreck drifting over the pole
        game.draw();
        ocean("after a crash at x=" + x);
        P1.dead = 0;
      }
    });
    return problems;
  });
  assert.deepEqual(camera, []);
  console.log("Checked that the ship stays centred at the map edges and that the North Pole is open ocean.");
  // On a tile map, the pattern goes on past every edge, but the edge itself is still a wall.
  await page.setViewportSize({ width: 2400, height: 800 });
  // The game hears about the new size a moment later.
  await page.waitForFunction(() => document.getElementById("c").style.width === "2400px", null, { polling: 20, timeout: 5000 });
  const tiles = await page.evaluate(async () => {
    const game = await import("/game.js");
    const g = document.getElementById("c").getContext("2d");
    const problems = [];
    MAPS.forEach((map, i) => {
      if (!map[4].tile) return;
      game.changeMap(i);
      const { P1, physics } = game;
      for (const [side, x, y] of [["left", 0, 2016], ["right", 4031, 2016], ["top", 2016, 0], ["bottom", 2016, 4031]]) {
        Object.assign(P1, { x, y });
        game.draw();
        const scale = g.canvas.height / game.H;
        const horizontal = side === "left" || side === "right";
        const sign = side === "left" || side === "top" ? -1 : 1;
        // Tunnels and rock both show up beyond the edge, clear of the score and the minimap. Look at several strips,
        // from the furthest inwards, because a single one can fall entirely inside one of the big stars.
        const far = (horizontal ? game.W : game.H) / 2 - 30;
        let open = 0,
          rock = 0;
        for (let k = -200; k <= 200; k += 4) {
          for (let d = far; d > Math.max(60, far - 600); d -= 60) {
            const px = game.W / 2 + (horizontal ? sign * d : k),
              py = game.H / 2 + (horizontal ? k : sign * d);
            const [r, gr, b] = g.getImageData(Math.round(px * scale), Math.round(py * scale), 1, 1).data;
            if (r + gr + b) rock++;
            else open++;
          }
          if (!physics.solid(x + (horizontal ? sign * 2 : k), y + (horizontal ? k : sign * 2))) problems.push(`${NAMES[i]}: ${side} edge is open`);
        }
        if (!open || !rock) problems.push(`${NAMES[i]}: pattern stops beyond the ${side} edge`);
      }
    });
    return problems;
  });
  assert.deepEqual(tiles, []);
  console.log("Checked that tile maps carry on beyond their edges.");
  // On a dim map the walls stay well below the brightness of pads and circles, in flight and on the minimap.
  const bright = await page.evaluate(async () => {
    const game = await import("/game.js");
    const canvas = document.getElementById("c");
    const problems = [];
    MAPS.forEach((map, i) => {
      if (!map[4].dim) return;
      game.changeMap(i);
      const { P1, pads, circ } = game;
      const scale = canvas.height / game.H;
      let walls = 0;
      // Look around the ship in several places, away from its own outline and from any pad or circle.
      for (let x = 400; x < 4032; x += 500)
        for (let y = 400; y < 4032; y += 500) {
          if ([...pads.map((p) => [p.x, p.py]), ...circ.map((c) => [c.x, c.y])].some(([a, b]) => Math.hypot(a - x, b - y) < 260)) continue;
          Object.assign(P1, { x, y });
          game.draw();
          const { data } = canvas.getContext("2d").getImageData((game.W / 2 - 100) * scale, (game.H / 2 + 30) * scale, 200 * scale, 60 * scale);
          let max = 0;
          for (let k = 0; k < data.length; k += 4) max = Math.max(max, data[k], data[k + 1], data[k + 2]);
          if (max > 100) walls++;
          if (max > 215) problems.push(`${NAMES[i]}: bright wall near ${x},${y}`);
        }
      if (!walls) problems.push(`${NAMES[i]}: saw no walls`);
    });
    return problems;
  });
  assert.deepEqual(bright, []);
  console.log("Checked that dim maps keep their walls quieter than pads and circles.");
  // Restart, the first line of the menu against the bot, flies the same map again without counting a loss.
  const restarted = await page.evaluate(async () => {
    const game = await import("/game.js");
    const press = (code) => dispatchEvent(new KeyboardEvent("keydown", { code }));
    const before = localStorage.getItem("sa_record");
    game.changeMap(0);
    const circles = game.circ.length;
    game.P2.n = 3;
    ["KeyM", "Enter"].forEach(press);
    return [game.mode, game.state, game.P2.n, game.circ.length === circles, localStorage.getItem("sa_record") === before];
  });
  assert.deepEqual(restarted, ["bot", "play", 0, true, true]);
  console.log("Restarting against the bot starts over and counts for nothing.");
  // A map with a vary option is different every time, Restart included, and the bot can finish each version.
  const mazes = await page.evaluate(async () => {
    const game = await import("/game.js");
    const press = (code) => dispatchEvent(new KeyboardEvent("keydown", { code }));
    const shape = () => JSON.stringify(game.circ.map((c) => [c.x, c.y]));
    const seen = [], stalled = [];
    MAPS.forEach((map, i) => {
      if (!map[4].vary) return;
      game.changeMap(i);
      for (let k = 0; k < 8; k++) {
        seen.push(shape());
        if (game.pads.length !== map[4].pads) stalled.push(`${NAMES[i]}: ${game.pads.length} pads`);
        for (let frame = 0; frame < 6 * 60 * 60 && game.state === "play"; frame++) game.update();
        if (game.P2.n < game.need) stalled.push(`${NAMES[i]}: bot at ${game.P2.n}/${game.need} with circles ${shape()}`);
        game.changeMap(i);
        ["KeyM", "Enter"].forEach(press);
      }
    });
    return { seen, stalled };
  });
  assert.deepEqual(mazes.stalled, []);
  assert.equal(new Set(mazes.seen).size, mazes.seen.length);
  console.log(`Bot finished ${mazes.seen.length} different mazes.`);
  // A time trial takes every circle, and on a map with the alone option, those are other circles than in a race.
  const solo = await browser.newPage();
  solo.on("pageerror", (e) => errors.push(e.message));
  await solo.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://localhost" || url.pathname === "/times") return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL("../public" + url.pathname, import.meta.url)) });
  });
  await solo.addInitScript(() => {
    localStorage.setItem("sa_country", "DE");
    localStorage.setItem("sa_tutorial", "done");
    window.requestAnimationFrame = () => {};
  });
  for (const [name, circles] of [["42", 42], ["seven-seas", 9]]) {
    await solo.goto(`http://localhost/index.html?mode=time&map=${name}`);
    const caught = await solo.evaluate(async () => {
      const game = await import("/game.js");
      for (let frame = 0; frame < 1000 && game.state === "play"; frame++) {
        const c = game.circ.find((c) => !c.t);
        Object.assign(game.P1, { x: c.x, y: c.y, vx: 0, vy: 0, land: 0 });
        game.update();
      }
      return [game.mode, game.state, game.P1.n, game.circ.length];
    });
    assert.deepEqual(caught, ["time", "over", circles, circles], name);
  }
  console.log("A time trial takes every circle, which on 42 are 42.");
  assert.ok(races.length > 0);
  for (const race of races) {
    assert.equal(race.circles, race.expected, race.name);
    assert.ok(race.score >= race.need, `${race.name}: bot stalled at ${race.score}/${race.need}`);
  }
  assert.deepEqual(errors, []);
  console.log(`Checked alignment, idle stability and takeoff on ${races.reduce((total, race) => total + race.pads, 0)} pads.`);
  console.log(`Bot finished all ${races.length} races against an idle player.`);
} finally {
  await browser.close();
}
