import { createBack } from "./back.js";
import { createCountryPicker } from "./country.js";
import { createJoinAlerts } from "./join-alerts.js";
import { atRod, bounce, createContacts, decays, pieces, splits } from "./fission.js";
import { createLobby } from "./lobby.js";
import { createMapAsk } from "./map-ask.js";
import { createNavigation } from "./navigation.js";
import { inCrossing, sideOf } from "./forms.js";
import { WW, HH, WD, HULL, createPhysics } from "./physics.js";
import { connectRoom, roomUrl, mapSlug, findMap, lobbyUrl, interpolateShip, resolvePostRoundActionPhase, resolvePostRoundSelection, postRoundActionsActive } from "./multiplayer.js";
import { createTimes } from "./times.js";
import { createRecord } from "./record.js";
import { CAVE, STEPS, LAND, LANDED, RACE, RACE_CIRCLES, STEERING, crashNote, slowBot } from "./tutorial.js";
let W = 800,
  H = 600,
  S = 1,
  mini = null,
  selKey = "";
const cv = document.getElementById("c"),
  g = cv.getContext("2d"),
  cs = document.getElementById("cs"),
  padEl = document.getElementById("pad"),
  multiEl = document.getElementById("multi"),
  postActions = document.getElementById("post-actions"),
  postRematch = document.getElementById("post-rematch"),
  postNext = document.getElementById("post-next"),
  TOUCH = matchMedia("(any-pointer: coarse)").matches,
  AIM_R = 96,
  AIM_DEAD = 10,
  AIM_BOTTOM_FRAC = 0.2,
  AIM_FIRE = (60 * Math.PI) / 180,
  AIM_LIFT = 20;
let aim = null,
  aimSilence = 0;
const EXP = {
  count: 300,
  carry: 1,
  minSpeed: 0,
  maxSpeed: 4,
  curve: 1.6,
  trail: 2,
  thin: 1.5,
  thick: 2.5,
  flashSize: 46,
  flashFrames: 10,
};
const MAP_ORDER = NAMES.map((_, i) => i).sort((a, b) => NAMES[a].localeCompare(NAMES[b]));
// Fill the window. W x H is the visible world in game pixels: the short side shows 600-900 of them, so phones see
// what they always did, bigger screens see more of the cave, and beyond that everything just gets larger.
// The canvas gets as many pixels as the screen really has (devicePixelRatio, capped), so lines stay crisp.
function fit() {
  const rs = getComputedStyle(document.documentElement),
    inset = parseFloat(rs.paddingTop) + parseFloat(rs.paddingBottom) || 0,
    bh = padEl.offsetHeight ? padEl.offsetHeight + 20 : 0,
    vv = window.visualViewport,
    cw = Math.round(vv ? vv.width : innerWidth),
    ch = Math.max(240, Math.round((vv ? vv.height : innerHeight) - inset - bh)),
    sh = Math.min(cw, ch),
    Z = sh / Math.min(900, Math.max(600, sh));
  W = Math.round(cw / Z);
  H = Math.round(ch / Z);
  S = Z * Math.min(3, devicePixelRatio || 1, Math.sqrt(6e6 / (cw * ch)));
  cv.width = Math.round(W * S);
  cv.height = Math.round(H * S);
  cv.style.width = cw + "px";
  cv.style.height = ch + "px";
  mini = null;
  selKey = "";
}
// Phones report the new size late when going fullscreen or rotating, so measure again a few times after.
const refit = () => {
  fit();
  [100, 300, 700].forEach((t) => setTimeout(fit, t));
};
addEventListener("resize", refit);
addEventListener("orientationchange", refit);
document.addEventListener("fullscreenchange", refit);
document.addEventListener("webkitfullscreenchange", refit);
if (window.visualViewport) visualViewport.addEventListener("resize", refit);
fit();
// Fullscreen (desktop, Android, iPad; iPhones get it via "Add to Home Screen"). Browsers only allow it from a click/tap or key.
const DE = document.documentElement,
  isFS = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const fsOK = !!(DE.requestFullscreen || DE.webkitRequestFullscreen);
let fsLeft = false;
function toggleFS() {
  const d = document;
  fsLeft = isFS(); // with the button or the key
  try {
    if (isFS()) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else {
      const r = (DE.requestFullscreen || DE.webkitRequestFullscreen).call(DE, { navigationUI: "hide" });
      if (r && r.catch) r.catch(() => {});
    }
  } catch (e) {}
}
// On a phone in fullscreen, Android's Back leaves fullscreen and the page hears nothing else, so open the menu here.
document.addEventListener("fullscreenchange", () => {
  if (isFS()) return;
  if (TOUCH && !fsLeft && !overlay) openOverlay();
  fsLeft = false;
});
// During a race it's one of the two buttons below the minimap, elsewhere it's in the bottom right corner.
function onFSButton(e) {
  if (!fsOK || !e || e.clientX == null) return false;
  const [x, y] = cpos(e);
  if (overlay) {
    const b = overlayBox(); // it may cover the button in a small window
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return false;
  }
  return inRace() ? inSquare(x, y, fsSquare()) : x > W - 64 && y > H - 64;
}
// On the click and not when the finger comes down: browsers don't count that as a tap yet and may refuse.
for (const el of [cv, multiEl])
  el.addEventListener("click", (e) => {
    if (performance.now() < aimSilence) return;
    if (onFSButton(e)) toggleFS();
  });
function fsIcon() {
  if (!fsOK) return;
  let x = W - 44,
    y = H - 44,
    s = 28,
    k = 9;
  const f = isFS();
  if (inRace()) {
    const b = fsSquare();
    drawSquare(b);
    s = b.size * 0.46;
    k = s * 0.32;
    x = b.x + (b.size - s) / 2;
    y = b.y + (b.size - s) / 2;
  }
  g.globalAlpha = inRace() ? 1 : 0.6;
  g.strokeStyle = inRace() ? "#e6e9ff" : "#cfd2ff";
  g.lineWidth = 2.5;
  g.beginPath();
  for (const [cx, cy, dx, dy] of [
    [x, y, 1, 1],
    [x + s, y, -1, 1],
    [x, y + s, 1, -1],
    [x + s, y + s, -1, -1],
  ])
    // four corner brackets: pointing out = enter, in = exit
    if (!f) {
      g.moveTo(cx + dx * k, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + dy * k);
    } else {
      g.moveTo(cx, cy + dy * k);
      g.lineTo(cx + dx * k, cy + dy * k);
      g.lineTo(cx + dx * k, cy);
    }
  g.stroke();
  g.globalAlpha = 1;
}
const roomOf = (s) =>
  String(s || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
// During a race, the menu and fullscreen buttons are squares below the minimap, in the map's colours, one at each end so
// that a thumb doesn't hit the wrong one. A tap on the minimap opens the menu too.
const inRace = () => state == "play" || state == "over";
function squareAt(right) {
  const size = Math.max(38, (37 * W) / cv.getBoundingClientRect().width); // at least 37 px on the page
  return { x: right ? W - 8 - size : W - MW - 8, y: MW + 17, size };
}
const menuSquare = () => squareAt(true),
  fsSquare = () => squareAt(false);
const inSquare = (x, y, b) => x >= b.x - 8 && x <= b.x + b.size + 8 && y >= b.y - 8 && y <= b.y + b.size + 8;
function onMenuButton(e) {
  if (!inRace() || overlay || !e || e.clientX == null) return false;
  const [x, y] = cpos(e);
  return inSquare(x, y, menuSquare()) || (x >= W - MW - 8 && y <= MW + 8);
}
function drawSquare({ x, y, size }) {
  g.globalAlpha = 0.85; // like the minimap
  g.fillStyle = FORMS ? FORMS.miniWall : RKm;
  g.fillRect(x, y, size, size);
  g.globalAlpha = 1;
  g.strokeStyle = "#556";
  g.lineWidth = 1;
  g.strokeRect(x, y, size, size);
}
function menuIcon() {
  if (!inRace()) return;
  const b = menuSquare(),
    x = b.x + b.size / 2,
    y = b.y + b.size / 2,
    r = b.size * 0.26;
  drawSquare(b);
  g.strokeStyle = "#e6e9ff";
  g.lineWidth = 2.5;
  g.beginPath();
  for (const d of [-0.7, 0, 0.7]) {
    g.moveTo(x - r, y + r * d);
    g.lineTo(x + r, y + r * d);
  }
  g.stroke();
}
function back() {
  if (overlay) {
    overlayBack();
  } else if (state == "join") {
    backKey.forgetLink(location.pathname + location.hash);
    state = "menu";
  } else if (state == "settings" || state == "fame") toMenu(state);
  else if (state == "play" || state == "over") openOverlay();
  else leave();
}
// What the browser's Back does. In the main menu, or while you're picking a country, it leaves the page.
const backKey = createBack({ wanted: () => state != "menu" && !picking(), back });
const oy = () => (H - 600) / 2;
// Countries: ISO codes; names come from the browser.
const CC =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW".split(
    " ",
  );
let DN = null;
try {
  DN = new Intl.DisplayNames(["en"], { type: "region" });
} catch (e) {}
const cname = (c) => {
    try {
      return (DN && DN.of(c)) || c;
    } catch (e) {
      return c;
    }
  },
  store = {
    get: (k) => {
      try {
        return localStorage.getItem(k);
      } catch (e) {
        return null;
      }
    },
    set: (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch (e) {}
    },
  };
const alertButton = document.getElementById("join-alerts");
const joinAlerts = createJoinAlerts(alertButton, store);
// This device's player id: coming back to a room (a reload, or from a notification) takes over the old seat.
let myPid = store.get("sa_pid");
if (!/^[a-z0-9]{8,16}$/.test(myPid || "")) {
  myPid = Math.random().toString(36).slice(2, 12).padEnd(10, "0");
  store.set("sa_pid", myPid);
}
let myC = store.get("sa_country"),
  chosen = CC.includes(myC); // false until this player has picked a country themselves
if (!chosen) {
  // Only a stand-in: whoever comes straight back into a room from a notification races before they're asked.
  myC = "US";
  for (const l of navigator.languages || [navigator.language || ""]) {
    const m = /[-_]([A-Za-z]{2})\b/.exec(l);
    if (m && CC.includes(m[1].toUpperCase())) {
      myC = m[1].toUpperCase();
      break;
    }
  }
}
function setCountry(c) {
  myC = cs.value = c;
  chosen = true;
  store.set("sa_country", c);
  sendMe();
  lobby.me();
}
// Names to search by besides the English one: the code, the short form (UK) and the name in the browser's languages.
const alsoNames = (() => {
  const by = [];
  for (const [l, style] of [["en", "short"], ...(navigator.languages || []).map((l) => [l, "long"])])
    try {
      by.push(new Intl.DisplayNames([l], { type: "region", style }));
    } catch (e) {}
  return (c) => [c, ...(c == "US" ? ["USA"] : []), ...by.map((d) => d.of(c))];
})();
const countries = CC.map((code) => ({ code, name: cname(code), also: alsoNames(code) })).sort((a, b) => a.name.localeCompare(b.name));
for (const { code, name } of countries) {
  const o = document.createElement("option");
  o.value = code;
  o.textContent = name;
  cs.appendChild(o);
}
cs.value = myC;
cs.addEventListener("change", () => {
  setCountry(cs.value);
  cs.blur();
});
// Until you've picked a country, the menu and an invite's join screen ask for it first. A race is never interrupted.
const picker = createCountryPicker(document.getElementById("country"), { countries, touch: TOUCH, onPick: firstCountry }),
  picking = () => !chosen && (state == "menu" || state == "join");
const times = createTimes({ pid: myPid, country: () => myC });
const record = createRecord(store);
// The tutorial: "new" until a new player has finished it, then "done". Whoever played before there was one has neither,
// and isn't pushed to take it.
let learned = store.get("sa_tutorial");
let soloLink = null; // the race against the bot or the time trial that the page's link names
function setLearned(v) {
  learned = v;
  store.set("sa_tutorial", v);
}
// A new player is offered the tutorial next, except on a link: a friend is waiting, or it goes to a particular race.
function firstCountry(c) {
  setCountry(c);
  const isNew = !learned;
  if (isNew) setLearned("new");
  if (soloLink) return startLink();
  if (!isNew || state != "menu") return;
  state = "welcome";
  msel = 0;
}
const CTRLS = ["stick", "slider", "multi"],
  CTRL_NAMES = { stick: "Aim stick", slider: "Slider", multi: "Multi-touch" };
let ctrl = store.get("sa_controls");
if (!CTRLS.includes(ctrl)) ctrl = "multi";
// Keep the native notification button and country picker aligned with the canvas.
function syncLobbyAndSettings() {
  const on = state == "settings",
    r = cv.getBoundingClientRect(),
    waiting = !!(joinAlerts && !overlay && !rival && state === "lobby" && mp?.open && mp.n === 1),
    k = [on, waiting, r.left, r.top, r.width, H].join(",");
  if (k === selKey) return;
  selKey = k;
  cs.style.display = on ? "block" : "none";
  const sc = r.width / W;
  alertButton.hidden = !waiting;
  if (waiting) {
    Object.assign(alertButton.style, {
      left: r.left + r.width / 2 + "px",
      top: r.top + (oy() + 451) * sc + "px",
      fontSize: Math.max(13, 19 * sc) + "px",
    });
  }
  if (!on) return;
  Object.assign(cs.style, {
    left: r.left + (W / 2 - 220) * sc + "px",
    top: r.top + (oy() + SETTINGS.country - 35) * sc + "px",
    width: 440 * sc + "px",
    height: 52 * sc + "px",
  });
}
const K = { l: 0, r: 0, t: 0 },
  KM = {
    ArrowLeft: "l",
    KeyA: "l",
    ArrowRight: "r",
    KeyD: "r",
    ControlLeft: "t",
    ControlRight: "t",
    Space: "t",
    ArrowUp: "t",
    KeyW: "t",
  };
const MW = 150;
let physics,
  GD = 1,
  TORUS = false,
  AIR = false,
  CLIMB = false;
let msel = 0,
  WRAP = false,
  WE = null,
  TILE = null,
  FORMS = null,
  world = 0, // against an opponent on such a map, the side that's black and has its circles, for both
  SEAM = null,
  FISSION = null,
  contacts,
  extra = [[], []], // on such a map, your ships besides P1, and the opponent's besides P2
  foeSplit = new Set(), // online, the ids of the opponent's ships that have split
  view = 1, // below 1, the camera is zoomed out
  glide = [0, 0], // how far the camera still has to go to the ship it follows
  state = "menu",
  overlay = null,
  omSel = 0,
  mode = "bot",
  map = 0,
  mask,
  WP,
  RK,
  ED,
  RKm,
  DIM,
  pads = [],
  need = 7,
  circ,
  bot,
  P1,
  P2,
  parts = [],
  wins = [0, 0],
  msg = "",
  msg2 = "",
  overAt = 0,
  postAction = "next",
  camx = 0,
  camy = 0,
  tm = 0,
  menuCam = 0,
  menuCircles = null,
  menuRocks = null,
  shake = 0;
const menuSceneInit = () => {
  if (menuCircles) return;
  menuRocks = [
    [190, 430, 48], [570, 150, 38], [910, 410, 55],
    [1320, 210, 42], [1710, 470, 62],
  ];
  menuCircles = [
    [300, 260], [680, 390], [1040, 180], [1450, 350], [1840, 230],
  ].map(([x, y]) => ({ x, y }));
};
function menuMod(x, m) { return ((x % m) + m) % m; }
function updateMenuScene() {
  menuSceneInit();
  menuCam = menuMod(menuCam + 0.72, 2016);
}
addEventListener("keydown", (e) => {
  if (picking()) return picker.focus(); // so that typing searches, wherever you clicked before
  if (overlay) {
    if (e.code == "KeyP" || e.code == "KeyM") {
      e.preventDefault();
      closeOverlay();
      return;
    }
    if (e.code == "Escape") {
      e.preventDefault();
      overlayBack();
      return;
    }
    const n =
      overlay == "main" ? overlayMainOpts().length : overlay == "controls" ? (TOUCH ? 4 : 1) : NAMES.length;
    if (e.code == "ArrowUp" || e.code == "ArrowDown" || e.code == "ArrowLeft" || e.code == "ArrowRight") {
      e.preventDefault();
      if (overlay == "maps") {
        const cols = overlayBox().cols,
          last = MAP_ORDER.length;
        if (e.code == "ArrowLeft") {
          if (omSel < last) omSel = (omSel - 1 + last) % last;
        } else if (e.code == "ArrowRight") {
          if (omSel < last) omSel = (omSel + 1) % last;
        } else if (e.code == "ArrowUp") {
          if (omSel === last) omSel = last - 1;
          else if (omSel - cols >= 0) omSel -= cols;
        } else if (omSel < last) omSel = omSel + cols < last ? omSel + cols : last;
      } else omSel = (omSel + (e.code == "ArrowUp" || e.code == "ArrowLeft" ? n - 1 : 1)) % n;
      return;
    }
    if (e.code == "Enter") {
      e.preventDefault();
      activateOverlay();
      return;
    }
    return;
  }
  if (e.repeat && (e.code == "KeyR" || e.code == "Enter")) return;
  if (state == "over" && postActionsReady()) {
    postAction = resolvePostRoundSelection(e.code, postAction);
    syncPostActions();
    if (e.code == "Enter") {
      e.preventDefault();
      if (postAction == "next") advanceMap();
      else rematchMap();
      return;
    }
  }
  if ((e.code == "KeyP" || e.code == "KeyM") && (state == "play" || state == "over")) {
    e.preventDefault();
    openOverlay();
    return;
  }
  if (e.code == "Escape") {
    if (state == "settings" || state == "fame") toMenu(state);
    else if ((state == "play" || state == "over") && !isFS()) openOverlay();
    else if (state == "join") back();
    else if (state != "play" && state != "over") leave();
    return;
  }
  const k = KM[e.code];
  if (k && (state == "play" || state == "over")) {
    K[k] = 1;
    e.preventDefault();
  }
  if (e.code == "F2" && (state == "play" || state == "over") && !mp) {
    e.preventDefault();
    changeMap(map);
  }
  if (state == "fame" && e.code.startsWith("Arrow")) {
    e.preventDefault();
    fameKey(e.code);
  }
  if ((state == "menu" || state == "welcome") && (e.code == "ArrowUp" || e.code == "ArrowDown")) {
    e.preventDefault();
    const n = menuLines().length;
    msel = (msel + (e.code == "ArrowUp" ? n - 1 : 1)) % n;
  } // pick a mode, Enter starts it
  if (e.code == "KeyF" && e.target !== cs) toggleFS();
  if (e.code == "Enter" && e.target !== alertButton && !onlineEl.contains(e.target) && !mapAskEl.contains(e.target)) click();
});
addEventListener("keyup", (e) => {
  const k = KM[e.code];
  if (k) K[k] = 0;
});
// Mobile aim stick: a fixed ring at bottom center. Touching anywhere aims from the ring toward the thumb;
// touching outside the ring adds thrust, and dragging updates it. One pointer drives it; the menu button still works.
const cpos = (e) => {
  const r = cv.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
};
const aimBase = () => [W / 2, H * (1 - AIM_BOTTOM_FRAC)];
function aimDist(x, y) {
  const [ax, ay] = aimBase();
  return Math.hypot(x - ax, y - ay);
}
function aimDir(a) {
  const [ax, ay] = aimBase(),
    dx = aim.x - ax,
    dy = aim.y - ay,
    d = Math.hypot(dx, dy);
  if (d <= AIM_DEAD) return { d, e: 0, aligned: false };
  const want = Math.atan2(dy, dx),
    e = Math.atan2(Math.sin(want - a), Math.cos(want - a));
  return { d, e, aligned: Math.abs(e) <= AIM_FIRE };
}
function aimUpdate(e) {
  if (!aim || e.pointerId !== aim.id) return;
  const [x, y] = cpos(e);
  aim.x = x;
  aim.y = y;
  const d = aimDist(x, y);
  aim.thrust = aim.thrust ? d > AIM_R * 0.85 : d > AIM_R;
}
function aimEnd(id) {
  if (!aim || id !== aim.id) return;
  aim = null;
  aimSilence = performance.now() + 300;
}
// Slider controls: the original row of buttons below the canvas.
const TK = { l: 0, r: 0, t: 0 },
  fingers = new Map(),
  cells = [...padEl.children];
function cellAt(x, y) {
  const r = padEl.getBoundingClientRect();
  if (x < r.left - 30 || x > r.right + 30 || y < r.top - 30 || y > r.bottom + 30) return null;
  let best = null,
    bd = 1e9;
  for (const c of cells) {
    const b = c.getBoundingClientRect(),
      d = Math.max(b.left - x, 0, x - b.right) + Math.max(b.top - y, 0, y - b.bottom);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}
function padSync() {
  TK.l = TK.r = TK.t = 0;
  for (const c of cells) c.classList.remove("on");
  for (const c of fingers.values())
    if (c) {
      const k = c.dataset.k;
      if (k.includes("l")) TK.l = 1;
      if (k.includes("r")) TK.r = 1;
      if (k.includes("t")) TK.t = 1;
      c.classList.add("on");
    }
}
padEl.addEventListener("pointerdown", (e) => {
  if (state == "over") return;
  if (!(TOUCH && ctrl === "slider" && !overlay && (state == "play" || state == "over"))) return;
  e.preventDefault();
  try {
    padEl.setPointerCapture(e.pointerId);
  } catch (x) {}
  fingers.set(e.pointerId, cellAt(e.clientX, e.clientY));
  padSync();
});
padEl.addEventListener("pointermove", (e) => {
  if (!fingers.has(e.pointerId)) return;
  const c = cellAt(e.clientX, e.clientY);
  if (c !== fingers.get(e.pointerId)) {
    fingers.set(e.pointerId, c);
    padSync();
  }
});
for (const t of ["pointerup", "pointercancel", "lostpointercapture"])
  padEl.addEventListener(t, (e) => {
    if (fingers.delete(e.pointerId)) padSync();
  });
// Multi-touch controls: the left half of the screen is thrust, and the right half is split evenly between
// turn-left and turn-right. The round arcade buttons are centered in those zones, except for the menu and fullscreen buttons.
const MT = { l: 0, r: 0, t: 0 },
  mFingers = new Map(),
  mBtn = {
    t: document.getElementById("mthrust"),
    l: document.getElementById("mleft"),
    r: document.getElementById("mright"),
  },
  mZone = {};
for (const el of multiEl.querySelectorAll(".mz")) mZone[el.dataset.k] = el;
function mSync() {
  MT.l = MT.r = MT.t = 0;
  for (const key of mFingers.values()) MT[key]++;
  for (const key of ["t", "l", "r"]) mBtn[key].classList.toggle("on", MT[key] > 0);
}
for (const key of ["t", "l", "r"]) {
  const el = mZone[key];
  el.addEventListener("pointerdown", (e) => {
    if (onMenuButton(e)) {
      e.preventDefault();
      click(e);
      return;
    }
    if (state == "over") return;
    if (!(TOUCH && ctrl === "multi" && !overlay && (state == "play" || state == "over"))) return;
    if (onFSButton(e)) return e.preventDefault(); // the click does it
    if (tapTab(e)) return e.preventDefault();
    if (state == "over") {
      // Steering is handled for the first three seconds; result pointers use the buttons.
      mFingers.set(e.pointerId, key);
      mSync();
      return;
    }
    e.preventDefault();
    try {
      el.setPointerCapture(e.pointerId);
    } catch (x) {}
    mFingers.set(e.pointerId, key);
    mSync();
  });
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"])
    el.addEventListener(t, (e) => {
      if (mFingers.delete(e.pointerId)) mSync();
    });
}
function clearInputs() {
  aim = null;
  aimSilence = 0;
  for (const k in K) K[k] = 0;
  TK.l = TK.r = TK.t = 0;
  fingers.clear();
  cells.forEach((c) => c.classList.remove("on"));
  MT.l = MT.r = MT.t = 0;
  mFingers.clear();
  for (const k in mBtn) mBtn[k].classList.remove("on");
}
function clearRoundThrustOnly() {
  K.t = 0;
  TK.t = 0;
  MT.t = 0;
  if (aim) {
    aim.thrust = false;
    aim.lift = 0;
  }
}
function syncControlDOM() {
  // The slider's buttons take space below the canvas. They keep it until you leave the race, so the view doesn't jump.
  const display = TOUCH && ctrl === "slider" && (state == "play" || state == "over") ? "grid" : "none",
    changed = padEl.style.display != display;
  padEl.style.display = display;
  padEl.style.visibility = overlay || postActionsReady() ? "hidden" : "visible";
  if (changed) fit();
}
function setCtrl(c) {
  if (!CTRLS.includes(c)) return;
  ctrl = c;
  store.set("sa_controls", ctrl);
  clearInputs();
  syncControlDOM();
  refit();
}
syncControlDOM();
if (ctrl === "slider") refit();
function openOverlay() {
  if (state != "play" && state != "over") return;
  hidePostActions();
  overlay = "main";
  omSel = 0;
  clearInputs();
  multiEl.style.display = "none";
  syncControlDOM();
}
function closeOverlay() {
  if (!overlay) return;
  overlay = null;
  omSel = 0;
  clearInputs();
  syncControlDOM();
}
// One step back. The map list also opens in the waiting room, where there's no menu behind it.
function overlayBack() {
  if (overlay == "main" || state == "lobby") closeOverlay();
  else {
    overlay = "main";
    omSel = 0;
  }
}
function overlayBox() {
  if (overlay == "maps") {
    const bw = Math.min(W - 40, 720),
      cols = Math.max(2, Math.min(4, Math.floor((bw - 40) / 170))),
      rows = Math.ceil(NAMES.length / cols),
      bh = Math.min(H - 24, 104 + rows * 34 + 34);
    return { x: (W - bw) / 2, y: Math.max(12, (H - bh) / 2), w: bw, h: bh, cols, rows };
  }
  const bw = Math.min(W - 40, 440),
    bh = overlay == "controls" ? 330 : 142 + overlayMainOpts().length * 56;
  return { x: (W - bw) / 2, y: (H - bh) / 2, w: bw, h: bh };
}
// Until someone has collected a circle, you can withdraw and the race counts for nobody. After that it's resigning.
const undecided = () => !(P1.n + P2.n);
// This option stays in place, greyed out, once the race is over: that can happen while the menu is open, and the
// options must not move under your finger.
const overlayMainOpts = () =>
  mode == "online"
    ? ["Change Map", "Change Controls", undecided() ? "Withdraw" : "Resign", "Exit to Main Menu"]
    : mode == "learn"
      ? ["Restart", "Change Controls", "Exit to Main Menu"]
      : ["Restart", "Change Map", "Change Controls", "Exit to Main Menu"];
// The room has the last word: it ignores a withdrawal if a circle has just been collected, and either one if the race
// has just ended.
let resignFrom = 0; // a tap meant for Withdraw mustn't resign because the label has only just changed
function giveUp() {
  if (state != "play" || performance.now() < resignFrom) return;
  const t = undecided() ? "withdraw" : "resign";
  closeOverlay();
  send({ t });
}
// Against a human, leaving is giving up too, once either of you has collected a circle.
function exitRace() {
  if (mp?.open && state == "play" && !undecided()) {
    send({ t: "resign" });
    record.add(MAPS[map][4].seed, "humans", false); // the room's answer won't reach us any more
  }
  if (soloLink) {
    soloLink = null;
    backKey.forgetLink(location.pathname + location.hash); // so that a reload stays in the menu
  }
  leave();
}
// keyTxt() draws what's in square brackets as a key.
const KEYBINDS = [
  "Turn: [←] [→] or [A] [D]",
  "Thrust: [↑] [W] [Space] or [Ctrl]",
  "Menu: [P] or [M]  ·  Fullscreen: [F]",
  "Restart map: [F2]  ·  Select / next: [Enter]",
  "[Esc] back / close menu (exits fullscreen)",
];
// The settings from top to bottom: the baseline of the country, and where the controls, the switch and Back are.
const OSM = "https://www.openstreetmap.org/copyright";
const openLink = (url) => window.open(url, "_blank", "noopener");
const SETTINGS = { country: 226, controls: 288, row: 468, back: 560, credit: 593 };
function ctrlLayout(y) {
  const cw = Math.min(150, (W - 80) / 3);
  return { x: W / 2 - cw * 1.5, y, cw, h: 48 };
}
function ctrlHit(mx, my, L) {
  for (let i = 0; i < 3; i++) {
    const x = L.x + i * L.cw;
    if (mx >= x + 3 && mx < x + L.cw - 3 && my >= L.y && my < L.y + L.h) return i;
  }
  return -1;
}
// While you wait for a friend, you can pick the map for your first race. The room keeps it and tells you both.
const canPick = () => state == "lobby" && !rival && !!mp?.open && mp.n === 1;
function pickMap(i) {
  pick = i;
  send({ t: "pick", i });
  closeOverlay();
}
// The last line of the map list: back to the menu, or no particular map in the waiting room.
const mapListEnd = () => (state == "lobby" ? pickMap(null) : overlayBack());
function changeMap(i) {
  if (!Number.isInteger(i) || i < 0 || i >= MAPS.length) return;
  if (state == "lobby") return pickMap(i);
  if (mp) {
    send({ t: "map", i }); // during a race, the room asks your opponent first
    closeOverlay();
    return;
  }
  if (racingSlowBot()) return startSlowRace();
  newRound(i);
  state = "play";
  cd = mode == "learn" ? 0 : 180; // nobody to start against
  closeOverlay();
}
function activateOverlay() {
  if (overlay == "main") {
    const act = overlayMainOpts()[omSel];
    if (act == "Restart") changeMap(map);
    else if (act == "Resign" || act == "Withdraw") giveUp();
    else if (act == "Change Map") {
      overlay = "maps";
      omSel = 0;
    } else if (act == "Change Controls") {
      overlay = "controls";
      omSel = TOUCH ? Math.max(0, CTRLS.indexOf(ctrl)) : 0;
    } else exitRace();
  } else if (overlay == "controls") {
    if (TOUCH) {
      if (omSel < 3) {
        setCtrl(CTRLS[omSel]);
        closeOverlay();
      } else {
        overlay = "main";
        omSel = 0;
      }
    } else {
      overlay = "main";
      omSel = 0;
    }
  } else if (overlay == "maps") {
    if (omSel === MAP_ORDER.length) mapListEnd();
    else changeMap(MAP_ORDER[omSel]);
  }
}
function overlayClick(mx, my) {
  const b = overlayBox();
  if (mx < b.x || mx > b.x + b.w || my < b.y || my > b.y + b.h) {
    overlayBack();
    return;
  }
  if (overlay == "main") {
    const opts = overlayMainOpts();
    for (let i = 0; i < opts.length; i++)
      if (my >= b.y + 140 + i * 56 - 34 && my < b.y + 140 + i * 56 + 12) {
        omSel = i;
        activateOverlay();
        return;
      }
  } else if (overlay == "controls") {
    if (TOUCH)
      for (let i = 0; i < 3; i++)
        if (my >= b.y + 130 + i * 52 - 30 && my < b.y + 130 + i * 52 + 12) {
          setCtrl(CTRLS[i]);
          closeOverlay();
          return;
        }
    if (my >= b.y + b.h - 56 && my <= b.y + b.h) {
      overlay = "main";
      omSel = 0;
      return;
    }
  } else if (overlay == "maps") {
    if (my >= b.y + b.h - 46 && my <= b.y + b.h) {
      mapListEnd();
      return;
    }
    const x0 = b.x + 16,
      y0 = b.y + 80,
      cw = (b.w - 32) / b.cols,
      rh = 34;
    for (let k = 0; k < MAP_ORDER.length; k++) {
      const col = k % b.cols,
        row = Math.floor(k / b.cols);
      if (mx >= x0 + col * cw && mx < x0 + (col + 1) * cw && my >= y0 + row * rh && my < y0 + (row + 1) * rh) {
        changeMap(MAP_ORDER[k]);
        return;
      }
    }
  }
}
function postActionsReady() {
  return state == "over" && resolvePostRoundActionPhase(performance.now() - overAt, 3000) == "actions";
}
function hidePostActions() {
  if (!postActions) return;
  postActions.style.display = "none";
  postRematch?.classList.remove("selected");
  postNext?.classList.remove("selected");
}
function syncPostActions() {
  if (!postActions) return;
  const active = !overlay && postRoundActionsActive(state, performance.now() - overAt, 3000);
  postActions.style.display = active ? "flex" : "none";
  if (postRematch) postRematch.textContent = mode == "time" ? "RESTART" : "REMATCH"; // a match takes an opponent
  postRematch?.classList.toggle("selected", postAction == "rematch");
  postNext?.classList.toggle("selected", postAction == "next");
}
function endRound(text, extra = "") {
  state = "over";
  msg = text;
  msg2 = extra;
  overAt = performance.now();
  cd = 0; // someone may have resigned during the countdown
  // In a time trial, or after losing to the tutorial's bot, have another go at the same map.
  postAction = mode == "time" || (mode == "learn" && P1.n < need) ? "rematch" : "next";
  clearRoundThrustOnly();
}
const resultReady = () => postActionsReady();
function advanceMap() {
  if (!resultReady()) return;
  if (mp) send({ t: "next" });
  else if (mode == "learn") solo("bot");
  else {
    hidePostActions();
    newRound(nextMap());
    state = "play";
    cd = 180;
  }
}
postRematch?.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  postAction = "rematch";
  syncPostActions();
});
postRematch?.addEventListener("click", () => { if (postActionsReady()) rematchMap(); });
postNext?.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  postAction = "next";
  syncPostActions();
});
postNext?.addEventListener("click", () => { if (postActionsReady()) advanceMap(); });
function rematchMap() {
  if (!resultReady()) return;
  if (mp) send({ t: "map", i: map });
  else changeMap(map);
}
cv.addEventListener("pointerdown", (e) => {
  if (onFSButton(e)) return;
  if (tapTab(e)) return e.preventDefault();
  if (state == "play" && TOUCH && !overlay && ctrl === "stick" && !onMenuButton(e)) {
    e.preventDefault();
    if (aim) return;
    const [x, y] = cpos(e);
    aim = { id: e.pointerId, x, y, thrust: aimDist(x, y) > AIM_R, lift: 0 };
    try {
      cv.setPointerCapture(e.pointerId);
    } catch (x) {}
    return;
  }
  // After a race only the buttons count, so a stray click doesn't skip the result. The in-game menu still takes clicks.
  if (state == "over" && !overlay && !onMenuButton(e)) {
    if (!postActionsReady() && ctrl == "stick") {
      e.preventDefault();
      if (aim) return;
      const [x, y] = cpos(e);
      aim = { id: e.pointerId, x, y, thrust: false, lift: 0 };
      try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    }
    return;
  }
  click(e);
});
cv.addEventListener("pointermove", (e) => {
  if (state == "fame" && e.pointerType == "mouse") fameSel = fameHit(...cpos(e));
  if (aim && e.pointerId === aim.id) {
    e.preventDefault();
    aimUpdate(e);
  }
});
for (const t of ["pointerup", "pointercancel", "lostpointercapture"])
  cv.addEventListener(t, (e) => {
    aimEnd(e.pointerId);
  });
addEventListener("blur", () => {
  clearInputs();
});
addEventListener("contextmenu", (e) => e.preventDefault());
function click(e) {
  if (picking()) return;
  if (onFSButton(e)) return; // handled by the click listener
  if (onMenuButton(e)) {
    openOverlay();
    return;
  }
  const has = e && e.clientX != null,
    r = cv.getBoundingClientRect(),
    y = (has ? ((e.clientY - r.top) / r.height) * H : -1) - oy(),
    [mx, my] = has ? cpos(e) : [-1, -1];
  if (overlay) {
    if (has) overlayClick(mx, my);
    return;
  }
  if (state == "menu" || state == "welcome") {
    const lines = menuLines(),
      line = e ? lines.find((l) => y >= l.top && y < l.top + l.h) : lines[msel];
    if (line) choose(line.id);
  } else if (state == "steer") {
    const card = has && steerCards().find((c) => mx >= c.x && mx < c.x + c.w && my >= c.y && my < c.y + c.h);
    if (has && !card) return;
    if (card) setCtrl(card.id);
    startLesson();
  } else if (state == "settings") {
    if (TOUCH) {
      const i = ctrlHit(mx, my, ctrlLayout(oy() + SETTINGS.controls));
      if (i >= 0) {
        setCtrl(CTRLS[i]);
        return;
      }
    }
    const { row, back, credit } = SETTINGS;
    if (y >= row && y < row + 52 && Math.abs(mx - W / 2) < 220) lobby.toggle();
    else if (y >= back - 34 && y < back + 16) toMenu("settings");
    else if (y >= back + 16 && y < credit + 30 && Math.abs(mx - W / 2) < 220) openLink(OSM);
  } else if (state == "fame") {
    const tab = has && fameLayout().tabs.find((t) => mx >= t.x && mx < t.x + t.w && my >= t.y && my < t.y + t.h);
    const pick = has ? fameHit(mx, my) : fameAt();
    if (tab) {
      fameTab = tab.id;
      fameSel = "tabs";
    } else if (pick >= 0) solo("time", MAP_ORDER[pick]);
    else if (has ? pick == "back" : pick != "tabs") toMenu("fame");
  } else if (state == "join") {
    if (!e || (y >= 330 && y < 410)) startMP(room, false, null, pick);
    else if (y >= 520) back();
  } else if (state == "over") advanceMap();
  else if (state == "lobby") {
    if (y + oy() > H - 140) leave();
    else if (!mp) return;
    else if (mp.open && mp.n >= 2) {
      if (!mp.me) send({ t: "start" });
    } // your friend is here: start the race
    else if (has && canPick() && y >= 300 && y < 346) {
      overlay = "maps";
      omSel = pick == null ? MAP_ORDER.length : MAP_ORDER.indexOf(pick);
    } else if (mp.open) rival || share();
    else if (mp.closed && !mp.full) rejoin();
  }
}

// The menu's lines. The tutorial comes first for a new player who hasn't finished it, and next to last for everyone else.
const MENU = [
    ["bot", "▶ Race the bot", "#7dff9a"],
    ["time", "⏱ Time trial: catch every circle", "#ffb347"],
    ["friend", "◆ Play a friend online", "#b79bff"],
    ["fame", "★ Hall of Fame", "#ffdc3c"],
    ["settings", "⚙ Settings", "#cfd2ff"],
  ],
  LEARN = ["learn", "▲ Learn to fly", "#4fe8c8"];
function menuLines() {
  const lines =
      state == "welcome" ? [LEARN, ["skip", "Skip", "#8f93c8"]] : learned == "new" ? [LEARN, ...MENU] : [...MENU.slice(0, -1), LEARN, ...MENU.slice(-1)],
    row = 54,
    first = state == "welcome" ? 320 : 276;
  return lines.map(([id, s, col], i) => ({ id, s, col, y: first + i * row, top: first + i * row - 34, h: row }));
}
function startLesson() {
  mode = "learn";
  stage = 0;
  changeMap(0); // the round itself is in the tutorial's own cave
}
function choose(id) {
  if (id == "bot" || id == "time") solo(id);
  else if (id == "learn") {
    leave();
    if (TOUCH) state = "steer";
    else startLesson();
  } else if (id == "friend") startMP(Math.random().toString(36).slice(2, 7).toUpperCase(), true);
  else if (id == "fame") {
    state = "fame";
    fameTab = "records";
    fameSel = 0;
    fameCol = 0;
    times.loadFame();
  } else if (id == "settings") {
    state = "settings";
    selKey = "";
  } else toMenu("learn");
}
// Back to the menu, on the line you came from.
function toMenu(id) {
  state = "menu";
  msel = menuLines().findIndex((l) => l.id == id);
}
function solo(m, at = null) {
  leave();
  mode = m;
  wins = [0, 0];
  newRound(at == null ? nextMap() : (lastMap = at));
  state = "play";
  cd = 180;
}
// Solo maps come in a shuffled order: a random first map, then none again until you've flown them all, and never
// the same map twice in a row. (Online, the room picks the maps the same way, so both players get the same one.)
let bag = [],
  lastMap = -1;
function nextMap() {
  if (!bag.length) {
    bag = [...MAPS.keys()];
    for (let i = bag.length - 1; i > 0; i--) {
      const k = (Math.random() * (i + 1)) | 0;
      [bag[i], bag[k]] = [bag[k], bag[i]];
    }
    const l = bag.length - 1;
    if (l && bag[l] == lastMap) [bag[0], bag[l]] = [bag[l], bag[0]];
  }
  return (lastMap = bag.pop());
}
function rng(s) {
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
document.fonts && document.fonts.load("20px Audiowide"); // canvas text alone doesn't make the browser fetch a web font
const hs = (h, s, l) => {
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12,
    A = s * Math.min(l, 1 - l),
    f = (n) => l - A * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
};
const rgb = (a) => "rgb(" + a.map(Math.round) + ")";

// Flatten the last one-pixel steps on a nearly level rock, including the
// shoulders outside the yellow strip. Keep the full ledge when tracing it.
function levelLedges({ extendPads = true, wide }) {
  const corners = new Set();
  for (const pad of pads) {
    if (pad.side) continue; // drawn straight already
    const { mx, my, hw } = pad;
    const rock = (GD > 0 ? my : my - 1) * WW;
    const air = rock - GD * WW;
    const extend = (x, direction) => {
      if (mask[air - GD * WW + x]) return false;
      // Leave the first pixel of a descending slope on the slope.
      const below = rock + GD * WW + x;
      if (!mask[rock + x] && (!mask[below] || !mask[below + direction])) return false;
      mask[air + x] = 0;
      mask[rock + x] = 1;
      return true;
    };
    let left = mx - hw,
      right = mx + hw;
    if (extendPads && !(wide && pad === pads[0])) {
      while (left > 0 && extend(left - 1, -1)) left--;
      while (right < WW && extend(right, 1)) right++;
    }
    corners.add(my * (WW + 1) + left);
    corners.add(my * (WW + 1) + right);
  }
  return corners;
}

// Walls as vectors: walk the boundary between rock and open pixels, then keep only its corners
// (Douglas-Peucker), so every wall runs in a straight line from corner to corner.
function trace(ledgeCorners) {
  const VW = WW + 1,
    B = new Uint8Array(VW * (HH + 1)),
    STEP = [1, VW, -1, -VW],
    loops = []; // edge bits per corner: 1 right, 2 down, 4 left, 8 up
  for (let y = 0; y < HH; y++)
    for (let x = 0; x < WW; x++) {
      const i = y * WW + x;
      if (mask[i]) continue;
      const v = y * VW + x;
      if (y == 0 || mask[i - WW]) B[v] |= 1;
      if (x == WW - 1 || mask[i + 1]) B[v + 1] |= 2;
      if (y == HH - 1 || mask[i + WW]) B[v + VW + 1] |= 4;
      if (x == 0 || mask[i - 1]) B[v + VW] |= 8;
    }
  for (let v0 = 0; v0 < B.length; v0++)
    while (B[v0]) {
      const d0 = B[v0] & 1 ? 0 : B[v0] & 2 ? 1 : B[v0] & 4 ? 2 : 3;
      B[v0] &= ~(1 << d0);
      let v = v0,
        d = d0;
      const p = [],
        fixed = [];
      for (;;) {
        v += STEP[d];
        let nd = -1,
          end = 0;
        for (const c of [(d + 1) & 3, d, (d + 3) & 3]) {
          if (v == v0 && c == d0) {
            nd = c;
            end = 1;
            break;
          }
          if (B[v] & (1 << c)) {
            nd = c;
            break;
          }
        } // prefer turning right: diagonal gaps stay closed
        if (nd < 0) break;
        const pinned = ledgeCorners.has(v);
        if (pinned) fixed.push(p.length / 2);
        if (nd != d || pinned) p.push(v % VW, (v / VW) | 0);
        if (end) break;
        B[v] &= ~(1 << nd);
        d = nd;
      }
      const s = simp(p, FORMS ? 0.8 : 1.3, fixed); // closer to the pixels where walls are only a few wide
      if (s.length >= 6 && Math.abs(area(s)) >= 24) loops.push(s);
    }
  return loops;
}
function simp(p, eps, fixed) {
  const n = p.length / 2;
  if (n < 4) return p;
  let far = 0,
    fd = -1;
  for (let i = 1; i < n; i++) {
    const d = (p[2 * i] - p[0]) ** 2 + (p[2 * i + 1] - p[1]) ** 2;
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const keep = new Uint8Array(n),
    st = [
      [0, far],
      [far, n],
    ];
  keep[0] = keep[far] = 1;
  while (st.length) {
    const [a, b] = st.pop(),
      bi = b % n,
      ax = p[2 * a],
      ay = p[2 * a + 1],
      dx = p[2 * bi] - ax,
      dy = p[2 * bi + 1] - ay,
      L = Math.hypot(dx, dy) || 1;
    let m = -1,
      md = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((p[2 * i] - ax) * dy - (p[2 * i + 1] - ay) * dx) / L;
      if (d > md) {
        md = d;
        m = i;
      }
    }
    if (m >= 0) {
      keep[m] = 1;
      st.push([a, m], [m, b]);
    }
  }
  // Keep the ledge horizontal and merge any adjacent pixel step into its corner.
  for (const i of fixed) {
    for (const j of [(i + n - 1) % n, (i + 1) % n]) {
      if (Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]) <= eps) keep[j] = 0;
    }
  }
  for (const i of fixed) keep[i] = 1;
  const o = [];
  for (let i = 0; i < n; i++) if (keep[i]) o.push(p[2 * i], p[2 * i + 1]);
  return o;
}
const area = (p) => {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    a += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return a / 2;
};
// The wall lines to draw: on a wraparound or tile map, leave out the map's own border (the map goes on beyond it).
// With seam set, only that border, where open space meets it.
function edgePath(loops, seam = false) {
  const P = new Path2D();
  for (const l of loops) {
    const n = l.length;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n,
        x1 = l[i],
        y1 = l[i + 1],
        x2 = l[j],
        y2 = l[j + 1];
      const border = (x1 == x2 && (x1 == 0 || x1 == WW)) || (y1 == y2 && (y1 == 0 || y1 == HH));
      if (border !== seam) continue;
      P.moveTo(x1, y1);
      P.lineTo(x2, y2);
    }
  }
  return P;
}
function wallPath(loops) {
  const P = new Path2D();
  for (const l of loops) {
    P.moveTo(l[0], l[1]);
    for (let i = 2; i < l.length; i += 2) P.lineTo(l[i], l[i + 1]);
    P.closePath();
  }
  return P;
}
// A map with fx.tile is one tile of an endless pattern. Keep its strokes and shapes that reach past the map's edge,
// so the pattern can be drawn on beyond it.
function tileShape(w, a) {
  const path = new Path2D();
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < a.length; i += 2) {
    path[i ? "lineTo" : "moveTo"](a[i], a[i + 1]);
    x0 = Math.min(x0, a[i]);
    x1 = Math.max(x1, a[i]);
    y0 = Math.min(y0, a[i + 1]);
    y1 = Math.max(y1, a[i + 1]);
  }
  if (!w) path.closePath();
  const m = w + 1; // room for the line's width and its corners
  x0 -= m;
  y0 -= m;
  x1 += m;
  y1 += m;
  if (x0 >= 0 && y0 >= 0 && x1 <= WW && y1 <= HH) return;
  TILE.push({ path, w, x0, y0, x1, y1 });
}
// Draw the pattern beyond the map's edge, and a faint seam across the tunnels: that's the wall you crash into.
function drawTiles() {
  const vx = camx / 2,
    vy = camy / 2,
    vX = vx + W / 2,
    vY = vy + H / 2;
  if (vx >= 0 && vy >= 0 && vX <= WW && vY <= HH) return;
  const near = TILE.filter((t) => t.x0 < vX && t.x1 > vx && t.y0 < vY && t.y1 > vy);
  g.save();
  const out = new Path2D();
  out.rect(vx - 1, vy - 1, vX - vx + 2, vY - vy + 2);
  out.rect(0, 0, WW, HH);
  g.clip(out, "evenodd");
  g.lineCap = "square";
  g.lineJoin = "miter";
  g.miterLimit = 2;
  // First everything slightly too big in the wall colour, then slightly too small in black: only the outline is left.
  for (const [col, d] of [
    [ED, 0.75],
    ["#000", -0.75],
  ]) {
    g.strokeStyle = g.fillStyle = col;
    for (const t of near) {
      if (!t.w) g.fill(t.path);
      if (t.w || d > 0) {
        g.lineWidth = t.w + d;
        g.stroke(t.path);
      }
    }
  }
  g.restore();
  g.strokeStyle = "#444";
  g.lineWidth = 1;
  g.stroke(SEAM);
}
// layout picks the version of a map that has fx.vary; online the room sends it, so both players get the same one.
function newRound(n, layout = Math.floor(Math.random() * 2 ** 32)) {
  hidePostActions();
  map = n;
  parts = [];
  shake = 0;
  tm = 0;
  aim = null;
  overlay = null;
  omSel = 0;
  if (mode == "time") times.load(MAPS[n][4].seed);
  const m = mode == "learn" ? CAVE : (MAPS[n][4].vary?.(layout) ?? MAPS[n]),
    h = m[0],
    sat = m[1],
    r = rng(m[4].seed),
    seeds = []; // each map's own fixed seed, so its random details never depend on where it sits in MAPS
  TILE = m[4].tile ? [] : null;
  const mc = document.createElement("canvas");
  mc.width = WW;
  mc.height = HH;
  const q = mc.getContext("2d", { willReadFrequently: true });
  q.fillStyle = "#000";
  q.fillRect(0, 0, WW, HH);
  q.strokeStyle = "#fff";
  q.lineCap = "square";
  q.lineJoin = "miter";
  q.miterLimit = 2;
  const fl = (c) => {
      q.fillStyle = c ? "#fff" : "#000";
    },
    ng = (rr, x, y) => {
      const k = 7 + (((rr / 25) | 0) % 3),
        a0 = r() * 6.28;
      q.beginPath();
      for (let i = 0; i < k; i++) {
        const an = a0 + (i * 6.2832) / k,
          rj = rr * (0.82 + r() * 0.3);
        q[i ? "lineTo" : "moveTo"](x + rj * Math.cos(an), y + rj * Math.sin(an));
      }
      q.closePath();
      q.fill();
    },
    P = (w, ...a) => {
      q.lineWidth = w;
      q.beginPath();
      q.moveTo(a[0], a[1]);
      for (let i = 2; i < a.length; i += 2) q.lineTo(a[i], a[i + 1]);
      q.stroke();
      if (TILE) tileShape(w, a);
      for (let i = 0; i < a.length; i += 2) seeds.push([a[i], a[i + 1]]);
    },
    C = (rr, x, y) => {
      fl(1);
      ng(rr, x, y);
      seeds.push([x, y]);
    },
    K = (rr, x, y) => {
      fl(0);
      ng(rr, x, y);
    },
    S = (w, x, y, r0, r1, t) => {
      const a = [],
        N = Math.round(t * 9);
      for (let i = 0; i <= N; i++) {
        const u = i / N,
          an = u * t * 6.2832,
          rr = r0 + (r1 - r0) * u;
        a.push(x + rr * Math.cos(an), y + rr * Math.sin(an));
      }
      P(w, ...a);
    },
    Z = (x, y, w, hh) => {
      fl(0);
      q.fillRect(x, y, w, hh);
    },
    R = (x, y, w, hh) => {
      fl(1);
      q.fillRect(x, y, w, hh);
    },
    Q = (c, ...a) => {
      fl(c);
      q.beginPath();
      q.moveTo(a[0], a[1]);
      for (let i = 2; i < a.length; i += 2) q.lineTo(a[i], a[i + 1]);
      q.fill();
      if (TILE && c) tileShape(0, a);
    },
    O = (c, rr, x, y) =>
      Q(
        c,
        ...[...Array(8)].flatMap((_, i) => [
          x + rr * Math.cos(i * 0.7854 + 0.3927),
          y + rr * Math.sin(i * 0.7854 + 0.3927),
        ]),
      ),
    D = (x, y) => seeds.push([x, y]);
  m[3](P, C, K, S, Z, R, Q, O, D);
  const fx = { ...m[4] };
  if (mode == "time" && fx.alone) fx.circ = fx.alone;
  TORUS = !!fx.torus;
  WRAP = !!fx.wrap || TORUS;
  GD = fx.inv ? -1 : 1;
  AIR = !!fx.air;
  CLIMB = !!fx.climb;
  FISSION = fx.fission || null;
  contacts = createContacts();
  extra = [[], []];
  foeSplit.clear();
  view = 1;
  glide = [0, 0];
  // fx.rag: roughen every wall by stamping small open and solid blobs along the edges
  if (fx.rag) {
    const d = q.getImageData(0, 0, WW, HH).data,
      v = (x, y) => d[(y * WW + x) * 4] > 128;
    const [bx, by, bX, bY] = fx.rag.length ? fx.rag : [20, 20, WW - 20, HH - 20],
      nk = ((6000 * (bX - bx) * (bY - by)) / (WW * HH)) | 0; // fx.rag:[x0,y0,x1,y1] roughens just that box
    for (let k = 0; k < nk; k++) {
      const x = bx + ((r() * (bX - bx)) | 0),
        y = by + ((r() * (bY - by)) | 0),
        o = v(x, y),
        e = o ? 12 : 5; // open blobs bite in, solid ones only right at a wall
      if (v(x + e, y) == o && v(x - e, y) == o && v(x, y + e) == o && v(x, y - e) == o) continue;
      fl(!o);
      ng(o ? 7 + r() * 14 : 5 + r() * 8, x, y);
    }
  }
  // Symmetric maps: the right half is the left half mirrored about x=1000.
  if (fx.mirror) {
    const t = document.createElement("canvas");
    t.width = WW;
    t.height = HH;
    t.getContext("2d").drawImage(mc, 0, 0);
    q.save();
    q.translate(2000, 0);
    q.scale(-1, 1);
    q.drawImage(t, 0, 0, 1000, HH, 0, 0, 1000, HH);
    q.restore();
  }
  let dt = q.getImageData(0, 0, WW, HH).data;
  mask = new Uint8Array(WW * HH);
  for (let i = 0; i < mask.length; i++) mask[i] = dt[i * 4] < 128 ? 1 : 0;
  const sd = seeds.filter((s) => !mask[(s[1] | 0) * WW + (s[0] | 0)]);
  pads = [];
  const roomy = (x, f) => {
    const a = GD > 0 ? f - 110 : f + 1,
      b = GD > 0 ? f : f + 111;
    for (let py = a; py < b; py++)
      for (let px = x - 42; px < x + 42; px++) if (py < 0 || py >= HH || mask[py * WW + px]) return 0;
    return 1;
  };
  // Extra pads only where there's open room above them, so a pad never juts into a tunnel and blocks it.
  const add = (x, y, strict) => {
    x |= 0;
    y |= 0;
    let f = y;
    if (GD > 0) {
      while (f < y + 400 && f < HH - 60 && !mask[f * WW + x]) f++;
      if (
        f >= y + 400 ||
        f >= HH - 60 ||
        x < 60 ||
        x > WW - 60 ||
        pads.some((p) => Math.hypot(p.mx - x, p.my - f) < (fx.padgap || 350)) ||
        (strict && !roomy(x, f))
      )
        return 0;
    } else {
      while (f > y - 400 && f > 60 && !mask[f * WW + x]) f--;
      if (
        f <= y - 400 ||
        f <= 60 ||
        x < 60 ||
        x > WW - 60 ||
        pads.some((p) => Math.hypot(p.mx - x, p.my - f) < (fx.padgap || 350)) ||
        (strict && !roomy(x, f))
      )
        return 0;
    }
    let hw = fx.padw || 35;
    if (!pads.length && fx.wide) {
      // Follow the entire flat floor without cutting into sloping tunnel walls.
      const floor = (px) => mask[f * WW + px] && !mask[(f - GD) * WW + px];
      let left = x, right = x + 1;
      while (left > 0 && floor(left - 1)) left--;
      while (right < WW && floor(right)) right++;
      x = (left + right) / 2;
      hw = (right - left) / 2;
    } else {
      for (let py = f - 40; py < f + 40; py++) {
        const solid = (py - f) * GD >= 0;
        if (fx.forms && solid) break; // the wall below is thin, with another tile behind it
        mask.fill(solid ? 1 : 0, py * WW + x - hw, py * WW + x + hw);
      }
    }
    if (GD < 0) f++; // upside down, the pad's surface is the underside of the rock
    pads.push({ mx: x, my: f, hw, x: x * 2, py: f * 2, x0: (x - hw) * 2, x1: (x + hw) * 2 });
    return 1;
  };
  // On a mirrored map, pads come in mirrored pairs (or sit on the middle line).
  const addM = (x, y, st) => {
    x |= 0;
    y |= 0;
    if (!fx.mirror) return add(x, y, st);
    if (Math.abs(x - 1000) < (fx.duo ? 20 : 175)) return add(1000, y, st);
    x = Math.min(x, 2000 - x);
    if (pads.some((p) => Math.hypot(p.mx - (2000 - x), p.my - y) < 350) || !add(x, y, st)) return 0;
    const L = pads[pads.length - 1],
      X = 2000 - L.mx; // the twin: same height, columns mirrored about x=1000
    for (let py = L.my - 40; py < L.my + 40; py++)
      for (let px = L.mx - L.hw; px < L.mx + L.hw; px++) mask[py * WW + 1999 - px] = mask[py * WW + px];
    pads.push({ mx: X, my: L.my, hw: L.hw, x: X * 2, py: L.py, x0: (X - L.hw) * 2, x1: (X + L.hw) * 2 });
    return 1;
  };
  if (!AIR) {
    if (!addM(m[2][0], m[2][1])) for (const s of sd) if (addM(s[0], s[1])) break;
    for (const [x, y] of fx.stops || []) addM(x, y); // fx.stops: landing pads at these spots (and their mirror twins)
    for (let k = 0; k < 60 && pads.length < (fx.pads || 4); k++) {
      const s = sd[Math.floor(r() * sd.length)];
      addM(s[0], s[1], 1);
    }
  } else for (const [x, y] of fx.stops || []) addM(x, y); // you start in the air, but can land there
  // fx.sides: pads on straight, vertical walls, [x of the wall, y of the middle, half the length, 1 if the ship stands to its right or -1]
  for (const [x, y, hw, side] of fx.sides || []) pads.push({ mx: x, my: y, hw, side, x: x * 2, py: y * 2, y0: (y - hw) * 2, y1: (y + hw) * 2 });
  // Vectorize the walls, then rebuild the collision mask from those same polygons: what you see is what you hit.
  FORMS = fx.forms ? buildForms(fx.forms, h) : null;
  const LP = trace(levelLedges(fx));
  WP = wallPath(LP);
  WE = WRAP || TILE ? edgePath(LP) : WP;
  SEAM = TILE && edgePath(LP, true);
  q.fillStyle = "#000";
  q.fillRect(0, 0, WW, HH);
  q.fillStyle = "#fff";
  q.fill(WP, "evenodd");
  dt = q.getImageData(0, 0, WW, HH).data;
  for (let i = 0; i < mask.length; i++) mask[i] = dt[i * 4] < 128 ? 1 : 0;
  if (fx.mirror)
    for (let y = 0; y < HH; y++) for (let x = 0; x < 1000; x++) mask[y * WW + 1999 - x] = mask[y * WW + x];
  physics = createPhysics({ mask, pads, options: fx, onThrust: thrustFx });
  RK = rgb(hs(h, sat ? 40 : 0, 20));
  ED = rgb(hs(h, sat ? 85 : 0, sat ? 62 : 72));
  RKm = rgb(hs(h, sat ? 45 : 0, 30));
  // fx.dim: quieter walls, so that they don't outshine pads and circles
  DIM = !!fx.dim;
  if (DIM) {
    RK = rgb(hs(h, sat ? 48 : 0, 16));
    ED = rgb(hs(h, sat ? 78 : 0, sat ? 43 : 50));
    RKm = rgb(hs(h, sat ? 60 : 0, 27));
  }
  mini = null;
  const p0 = AIR ? { mx: m[2][0], my: m[2][1], hw: 0, x: m[2][0] * 2, py: m[2][1] * 2, air: 1 } : pads[0];
  // fx.duo: the players start apart, on the start pad and its mirror twin; online, slot 0 takes the left one and slot 1 the right
  let p1 = (fx.duo && pads[1]) || p0;
  // fx.fission: they start side by side and face each other
  if (FISSION) {
    p1 = { ...p0, x: p0.x + FISSION.gap, heading: Math.PI };
    Object.assign(p0, { x: p0.x - FISSION.gap, heading: 0 });
  }
  const sw = mp && mp.slot == 1;
  P1 = physics.spawn(sw ? p1 : p0, "#7dff9a");
  P2 = physics.spawn(sw ? p0 : p1, "#b79bff");
  if (FISSION) {
    Object.assign(P1, { id: 1, team: 0 });
    Object.assign(P2, { id: 1, team: 1 });
  }
  ({ circ, bot } = createNavigation(FORMS || fx.thin ? botPhysics(q, fx) : physics, fx, p0, r));
  need = Math.floor(circ.length / 2) + 1;
  if (FORMS) {
    for (const c of circ) c.side = sideOf(FORMS, { ...c, a: 0 });
    setWorld(sideOf(FORMS, P1));
  }
  if (mode == "learn") {
    stage = 0;
    note = "";
    crashes = {};
    lesson = circ;
    circ = lesson.slice(0, 1);
  }
}
// The tutorial. It shows one circle at a time, then asks for a landing, and ends with a race against a slow bot.
let lesson = [],
  stage = 0, // the position in STEPS
  stageAt = 0, // when it began, in frames
  note = "", // what to say about the last crash
  noteAt = 0,
  crashes = {};
const racingSlowBot = () => mode == "learn" && stage == RACE,
  duel = () => mode == "bot" || mode == "online" || racingSlowBot(); // is there an opponent?
function learn(flying) {
  if (stage == RACE) {
    if (P1.n < need && P2.n < need) return;
    setLearned("done");
    if (P1.n >= need) endRound("You Win!", "But beware: other bots and humans are faster");
    else endRound("You Lose", "Have another go");
  } else if (stage == LANDED) {
    if (tm - stageAt > 330) startSlowRace();
  } else if (stage == LAND) {
    if (flying && P1.land && P1.pad == pads[1]) nextStage();
  } else if (P1.n >= circ.length) {
    if (circ.length < lesson.length) circ.push(lesson[circ.length]);
    nextStage();
  }
}
function nextStage() {
  stage++;
  stageAt = tm;
  note = "";
}
function startSlowRace() {
  const nav = createNavigation(physics, { ...CAVE[4], circ: RACE_CIRCLES }, pads[1], rng(1));
  hidePostActions();
  closeOverlay();
  parts = [];
  stage = RACE;
  circ = nav.circ;
  bot = slowBot(nav.bot, circ);
  need = 3;
  P1 = physics.spawn(pads[1], "#7dff9a");
  P2 = physics.spawn(pads[1], "#b79bff"); // both from the pad you've just landed on, as in a real race
  state = "play";
  cd = 300; // time to read what it's about
}
function noteCrash() {
  const pad = pads.find((p) => P1.x > p.x0 && P1.x < p.x1 && Math.abs(P1.y - p.py) < 40);
  note = crashNote({ onPad: !!pad, speed: Math.max(Math.abs(P1.vx), Math.abs(P1.vy)) }, crashes);
  noteAt = tm;
}
// While you learn on a touch screen, you can switch controls at any time. You then start from your pad again, since
// nobody should crash for having tried something.
const CTRL_ORDER = ["multi", "stick", "slider"];
function lessonLayout() {
  const w = Math.min(480, W - MW - 28),
    x = Math.min((W - w) / 2, W - MW - 20 - w),
    side = x > 180; // a wide screen has room beside the box, and less below it
  return { x, y: 8, w, tabs: CTRL_ORDER.map((id, i) => (side ? { id, x: 12, y: 8 + i * 50, w: 150, h: 44 } : { id, x: x + (i * w) / 3, y: 128, w: w / 3 - 6, h: 48 })) };
}
function tapTab(e) {
  if (!TOUCH || mode != "learn" || state != "play" || stage == RACE || overlay) return false;
  const [mx, my] = cpos(e),
    tab = lessonLayout().tabs.find((t) => mx >= t.x && mx < t.x + t.w && my >= t.y && my < t.y + t.h);
  if (!tab) return false;
  if (tab.id != ctrl) {
    setCtrl(tab.id);
    parts = [];
    Object.assign(P1, physics.spawn(P1.home, P1.col), { n: P1.n });
  }
  return true;
}
// fx.forms: a map made of tiles, some open and some of wall, where ships ride through the walls too. What stops them is the
// edge between the two, which is in the map's mask as a very thin wall. The kind of tile you're in is
// black and the other one has the wall colour (see forms.js). Against an opponent, whoever last flew through a crossing decides. The tiles outside are much darker. The crossings are tiles that are
// striped in both colours and open on all sides. Faint grey lines show the edges between tiles in the wall colour, and don't stop
// anyone.
const linesPath = (list) => {
  const p = new Path2D();
  for (const [x1, y1, x2, y2] of list) {
    p.moveTo(x1, y1);
    p.lineTo(x2, y2);
  }
  return p;
};
// Diagonal stripes across the whole map, as wide as the spaces between them.
const stripes = (width) => {
  const lines = [];
  for (let d = 0; d < 2 * WW; d += 2 * width * Math.SQRT2) lines.push([d, 0, d - WW, WW]);
  return { width, path: linesPath(lines) };
};
function buildForms({ tiles, walls, rim, around }, h) {
  // The minimap shows only the square around the map.
  const xs = rim.flatMap(([x, , X]) => [x, X]),
    ys = rim.flatMap(([, y, , Y]) => [y, Y]),
    x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    t = Math.max(...ys) - y,
    size = Math.max(w, t) * 1.08;
  return {
    view: [x + (w - size) / 2, y + (t - size) / 2, size],
    tiles,
    paths: tiles.map(wallPath), // open, wall and crossings
    edges: linesPath([...walls, ...rim]),
    stripes: stripes(8),
    miniStripes: stripes(size / 72),
    around: wallPath(around.flat()),
    aroundThin: wallPath(around[1]),
    outside: rgb(hs(h, 40, 8)),
    outsideThin: rgb(hs(h, 40, 12)),
    miniOutside: rgb(hs(h, 20, 17)), // plain, so that it can't be mistaken for an open tile
    miniWall: rgb(hs(h, 50, 42)), // brighter than in flight, so that it stands out at this size
  };
}
// The bot looks for walls only every few pixels, so it gets a mask with thicker ones.
function botPhysics(q, fx) {
  q.strokeStyle = "#000";
  q.lineWidth = 8;
  q.stroke(FORMS ? FORMS.edges : WP);
  const d = q.getImageData(0, 0, WW, HH).data,
    thick = new Uint8Array(WW * HH);
  for (let i = 0; i < thick.length; i++) thick[i] = d[i * 4] < 128 ? 1 : 0;
  const { solid } = createPhysics({ mask: thick, pads, options: fx });
  if (!fx.field) return { ...physics, solid };
  // It also keeps away from where the pull is nearly as strong as its engine, as if there were a wall.
  const most = (fx.thrust ?? 0.13) * 0.94;
  return { ...physics, solid: (x, y) => solid(x, y) || Math.hypot(...physics.gravAt(x, y)) > most };
}
// Draws such a map, also as the minimap. px is the size of a pixel there.
function drawForms(ctx, wallColour, side, px = 0) {
  const { paths, edges, around, aroundThin, outside, outsideThin, miniOutside } = FORMS;
  ctx.fillStyle = px ? miniOutside : outside;
  ctx.fillRect(0, 0, WW, HH);
  if (!px) {
    ctx.fillStyle = outsideThin;
    ctx.fill(aroundThin);
    ctx.strokeStyle = ED;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.15;
    ctx.stroke(around);
    ctx.globalAlpha = 1;
  }
  const wall = paths[1 - side],
    crossings = paths[2];
  ctx.fillStyle = "#000";
  ctx.fill(paths[side]);
  ctx.fill(crossings);
  ctx.fillStyle = wallColour;
  ctx.fill(wall);
  const { width, path } = px ? FORMS.miniStripes : FORMS.stripes;
  ctx.save();
  ctx.clip(crossings);
  ctx.strokeStyle = wallColour;
  ctx.lineWidth = width;
  ctx.stroke(path);
  ctx.restore();
  ctx.strokeStyle = "#fff"; // a faint grey, so that nobody takes these lines for walls
  ctx.lineWidth = px || 1;
  ctx.globalAlpha = px ? 0.15 : 0.25;
  ctx.stroke(wall);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ED;
  ctx.lineWidth = px || 1.5;
  ctx.stroke(edges);
}
function drawPads(ctx, width) {
  ctx.strokeStyle = "#ffdc3c";
  ctx.lineWidth = width;
  ctx.beginPath();
  // fx.climb: only the pad you'd start again from after a crash shows
  for (const p of CLIMB ? [P1.home] : pads) {
    const [dx, dy] = p.side ? [0, p.hw] : [p.hw, 0];
    ctx.moveTo(p.mx - dx, p.my - dy);
    ctx.lineTo(p.mx + dx, p.my + dy);
  }
  ctx.stroke();
}
// fx.fission: the control rods are of carbon, so they're dark grey, and they reach out of the reactor.
function drawRods(ctx, width) {
  ctx.fillStyle = "#26272d";
  ctx.strokeStyle = "#9a9da8";
  ctx.lineWidth = width;
  for (const r of FISSION.rods) {
    ctx.fillRect(...r);
    ctx.strokeRect(...r);
  }
}
function buildMini(side) {
  const n = Math.max(1, Math.round(MW * S)),
    c = document.createElement("canvas");
  c.width = c.height = n;
  const m = c.getContext("2d"),
    [x, y, size] = FORMS ? FORMS.view : [0, 0, WW],
    k = n / size;
  m.scale(k, k);
  m.translate(-x, -y);
  m.fillStyle = RKm;
  m.fillRect(0, 0, WW, HH);
  m.fillStyle = "#000";
  m.fill(WP, "evenodd");
  if (!DIM) {
    m.strokeStyle = ED;
    m.lineWidth = S / k;
    m.lineJoin = "round";
    m.stroke(WE);
  }
  if (FORMS) drawForms(m, FORMS.miniWall, side, S / k);
  if (FISSION) drawRods(m, S / k);
  if (!CLIMB) drawPads(m, (2 * S) / k); // there, the pad that shows changes during the race
  return c;
}
// Bubble pop when a circle is caught: the circle's ring bursts outward and fades, flinging a few droplets
// in the catcher's colour.
function pop(c, col) {
  parts.push({ x: c.x, y: c.y, vx: 0, vy: 0, l: 16, L: 16, c: "#fff", ring: 7 });
  for (let i = 0; i < 10; i++) {
    const a = i * 0.628 + Math.random() * 0.4,
      v = 2 + Math.random() * 1.5;
    parts.push({
      x: c.x + Math.cos(a) * 8,
      y: c.y + Math.sin(a) * 8,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      l: 14,
      L: 14,
      c: col,
      dr: 0.88,
      w: 2,
    });
  }
}
// Exhaust: three particles a frame, each already a random part of the way along its first frame's path,
// so they spread into a stream instead of stacking up.
// Out of both rear corners; while turning, only out of the outer one (thrust on the right to turn left).
function thrustFx(s, l, r) {
  const c = Math.cos(s.a),
    n = Math.sin(s.a),
    H = HULL[1],
    sides = l && !r ? [1] : r && !l ? [-1] : [1, -1],
    k = sides.length > 1 ? 2 : 3;
  for (const sd of sides) {
    const ox = H[0] * c - sd * H[1] * n,
      oy = H[0] * n + sd * H[1] * c;
    for (let i = 0; i < k; i++) {
      const vx = -c * 2.5 + (Math.random() - 0.5) + s.vx * 0.3,
        vy = -n * 2.5 + (Math.random() - 0.5) + s.vy * 0.3,
        f = Math.random();
      parts.push({ x: s.x + ox + vx * f, y: s.y + oy + vy * f, vx, vy, l: 22, L: 22, c: s.col });
    }
  }
}
// Crash: sparks in the ship's colour, starting from points all along the hull. Each piece keeps the ship's impact
// velocity as a directed drift, with an isotropic explosion burst superimposed, and gravity acts on it.
// The debris does not fade; it stays until the ship respawns.
function boom(s, hold = true) {
  const c = Math.cos(s.a),
    n = Math.sin(s.a);
  const edges = HULL.map((p, i) => {
    const q = HULL[(i + 1) % HULL.length],
      dx = q[0] - p[0],
      dy = q[1] - p[1];
    return { p, dx, dy, len: Math.hypot(dx, dy) };
  });
  const perim = edges.reduce((sum, e) => sum + e.len, 0),
    count = Math.max(0, Math.round(EXP.count)),
    minV = EXP.minSpeed,
    maxV = Math.max(minV, EXP.maxSpeed);
  for (let i = 0; i < count; i++) {
    let r = Math.random() * perim,
      e = edges[edges.length - 1];
    for (const q of edges) {
      if (r <= q.len) {
        e = q;
        break;
      }
      r -= q.len;
    }
    const t = Math.random(),
      lx = e.p[0] + e.dx * t,
      ly = e.p[1] + e.dy * t;
    const th = Math.random() * Math.PI * 2,
      v = minV + Math.random() ** EXP.curve * (maxV - minV);
    parts.push({
      x: s.x + lx * c - ly * n,
      y: s.y + lx * n + ly * c,
      vx: Math.cos(th) * v,
      vy: Math.sin(th) * v,
      mx: s.vx * EXP.carry,
      my: s.vy * EXP.carry,
      l: 1,
      L: 1,
      c: s.col,
      w: i % 3 ? EXP.thin : EXP.thick,
      hold: hold ? 1 : 0,
      owner: s,
      ...(!hold && { l: 50 + (i % 50), L: 100 }), // on a map without new ships, it fades
    });
  }
  if (EXP.flashFrames > 0)
    parts.push({
      x: s.x,
      y: s.y,
      vx: 0,
      vy: 0,
      mx: s.vx,
      my: s.vy,
      l: EXP.flashFrames,
      L: EXP.flashFrames,
      c: s.col,
      flash: EXP.flashSize,
    });
}
// Flying out of a crossing turns the world to the side you get to. The circles on the other side are gone until someone
// turns it back.
function setWorld(side) {
  world = side;
  for (const c of circ) {
    c.off = duel() && c.side !== side;
    c.pend = 0; // the Room drops a claim that came after the turn
  }
}
function crossed(s) {
  const before = s.crossing;
  s.crossing = !s.dead && inCrossing(FORMS, s);
  if (!before || s.crossing || s.dead || !duel() || state != "play") return;
  const side = sideOf(FORMS, s);
  // Always tell the Room, even if it looks right here: the opponent may have just turned it.
  if (mp) send({ t: "side", side });
  else if (side !== world) setWorld(side);
}
// fx.fission: a ship that touches a wall is gone for good, and one that touches a control rod just fades away. If it was the
// one in the lead, the nearest of the others takes over, with the camera and the count of circles.
function lose(s, reach) {
  if (atRod(FISSION.rods, s, reach)) parts.push({ x: s.x, y: s.y, vx: 0, vy: 0, l: 40, L: 40, c: s.col, hull: s.a });
  else boom(s, false);
  const others = extra[s.team];
  if (s !== P1 && s !== P2) others.splice(others.indexOf(s), 1);
  else if (others.length) {
    const far = (o) => Math.hypot(o.x - s.x, o.y - s.y),
      next = others.reduce((a, b) => (far(b) < far(a) ? b : a));
    others.splice(others.indexOf(next), 1);
    setLead(next, s);
  } else s.dead = 1e9; // nobody gets a new ship
}
function setLead(s, before) {
  s.n = before.n;
  if (s.team) P2 = s;
  else {
    P1 = s;
    glide = [glide[0] + before.x - s.x, glide[1] + before.y - s.y];
  }
}
const fleet = (team) => [team ? P2 : P1, ...extra[team]].filter((s) => !s.dead);
const join = (made) => contacts.join(made, [...fleet(0), ...(duel() ? fleet(1) : [])]);
const canSplit = (s, more = 0) => splits(s.id, fleet(s.team).length + more);
function split(s, v, n) {
  const made = pieces(s, v, n);
  for (const m of made) Object.assign(m, { tx: m.x, ty: m.y });
  if (s === P1 || s === P2) {
    setLead(made[0], s);
    extra[s.team].push(made[1]);
  } else extra[s.team].splice(extra[s.team].indexOf(s), 1, ...made);
  if (s.team) foeSplit.add(s.id);
  s.gone = 1;
  parts.push({ x: s.x, y: s.y, vx: 0, vy: 0, l: 14, L: 14, c: "#fff", flash: EXP.flashSize * 0.8 });
  return made;
}
// Two ships have collided, with these velocities afterwards. sa and sb say if they split. If not, they only bounce.
function collide(a, b, { va, vb, n, sa, sb }) {
  const after = (s, v, splitting) => (!s ? [] : splitting ? split(s, v, n) : [Object.assign(s, { vx: v[0], vy: v[1], land: 0 })]);
  join([...after(a, va, sa), ...after(b, vb, sb)]);
}
// A ship splits without a collision. Online, the Room hears about it first, so that it can't also split in a collision.
function decay(s, n) {
  if (s.gone || !canSplit(s)) return;
  if (mp) send({ t: "decay", a: s.id, n });
  else join(split(s, [s.vx, s.vy], n));
}
function react() {
  for (const [a, b] of contacts.find([...fleet(0), ...(duel() ? fleet(1) : [])])) {
    if (a.gone || b.gone) continue; // it has just split in another collision
    const after = { ...bounce(a, b), sa: canSplit(a) ? 1 : 0, sb: canSplit(b, a.team == b.team ? 1 : 0) ? 1 : 0 };
    if (mp) {
      // The Room tells both players, so that the same ships split on both screens. Each player reports what hits their own.
      if (a.team === 0) send({ t: "hit", a: a.id, b: b.id, own: b.team === 0 ? 1 : 0, ...after });
      continue;
    }
    collide(a, b, after);
  }
  for (const s of [...fleet(0), ...(mode == "bot" ? fleet(1) : [])]) if (decays()) decay(s, Math.random() * 2 * Math.PI);
}
// Zoom out to keep all your ships on the screen, as far as that makes sense, with the one in the lead at the centre.
const FURTHEST = 0.45;
function followFleet() {
  let to = 1;
  for (const s of extra[0]) to = Math.min(to, W / 2 / (Math.abs(s.x - P1.x) + 70), H / 2 / (Math.abs(s.y - P1.y) + 70));
  view += (Math.max(FURTHEST, to) - view) * 0.06;
  glide = glide.map((d) => d * 0.9);
}
// Online: where the opponent's ships are, as [id, x, y, vx, vy, a].
function foeShips(list) {
  const before = fleet(1);
  for (const [id, x, y, vx, vy, a] of list) {
    if (foeSplit.has(id) || id < 1) continue; // sent before they knew
    let s = before.find((s) => s.id === id);
    if (!s) extra[1].push((s = { ...P2, id, x, y }));
    Object.assign(s, { tx: x, ty: y, vx, vy, a });
  }
  const sent = new Set(list.map(([id]) => id));
  for (const s of before) {
    let id = s.id;
    while (id && !sent.has(id)) id >>= 1;
    if (!id) lose(s, 50); // neither it nor the ship that it comes from is there any more
  }
}
function step(s, l, r, t) {
  const event = physics.step(s, l, r, t, state === "play"),
    lead = extra[0].includes(s) ? P1 : extra[1].includes(s) ? P2 : s; // it has the count of circles
  if (event === "crash" && FISSION) {
    if (s === P1) shake = 16;
    lose(s);
  } else if (event === "crash") {
    boom(s);
    if (s === P1) shake = 16;
    if (s === P1 && mode == "learn" && state == "play") noteCrash();
  }
  if (event === "respawn") parts = parts.filter((p) => p.owner !== s);
  if (FORMS) crossed(s);
  if (event !== "flying" && event !== "landed") return;
  if (state == "play")
    for (const c of circ)
      if (!c.t && !c.off && Math.hypot(c.x - s.x, c.y - s.y) < 26) {
        if (!mp) {
          c.t = 1;
          lead.n++;
          pop(c, s.col);
          if (FISSION) return decay(s, s.a); // the pieces part to its left and right
        } else if (lead === P1 && !c.pend) {
          c.pend = 1;
          c.by = s;
          send({ t: "take", i: circ.indexOf(c), ...(FORMS && { side: world }) });
        }
      }
}
// fx.fission: someone has no ships left. If you both lost your last one at once, the circles decide.
function lastShip() {
  if (mode == "online") {
    if (!P1.told) send({ t: "lost" });
    P1.told = 1;
  } else if (mode == "time") endRound("Crashed!");
  else {
    const both = P1.dead && P2.dead,
      lead = both ? P1.n - P2.n : P2.dead ? 1 : -1;
    if (!lead) return endRound("Draw", NOBODY);
    wins[lead > 0 ? 0 : 1]++;
    record.add(MAPS[map][4].seed, "bot", lead > 0);
    endRound(lead > 0 ? "You Win!" : "You Lose", both ? NOBODY : lead > 0 ? FOE_LOST : YOU_LOST);
  }
}
const fmt = (f) => {
  const s = f / 60;
  return Math.floor(s / 60) + ":" + (s % 60).toFixed(1).padStart(4, "0");
};
function update() {
  if (overlay && mode != "online") return;
  if (shake > 0) shake--;
  for (const p of parts) {
    const ox = p.x,
      oy = p.y;
    p.x += p.vx;
    p.y += p.vy;
    if (p.dr && !p.hold) {
      p.vx *= p.dr;
      p.vy *= p.dr;
    }
    if (p.mx != null) {
      const [gx, gy] = physics.gravAt(p.x, p.y, p.mx, p.my);
      p.mx += gx;
      p.my += gy;
      p.x += p.mx;
      p.y += p.my;
      if (!p.hold) {
        p.mx *= 0.997;
        p.my *= 0.997;
      }
    }
    if (state == "menu" || state == "welcome") {
      // Menu effects already live in screen coordinates.
    } else {
      if (TORUS) {
        p.x = ((p.x % WD) + WD) % WD;
        p.y = ((p.y % WD) + WD) % WD;
      }
      if (physics.ghostHorizon(ox, oy, p.x, p.y)) {
        p.gone = 1;
        continue;
      }
    }
    if (!p.hold) p.l--;
  }
  parts = parts.filter((p) => !p.gone && (p.hold || p.l > 0));
  if (state == "menu" || state == "welcome") updateMenuScene();
  if (overlay || ctrl !== "stick") aim = null;
  if (state != "play" && state != "over") return;
  if (cd > 0) {
    cd--;
    return;
  }
  // Once a round is over, ships fly on as if nobody touched the controls (they may well crash).
  const live = state == "play",
    turn = live || state == "over";
  let sl = 0,
    sr = 0,
    st = 0;
  if (TOUCH && !overlay) {
    if (ctrl === "stick" && aim) {
      const { d, e, aligned } = aimDir(P1.a);
      if (d > AIM_DEAD) {
        sl = e < -0.05 ? 1 : 0;
        sr = e > 0.05 ? 1 : 0;
      }
      if (live && aim.thrust) {
        if (P1.land) aim.lift = AIM_LIFT;
        if (aim.lift > 0) {
          st = 1;
          aim.lift--;
        } else st = aligned ? 1 : 0;
      } else aim.lift = 0;
    } else if (ctrl === "slider") {
      sl = TK.l;
      sr = TK.r;
      st = live ? TK.t : 0;
    } else if (ctrl === "multi") {
      sl = MT.l ? 1 : 0;
      sr = MT.r ? 1 : 0;
      st = live ? (MT.t ? 1 : 0) : 0;
    }
  }
  const tl = turn ? K.l | sl : 0,
    tr = turn ? K.r | sr : 0,
    tt = live ? K.t | st : 0; // after the race: still turning, no thrust
  const flying = !P1.land && !P1.dead; // respawning on a pad isn't a landing
  for (const s of [P1, ...extra[0]]) step(s, tl, tr, tt);
  if (mode == "online") {
    for (const s of [P2, ...extra[1]]) {
      interpolateShip(s, WRAP, TORUS);
      if (P2.th && !s.dead) thrustFx(s);
    }
    if (++tick % 3 == 0)
      send({
        t: "s",
        // Preserve the exact parked pose the other player already sees at spawn.
        x: P1.land ? P1.x : P1.x | 0,
        y: P1.land ? P1.y : P1.y | 0,
        vx: +P1.vx.toFixed(2),
        vy: +P1.vy.toFixed(2),
        a: P1.land ? P1.a : +P1.a.toFixed(2),
        d: P1.dead ? 1 : 0,
        th: tt && !P1.dead ? 1 : 0,
        ...(FISSION && { i: P1.id, f: extra[0].map((s) => [s.id, s.x | 0, s.y | 0, +s.vx.toFixed(2), +s.vy.toFixed(2), +s.a.toFixed(2)]) }),
      });
  } else if (duel()) {
    const [l, r, t] = live ? bot(P2) : [0, 0, 0];
    for (const s of [P2, ...extra[1]]) step(s, l, r, t);
  } else if (live) tm++;
  if (FISSION) followFleet();
  if (!live) return;
  if (FISSION) {
    react();
    if (P1.dead || (P2.dead && mode == "bot")) return lastShip();
  }
  if (mode == "learn") learn(flying);
  else if (mode == "time") {
    if (P1.n >= circ.length) {
      times.submit(MAPS[map][4].seed, tm);
      endRound(`All ${circ.length} in ${fmt(tm)}`);
    }
  } else if (mode == "bot" && (P1.n >= need || P2.n >= need)) {
    if (P1.n > P2.n) {
      wins[0]++;
      record.add(MAPS[map][4].seed, "bot", true);
      endRound("You Win!");
    } else if (P1.n < P2.n) {
      wins[1]++;
      record.add(MAPS[map][4].seed, "bot", false);
      endRound("You Lose");
    } else endRound("Draw");
  }
}
// Where world x lands on screen; on a wraparound map, the copy nearest the view.
const sx = (x) => {
  let d = x - camx;
  if (TORUS) {
    d = ((((d - W / 2 + WD / 2) % WD) + WD) % WD) - WD / 2 + W / 2;
  } else if (WRAP) {
    if (d < W / 2 - WD / 2) d += WD;
    else if (d > W / 2 + WD / 2) d -= WD;
  }
  return d;
};
const sy = (y) => {
  let d = y - camy;
  if (TORUS) {
    d = ((((d - H / 2 + WD / 2) % WD) + WD) % WD) - WD / 2 + H / 2;
  }
  return d;
};
function shipDraw(s) {
  if (s.dead) return;
  g.save();
  g.translate(sx(s.x), sy(s.y));
  g.rotate(s.a);
  g.strokeStyle = s.col;
  g.lineWidth = 2 / Math.sqrt(view); // still easy to see when zoomed out
  g.beginPath();
  g.moveTo(22, 0);
  g.lineTo(-16, 13);
  g.lineTo(-8, 0);
  g.lineTo(-16, -13);
  g.closePath();
  g.stroke();
  g.restore();
}
// Big text (24px and up) in the arcade face, a little smaller since it runs wide; small text stays in Georgia.
function txt(t, x, y, sz, col, al) {
  g.font = sz >= 24 ? `${Math.round(sz * 0.82)}px Audiowide,Georgia,serif` : `italic ${sz}px Georgia,serif`;
  g.fillStyle = col;
  g.textAlign = al || "center";
  g.fillText(t, x, y);
}
// A line of small text in which [A], [Ctrl] or [←] is drawn as that key on a keyboard. Shrinks to fit the room, if given.
function keyTxt(t, x, y, sz, col, al, room = Infinity) {
  const cap = sz * 1.36,
    face = `${Math.round(sz * 0.82)}px system-ui,sans-serif`; // upright, so that a key doesn't read as part of the sentence
  txt("", 0, 0, sz, col, "left");
  const text = g.font;
  const parts = t.split(/\[(.+?)\]/).map((s, i) => {
    const key = i % 2 == 1;
    g.font = key ? face : text;
    const w = g.measureText(s).width;
    return { s, key, w: key ? Math.max(cap, w + sz * 0.8) : w };
  });
  const w = parts.reduce((sum, p) => sum + p.w, 0),
    k = Math.min(1, room / w);
  g.save();
  g.translate(al == "left" ? x : x - (w * k) / 2, y);
  g.scale(k, 1);
  g.strokeStyle = col;
  g.lineWidth = 1.5;
  g.lineCap = g.lineJoin = "round";
  let at = 0;
  for (const p of parts) {
    g.font = p.key ? face : text;
    g.textAlign = p.key ? "center" : "left";
    if (!p.key) g.fillText(p.s, at, 0);
    else {
      const cx = at + p.w / 2,
        cy = -sz * 0.32,
        turn = { "→": 0, "↓": 1, "←": 2, "↑": 3 }[p.s];
      g.beginPath();
      g.roundRect(at + 0.75, cy - cap / 2, p.w - 1.5, cap, sz * 0.26);
      g.stroke();
      if (turn == null) g.fillText(p.s, cx, cy + sz * 0.29);
      else {
        // Fonts draw arrows in all sorts of ways, so these are lines.
        const a = sz * 0.36,
          b = sz * 0.28;
        g.save();
        g.translate(cx, cy);
        g.rotate((turn * Math.PI) / 2);
        g.beginPath();
        g.moveTo(-a, 0);
        g.lineTo(a, 0);
        g.moveTo(a - b, -b);
        g.lineTo(a, 0);
        g.lineTo(a - b, b);
        g.stroke();
        g.restore();
      }
    }
    at += p.w;
  }
  g.restore();
}
// A titled box above the result, with room for this many rows under a heading of the given height. Returns where it is.
function resultBox(title, rows, heading = 0) {
  const bottom = H / 2 - 62 - (mode == "time" ? 0 : 10), // clear of the result, which is larger after a race
    row = Math.min(34, (bottom - 64 - heading) / rows), // closer together on a phone on its side
    w = Math.min(W - 40, 480),
    h = 56 + heading + rows * row,
    x = (W - w) / 2,
    y = bottom - h;
  g.fillStyle = "rgba(11,11,20,.88)";
  g.strokeStyle = "#556";
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(x, y, w, h, 16);
  g.fill();
  g.stroke();
  txt(title, W / 2, y + 35, 28, "#b9bdff");
  return { x, y, w, row };
}
// Your wins and losses so far on the map you've just raced on. The line that the race counted towards is yellow.
function drawRecord() {
  const { x, y, w, row } = resultBox(NAMES[map], 2, 20),
    won = x + w - 112,
    lost = x + w - 20,
    counts = record.on(MAPS[map][4].seed); // read each frame, but only while the box shows
  txt("won", won, y + 60, 18, "#8f93c8", "right");
  txt("lost", lost, y + 60, 18, "#8f93c8", "right");
  [["Against the bot", "bot"], ["Against humans", "humans"]].forEach(([label, foe], i) => {
    const ry = y + 65 + (i + 0.7) * row,
      col = msg != CALLED_OFF && (foe == "bot") == (mode == "bot") ? "#ffdc3c" : "#cfd2ff",
      [a, b] = counts[foe];
    txt(b, lost, ry, 25, col, "right");
    txt(a, won, ry, 25, col, "right");
    const room = won - g.measureText(a).width - x - 34;
    g.textAlign = "left";
    g.fillText(label, x + 20, ry, room);
  });
}
// The map's best times worldwide, in a box above the result once a time trial is over.
function drawHighscores() {
  const top = times.data?.top;
  if (!top?.length) return;
  const { x, y, w, row } = resultBox("High Scores", top.length);
  top.forEach(({ c, f, you, now }, i) => {
    const ry = y + 45 + (i + 0.7) * row,
      col = now ? "#ffdc3c" : you ? "#7dff9a" : "#cfd2ff", // the run you've just flown, your others, everyone else's
      time = fmt(f);
    txt(time, x + w - 20, ry, 25, col, "right");
    const room = w - 88 - g.measureText(time).width;
    txt(i + 1, x + 20, ry, 25, col, "left");
    g.fillText(cname(c) + (you ? " (You)" : ""), x + 54, ry, room); // the longest country names get squeezed
  });
}
// The medals as the Worker names them, and their colours.
const MEDALS = [
  ["g", "#ffdc3c"],
  ["s", "#d5dae6"],
  ["b", "#d98f56"],
];
// The Hall of Fame has two views under one title: every map with its record, and the medals by country.
let fameTab = "records",
  fameSel = 0, // what the mouse is over or the arrow keys have picked: a map's place in the list, "tabs", "back" or -1
  fameCol = 0; // the column you left for the tabs, to return to
const FAME_TABS = [
  ["records", "Records"],
  ["medals", "Medals"],
];
// The maps go in as few columns as fit the screen's height, so nothing scrolls. The medals start at the same height,
// so that the title stays put when you switch. The tabs are at the bottom, because the online line can cover the top.
function fameLayout() {
  const top = 120, // leaves room for the online line, which sits at the top of the screen
    space = H - top - 122,
    most = Math.max(1, Math.floor((W - 20) / 240));
  let cols = Math.min(2, most);
  while (cols < most && Math.ceil(NAMES.length / cols) * 48 > space) cols++;
  const rows = Math.ceil(NAMES.length / cols),
    row = Math.min(58, space / rows),
    cw = Math.min(360, (W - 20) / cols),
    y0 = top + (space - rows * row) / 2;
  return {
    rows,
    row,
    cw,
    x0: (W - cols * cw) / 2,
    y0,
    tabs: FAME_TABS.map(([id, label], i) => ({ id, label, x: W / 2 - 146 + i * 150, y: H - 110, w: 142, h: 40 })),
  };
}
// The maps can only be picked while they show.
const fameAt = () => (fameSel >= 0 && !(fameTab == "records" && times.records) ? -1 : fameSel);
// The arrow keys move the way things are laid out: the columns of maps, then the tabs, then Back.
function fameKey(code) {
  const { rows } = fameLayout(),
    n = MAP_ORDER.length,
    maps = fameTab == "records" && !!times.records,
    at = fameAt(),
    side = code == "ArrowRight" ? 1 : code == "ArrowLeft" ? -1 : 0,
    down = code == "ArrowDown",
    last = (col) => Math.min(n, (col + 1) * rows) - 1; // the bottom of a column; the last one may be shorter
  if (at == "tabs") {
    if (side) fameTab = side < 0 ? "records" : "medals";
    else if (down) fameSel = "back";
    else if (maps) fameSel = last(Math.min(fameCol, Math.ceil(n / rows) - 1));
  } else if (at == "back") {
    if (!side && !down) fameSel = "tabs";
  } else if (at < 0) fameSel = maps ? 0 : "tabs";
  else {
    const col = Math.floor(at / rows),
      to = col + side;
    if (side) {
      if (to >= 0 && to * rows < n) fameSel = Math.min(at + side * rows, n - 1);
    } else if (!down) fameSel = at % rows ? at - 1 : at;
    else if (at < last(col)) fameSel = at + 1;
    else {
      fameCol = col;
      fameSel = "tabs";
    }
  }
}
// What's at a point: a map, by its place in the list, "back" or -1.
function fameHit(x, y) {
  if (y >= H - 64) return "back";
  const { rows, row, cw, x0, y0 } = fameLayout(),
    c = Math.floor((x - x0) / cw),
    i = Math.floor((y - y0 + 4) / row), // a line's text starts a little below its top
    k = c * rows + i;
  return fameTab == "records" && times.records && c >= 0 && i >= 0 && i < rows && k < MAP_ORDER.length ? k : -1;
}
function drawFame() {
  const at = fameLayout(),
    { records, failed } = times;
  txt("Hall of Fame", W / 2, at.y0 - 44, 48, "#b9bdff");
  for (const { id, label, x, y, w, h } of at.tabs) {
    const on = id == fameTab;
    if (on) {
      g.strokeStyle = !TOUCH && fameSel == "tabs" ? "#ffdc3c" : "#b9bdff";
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(x, y, w, h, 12);
      g.stroke();
    }
    txt(label, x + w / 2, y + 28, 24, on ? "#e4e5ff" : "#8f93c8");
  }
  if (!TOUCH && fameSel == "back") {
    g.strokeStyle = "#ffdc3c";
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(W / 2 - 71, H - 57, 142, 42, 12);
    g.stroke();
  }
  txt("Back", W / 2, H - 28, 26, "#cfd2ff");
  if (!records) return txt(failed ? "Can\u2019t load the records right now" : "Loading…", W / 2, H / 2, 20, "#8f93c8");
  txt(fameTab == "medals" ? "the three fastest runs on every map" : "pick a map to go for its record", W / 2, at.y0 - 14, 17, "#8f93c8");
  if (fameTab == "medals") drawMedals(at.y0);
  else drawRecords(at, records);
}
function drawRecords({ rows, row, cw, x0, y0 }, records) {
  MAP_ORDER.forEach((mi, k) => {
    // Alphabetical down each column, unlike Change Map, because here you read rather than steer through a grid.
    const x = x0 + Math.floor(k / rows) * cw + 14,
      y = y0 + (k % rows) * row,
      right = x + cw - 28,
      r = records[MAPS[mi][4].seed],
      mine = r?.c == myC; // on another of your devices, or a compatriot's
    let room = cw - 28;
    if (!TOUCH && k == fameSel) {
      g.strokeStyle = "#ffdc3c";
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(x - 10, y - 3, cw - 8, Math.min(row - 2, 50), 10);
      g.stroke();
    }
    if (r) {
      const time = fmt(r.f);
      txt(time, right, y + 20, 24, r.you || mine ? "#7dff9a" : "#ffdc3c", "right");
      room -= g.measureText(time).width + 12;
    }
    txt("", x, y, 24, "#cfd2ff", "left");
    g.fillText(NAMES[mi], x, y + 20, room);
    txt("", x, y, 17, r?.you || mine ? "#7dff9a" : "#8f93c8", "left");
    g.fillText(r ? cname(r.c) + (r.you ? " (You)" : "") : "no record yet", x, y + 39, cw - 28);
  });
}
// The medal table, laid out as at the Olympics. Yours is green, and if there are more countries than fit, it takes the last line.
function drawMedals(y0) {
  const all = times.medals || [];
  if (!all.length) return txt("no medals yet", W / 2, H / 2, 20, "#8f93c8");
  const w = Math.min(W - 40, 560),
    x = (W - w) / 2,
    row = 42,
    right = x + w - 4,
    cols = [right - 204, right - 144, right - 84], // the middle of each medal's column
    fit = Math.max(1, Math.floor((H - 122 - y0 - 40) / row)),
    mine = all.findIndex((m) => m.c == myC),
    shown = all.slice(0, fit);
  if (mine >= fit) shown[fit - 1] = all[mine];
  MEDALS.forEach(([, col], i) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(cols[i], y0 + 14, 11, 0, 6.283);
    g.fill();
  });
  txt("total", right, y0 + 20, 18, "#8f93c8", "right");
  shown.forEach((m, i) => {
    const y = y0 + 68 + i * row,
      you = m.c == myC,
      place = all.findIndex((o) => MEDALS.every(([k]) => o[k] == m[k])) + 1; // level countries share a place
    txt(place, x + 4, y, 25, "#8f93c8", "left");
    MEDALS.forEach(([k, col], j) => txt(m[k], cols[j], y, 25, m[k] ? col : "#556"));
    txt(m.g + m.s + m.b, right, y, 25, "#cfd2ff", "right");
    txt("", x, y, 25, you ? "#7dff9a" : "#cfd2ff", "left");
    g.fillText(cname(m.c), x + 48, y, cols[0] - 36 - x - 48); // the longest country names get squeezed
  });
}
// The tutorial starts with this on a touch screen: the three ways to steer, each with a small picture.
function steerCards() {
  const w = Math.min(W - 40, 500);
  return CTRL_ORDER.map((id, i) => ({ id, x: (W - w) / 2, y: oy() + 138 + i * 136, w, h: 124 }));
}
function drawSteer() {
  txt("How do you want to steer?", W / 2, oy() + 74, 38, "#e4e5ff");
  txt("Take your pick. You can switch while you practise.", W / 2, oy() + 112, 18, "#8f93c8");
  for (const { id, x, y, w, h } of steerCards()) {
    const sel = ctrl === id;
    g.strokeStyle = sel ? "#7dff9a" : "#556";
    g.fillStyle = sel ? "rgba(125,255,154,.1)" : "rgba(22,22,40,.6)";
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(x, y, w, h, 16);
    g.fill();
    g.stroke();
    steerPicture(id, x + 16, y + 22);
    txt(CTRL_NAMES[id], x + 140, y + 44, 28, sel ? "#7dff9a" : "#cfd2ff", "left");
    STEERING[id].forEach((s, i) => txt(s, x + 140, y + 74 + i * 24, 18, "#cfd2ff", "left"));
  }
}
// 108 x 80: teal is where you thrust, blue where you turn.
function steerPicture(id, x, y) {
  const teal = "79,232,200",
    blue = "143,163,255",
    ring = (cx, cy, r, col, fill = 0.25) => {
      g.strokeStyle = `rgb(${col})`;
      g.fillStyle = `rgba(${col},${fill})`;
      g.beginPath();
      g.arc(cx, cy, r, 0, 6.283);
      g.fill();
      g.stroke();
    },
    box = (bx, by, w, h, col) => {
      g.fillStyle = `rgba(${col},.25)`;
      g.fillRect(bx, by, w, h);
    },
    arrow = (cx, cy, d) => {
      g.fillStyle = "#cfd2ff";
      g.beginPath();
      g.moveTo(cx + d * 5, cy);
      g.lineTo(cx - d * 4, cy - 6);
      g.lineTo(cx - d * 4, cy + 6);
      g.fill();
    };
  g.save();
  g.lineWidth = 2;
  if (id == "multi") {
    box(x, y, 54, 80, teal);
    box(x + 56, y, 25, 80, blue);
    box(x + 83, y, 25, 80, blue);
    ring(x + 27, y + 54, 16, teal);
    arrow(x + 68, y + 54, -1);
    arrow(x + 96, y + 54, 1);
  } else if (id == "stick") {
    ring(x + 46, y + 48, 27, blue, 0.12);
    g.strokeStyle = "#ffdc3c";
    g.beginPath();
    g.moveTo(x + 46, y + 48);
    g.lineTo(x + 80, y + 14);
    g.stroke();
    ring(x + 80, y + 14, 8, teal, 0.9);
  } else {
    box(x, y + 40, 26, 30, blue);
    box(x + 38, y + 40, 32, 30, teal);
    box(x + 82, y + 40, 26, 30, blue);
    g.strokeStyle = `rgba(${teal},.6)`;
    g.beginPath();
    for (const bx of [x + 27, x + 71])
      for (let i = 0; i < 3; i++) {
        g.moveTo(bx + i * 4, y + 66);
        g.lineTo(bx + i * 4 + 3, y + 44);
      }
    g.stroke();
    arrow(x + 13, y + 55, -1);
    arrow(x + 95, y + 55, 1);
  }
  g.restore();
}
// The tutorial's current step, in a box beside the minimap, and an arrow by the ship when the goal is out of view.
function drawLesson() {
  if (state != "play") return;
  const { x, y, w, tabs } = lessonLayout(),
    [title, how] = STEPS[stage](TOUCH ? ctrl : "keys"),
    // Long enough to read, whatever happens next. It has a line of its own, so it doesn't hide what to do.
    crashed = note && stage != RACE && tm - noteAt < 420,
    room = w - 32;
  g.fillStyle = "rgba(11,11,20,.88)";
  g.strokeStyle = "#556";
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(x, y, w, crashed ? 112 : 84, 16);
  g.fill();
  g.stroke();
  const steps = STEPS.length - 1, // the landing and the word on it are one step
    n = stage < LANDED ? stage + 1 : stage;
  txt(`${n}/${steps}`, x + w - 16, y + 32, 16, "#8f93c8", "right");
  txt("", x, 0, 26, stage == LANDED ? "#7dff9a" : "#ffdc3c", "left");
  g.fillText(title, x + 16, y + 34, room - 40);
  keyTxt(how, x + 16, y + 64, 18, "#cfd2ff", "left", room);
  if (crashed) {
    g.fillStyle = "#ff8a8a";
    g.fillText(note, x + 16, y + 94, room);
  }
  if (stage == RACE) return;
  if (TOUCH)
    for (const t of tabs) {
      const sel = ctrl === t.id;
      g.fillStyle = sel ? "rgba(20,50,40,.88)" : "rgba(22,22,40,.88)";
      g.strokeStyle = sel ? "#7dff9a" : "#556";
      g.lineWidth = 1.5;
      g.beginPath();
      g.roundRect(t.x, t.y, t.w, t.h, 12);
      g.fill();
      g.stroke();
      txt(CTRL_NAMES[t.id], t.x + t.w / 2, t.y + t.h / 2 + 6, 18, sel ? "#7dff9a" : "#cfd2ff");
    }
  const goal = circ.find((c) => !c.t);
  if (P1.dead || stage == LANDED) return;
  const gx = sx(goal ? goal.x : pads[1].x),
    gy = sy(goal ? goal.y : pads[1].py);
  if (gx > 20 && gx < W - 20 && gy > 20 && gy < H - 20) return;
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(Math.atan2(gy - H / 2, gx - W / 2));
  g.fillStyle = "#ffdc3c";
  g.beginPath();
  g.moveTo(84, 0);
  g.lineTo(66, -9);
  g.lineTo(66, 9);
  g.fill();
  g.restore();
}
function drawAim() {
  if (!TOUCH || ctrl !== "stick" || overlay || (state != "play" && state != "over") || (state == "over" && postActionsReady())) return;
  const [ax, ay] = aimBase(),
    active = !!aim;
  let dx = 0,
    dy = 0,
    d = 0,
    thrust = false;
  if (active) {
    dx = aim.x - ax;
    dy = aim.y - ay;
    d = Math.hypot(dx, dy);
    thrust = aim.thrust && (aim.lift > 0 || aimDir(P1.a).aligned);
  }
  const ux = d ? dx / d : 0,
    uy = d ? dy / d : 0,
    shown = active && d > AIM_DEAD ? Math.min(d, AIM_R * 1.35) : 0,
    col = thrust ? "#ffdc3c" : "#cfd2ff";
  g.save();
  g.strokeStyle = col;
  g.fillStyle = col;
  g.lineWidth = 2.5;
  g.globalAlpha = active ? 0.6 : 0.32;
  g.beginPath();
  g.arc(ax, ay, AIM_R, 0, 6.283);
  g.stroke();
  if (shown) {
    g.globalAlpha = 0.75;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(ax + ux * shown, ay + uy * shown);
    g.stroke();
  } else {
    g.globalAlpha = 0.25;
    g.beginPath();
    g.arc(ax, ay, 4, 0, 6.283);
    g.fill();
  }
  g.globalAlpha = active ? 0.95 : 0.5;
  g.beginPath();
  g.arc(ax + ux * shown, ay + uy * shown, thrust ? 9 : 7, 0, 6.283);
  g.fill();
  g.restore();
}
function drawOverlay() {
  const b = overlayBox();
  g.save();
  g.fillStyle = "rgba(0,0,0,.62)";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#0b0b14";
  g.strokeStyle = "#556";
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(b.x, b.y, b.w, b.h, 16);
  g.fill();
  g.stroke();
  const frame = (y, h, col) => {
    const fw = Math.min(480, b.w - 28);
    g.save();
    g.strokeStyle = col;
    g.globalAlpha = 0.7;
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(W / 2 - fw / 2, y, fw, h, 12);
    g.stroke();
    g.restore();
  };
  if (overlay == "main") {
    txt(state == "play" && mode != "online" ? "Paused" : "Menu", W / 2, b.y + 56, 34, "#b9bdff");
    const opts = overlayMainOpts();
    opts.forEach((s, i) => {
      const y = b.y + 140 + i * 56,
        exit = s == "Exit to Main Menu",
        col = (s == "Resign" || s == "Withdraw") && state != "play" ? "#556" : exit ? "#ff8a8a" : omSel === i ? "#7dff9a" : "#cfd2ff";
      if (omSel === i) frame(y - 36, 52, exit ? "#ff8a8a" : "#7dff9a");
      txt(s, W / 2, y, 26, col);
    });
    keyTxt("Tap outside or press [P] or [M] to resume", W / 2, b.y + b.h - 22, 14, "#8f93c8");
  } else if (overlay == "controls") {
    txt("Change Controls", W / 2, b.y + 56, 30, "#b9bdff");
    if (TOUCH) {
      CTRLS.forEach((id, i) => {
        const y = b.y + 130 + i * 52,
          cur = ctrl === id;
        if (omSel === i) frame(y - 31, 44, "#7dff9a");
        txt((cur ? "● " : "○ ") + CTRL_NAMES[id], W / 2, y, 24, omSel === i || cur ? "#7dff9a" : "#cfd2ff");
      });
      if (omSel === 3) frame(b.y + b.h - 65, 44, "#7dff9a");
      txt("Back", W / 2, b.y + b.h - 34, 22, omSel === 3 ? "#7dff9a" : "#cfd2ff");
    } else {
      KEYBINDS.forEach((s, i) => keyTxt(s, W / 2, b.y + 122 + i * 31, 17, "#cfd2ff", "center", b.w - 32));
      if (omSel === 0) frame(b.y + b.h - 65, 44, "#7dff9a");
      txt("Back", W / 2, b.y + b.h - 34, 22, omSel === 0 ? "#7dff9a" : "#cfd2ff");
    }
  } else if (overlay == "maps") {
    txt(state == "lobby" ? "Pick a map" : "Change Map", W / 2, b.y + 48, 30, "#b9bdff");
    const x0 = b.x + 16,
      y0 = b.y + 80,
      cw = (b.w - 32) / b.cols,
      rh = 34,
      current = state == "lobby" ? pick : map;
    MAP_ORDER.forEach((mi, k) => {
      const col = k % b.cols,
        row = Math.floor(k / b.cols),
        x = x0 + col * cw,
        y = y0 + row * rh + 24;
      if (omSel === k || current === mi) {
        g.fillStyle = omSel === k ? "rgba(255,220,60,.15)" : "rgba(125,255,154,.12)";
        g.fillRect(x + 2, y - 20, cw - 4, 28);
      }
      if (omSel === k) {
        g.save();
        g.strokeStyle = "#ffdc3c";
        g.globalAlpha = 0.7;
        g.lineWidth = 2;
        g.beginPath();
        g.roundRect(x + 2, y - 21, cw - 6, 30, 8);
        g.stroke();
        g.restore();
      }
      txt(NAMES[mi], x + 6, y, 15, omSel === k ? "#ffdc3c" : current === mi ? "#7dff9a" : "#cfd2ff", "left");
    });
    if (omSel === MAP_ORDER.length) frame(b.y + b.h - 47, 44, "#7dff9a");
    txt(state == "lobby" ? "Any map" : "Back", W / 2, b.y + b.h - 16, 20, omSel === MAP_ORDER.length || current == null ? "#7dff9a" : "#cfd2ff");
  }
  g.restore();
}
function drawMenuScene() {
  g.save();
  g.fillStyle = "#070912";
  g.fillRect(0, 0, W, H);
  const period = 2016;
  const sx0 = (x) => {
    let d = x - menuCam;
    d = menuMod(d + period / 2, period) - period / 2;
    return W / 2 + d;
  };
  g.globalAlpha = 0.42;
  g.fillStyle = "#526069";
  g.strokeStyle = "#9aa8ad";
  g.lineWidth = 2;
  menuRocks.forEach(([rx, ry, rr], ri) => {
    for (const k of [-1, 0, 1]) {
      const cx = sx0(rx + k * period);
      if (cx < -rr || cx > W + rr) continue;
      const shapes = [
        [[-1,.05],[-.55,-.78],[-.08,-.42],[.42,-.72],[1,-.12],[.72,.5],[.12,.62],[-.48,.42]],
        [[-1,.18],[-.72,-.38],[-.82,-.82],[-.18,-1],[.38,-.52],[.96,-.28],[.68,.58],[.05,.38]],
        [[-1,-.08],[-.62,-.62],[-.12,-.48],[.18,-.92],[.58,-.46],[1,.08],[.62,.68],[.08,.48]],
        [[-1,.28],[-.76,-.18],[-.5,-.58],[-.08,-.38],[.28,-.78],[.72,-.22],[1,.18],[.46,.58]],
        [[-1,.12],[-.68,-.48],[-.38,-.92],[.05,-.62],[.52,-.82],[1,-.04],[.82,.48],[.18,.72]],
      ];
      g.beginPath();
      shapes[ri % shapes.length].forEach(([px, py], i) => {
        const x = cx + px * rr,
          y = ry + py * rr;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      });
      g.closePath();
      g.fill();
      g.stroke();
    }
  });
  g.strokeStyle = "#dfe6ff";
  g.lineWidth = 1.5;
  for (const c of menuCircles || []) {
    for (const k of [-1, 0, 1]) {
      const cx = sx0(c.x + k * period);
      if (cx < -10 || cx > W + 10) continue;
      g.beginPath();
      g.arc(cx, c.y, 7, 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.restore();
  g.fillStyle = "rgba(0,0,0,.58)";
  g.fillRect(0, 0, W, H);
}
function draw() {
  const side = !FORMS ? 0 : duel() ? world : sideOf(FORMS, P1);
  syncLobbyAndSettings();
  lobby.sync();
  mapAsk.render();
  if (state == "over") syncPostActions();
  backKey.sync();
  if (TOUCH && ctrl === "slider") syncControlDOM(); // races start and end in many places
  const control =
    TOUCH && ctrl === "multi" && !overlay && (state == "play" || (state == "over" && resolvePostRoundActionPhase(performance.now() - overAt, 3000) == "steering"));
  multiEl.style.display = control ? "grid" : "none";
  g.setTransform(S, 0, 0, S, 0, 0);
  g.globalAlpha = 1;
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, H);
  const o = oy();
  picker.sync(picking(), state == "join" ? "Then join the race in room " + room + (pick == null ? "" : " on " + NAMES[pick]) : "It\u2019s shown next to your times and to your opponents");
  if (picking()) {
    menuSceneInit();
    drawMenuScene();
    return;
  }
  if (state == "lobby") {
    const alone = !rival && !(mp && mp.open && mp.n >= 2);
    txt(rival ? "Online race" : "Play a friend", W / 2, o + (alone ? 160 : 200), 40, "#b79bff");
    if (rival) {
      // Matched through the lobby: the race starts by itself, so there's no code to share and nothing to tap.
      txt(mp?.closed ? lmsg : "Waiting for your opponent from " + cname(rival.c) + "…", W / 2, o + 300, 20, "#cfd2ff");
      if (!mp?.closed && lmsg.startsWith(RESIGNED)) txt(lmsg, W / 2, o + 255, 22, "#ffdc3c");
      if (mp?.closed && !mp.full) txt("Tap to reconnect", W / 2, o + 370, 22, "#ffdc3c");
    } else if (mp && mp.open && mp.n >= 2) {
      if (!mp.me) {
        txt("Your friend is here!", W / 2, o + 300, 36, "#7dff9a");
        txt("Tap to start the race", W / 2, o + 370, 26, "#ffdc3c");
      } else txt("Waiting for your friend to start the race…", W / 2, o + 300, 20, "#cfd2ff");
      if (pick != null) txt("Map: " + NAMES[pick], W / 2, o + 425, 24, "#cfd2ff");
    } else {
      txt(lmsg, W / 2, o + 215, 19, "#cfd2ff");
      txt("Room " + room, W / 2, o + 275, 38, "#7dff9a");
      if (canPick()) txt("Map: " + (pick == null ? "any" : NAMES[pick]) + " ▾", W / 2, o + 332, 26, "#cfd2ff");
      if (mp && mp.open) txt("Tap to share the invite link", W / 2, o + 390, 22, "#ffdc3c");
      else if (mp && mp.closed && !mp.full) txt("Tap to reconnect", W / 2, o + 405, 22, "#ffdc3c");
    }
    txt("Tap down here to leave", W / 2, H - 60, 16, "#8f93c8");
    fsIcon();
    if (overlay) drawOverlay();
    return;
  }
  if (state == "join") {
    txt("Space Ace", W / 2, o + 150, 64, "#b9bdff");
    txt("You\u2019re invited to room " + room, W / 2, o + 230, 22, "#cfd2ff");
    if (pick != null) txt("Map: " + NAMES[pick], W / 2, o + 285, 28, "#ffdc3c");
    txt("▶ Join the race", W / 2, o + 378, 32, "#7dff9a");
    txt("or go to the menu", W / 2, o + 560, 16, "#8f93c8");
    fsIcon();
    return;
  }
  if (state == "settings") {
    txt("Settings", W / 2, o + 130, 56, "#b9bdff");
    txt("Country", W / 2, o + SETTINGS.country - 46, 15, "#8f93c8");
    txt(cname(myC) + " ▾", W / 2, o + SETTINGS.country, 26, "#ffdc3c");
    txt("Controls", W / 2, o + SETTINGS.controls - 18, 15, "#8f93c8");
    if (TOUCH) {
      const L = ctrlLayout(o + SETTINGS.controls);
      CTRLS.forEach((id, i) => {
        const x = L.x + i * L.cw,
          sel = ctrl === id;
        g.strokeStyle = sel ? "#7dff9a" : "#556";
        g.fillStyle = sel ? "rgba(125,255,154,.12)" : "rgba(22,22,40,.6)";
        g.lineWidth = sel ? 2.5 : 1.5;
        g.beginPath();
        g.roundRect(x + 3, L.y, L.cw - 6, L.h, 12);
        g.fill();
        g.stroke();
        txt(CTRL_NAMES[id], x + L.cw / 2, L.y + 31, 18, sel ? "#7dff9a" : "#cfd2ff");
      });
      STEERING[ctrl].forEach((s, i) => txt(s, W / 2, L.y + L.h + 26 + i * 22, 17, "#cfd2ff"));
    } else KEYBINDS.forEach((s, i) => keyTxt(s, W / 2, o + SETTINGS.controls + 9 + i * 28, 16, "#cfd2ff", "center", W - 32));
    // Who's online: a switch, with the whole row to tap.
    const { row, back, credit } = SETTINGS,
      on = lobby.on,
      x = W / 2 - 220;
    txt("Online", W / 2, o + row - 18, 15, "#8f93c8");
    g.fillStyle = "rgba(22,22,40,.6)";
    g.strokeStyle = on ? "#7dff9a" : "#556";
    g.lineWidth = on ? 2.5 : 1.5;
    g.beginPath();
    g.roundRect(x, o + row, 440, 52, 12);
    g.fill();
    g.stroke();
    txt("See others, and let them see me", x + 18, o + row + 32, 19, "#cfd2ff", "left");
    g.fillStyle = on ? "#7dff9a" : "#3a3a55";
    g.beginPath();
    g.roundRect(x + 368, o + row + 12, 54, 28, 14);
    g.fill();
    g.fillStyle = on ? "#0b0b14" : "#cfd2ff";
    g.beginPath();
    g.arc(x + (on ? 408 : 382), o + row + 26, 10, 0, 6.283);
    g.fill();
    txt("Back", W / 2, o + back, 26, "#cfd2ff");
    // Their licence asks for this credit. A tap opens it.
    txt("Nordstadt and Alpe d'Huez: map data © OpenStreetMap contributors", W / 2, o + credit, 14, "#8f93c8");
    fsIcon();
    return;
  }
  if (state == "steer") {
    drawSteer();
    fsIcon();
    return;
  }
  if (state == "fame") {
    drawFame();
    fsIcon();
    return;
  }
  if (state == "menu" || state == "welcome") {
    menuSceneInit();
    drawMenuScene();
    const lines = menuLines(),
      welcome = state == "welcome";
    txt(welcome ? "New here?" : "Space Ace", W / 2, o + 150, 64, "#e4e5ff");
    txt(welcome ? "learn to fly in a minute or two" : "fly the caves · catch the circles", W / 2, o + 198, 17, "#8f93c8");
    if (!TOUCH) {
      const { col, top, h } = lines[msel];
      g.strokeStyle = col;
      g.globalAlpha = 0.7;
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(W / 2 - 240, o + top + 2, 480, h - 4, 12);
      g.stroke();
      g.globalAlpha = 1;
    }
    for (const { s, col, y } of lines) txt(s, W / 2, o + y, 26, col);
    fsIcon();
    return;
  }
  const sj = shake * 0.7;
  // Keep the ship (or, after a crash, its wreck) at the centre of the screen, even at the edges of the map.
  const vw = W / view, // how much of the world is in view
    vh = H / view;
  camx = (P1.dead && P1.gx != null ? P1.gx : P1.x) + glide[0] - vw / 2 + (Math.random() - 0.5) * sj;
  camy = (P1.dead && P1.gy != null ? P1.gy : P1.y) + glide[1] - vh / 2 + (Math.random() - 0.5) * sj;
  g.save();
  g.scale(view, view);
  g.save();
  g.translate(-camx, -camy);
  g.fillStyle = TORUS ? "#000" : FORMS ? FORMS.outside : RK;
  g.fillRect(camx, camy, vw, vh);
  if (WRAP && !TORUS && camy < 0) {
    // Past the edge of the map is rock, except beyond the North Pole: open ocean, overlapping the map a little to hide the seam.
    g.fillStyle = "#000";
    g.fillRect(camx, camy, W, 2 - camy);
  }
  g.scale(2, 2);
  const kxs = WRAP ? [-1, 0, 1].filter((k) => camx < (k + 1) * WD && camx + W > k * WD) : [0];
  const kys = TORUS ? [-1, 0, 1].filter((k) => camy < (k + 1) * WD && camy + H > k * WD) : [0];
  for (const ky of kys)
    for (const kx of kxs) {
      const off = kx || ky;
      if (off) {
        g.save();
        g.translate(kx * WW, ky * WW);
      } // a wraparound map is drawn again beside itself
      g.fillStyle = "#000";
      g.fill(WP, "evenodd");
      g.strokeStyle = ED;
      g.lineWidth = 0.75;
      g.lineJoin = "miter";
      g.miterLimit = 4;
      g.stroke(WE);
      drawPads(g, DIM ? 2 : 1.25);
      if (off) g.restore();
    }
  if (FISSION) drawRods(g, 0.75);
  if (TILE) drawTiles();
  if (FORMS) {
    drawForms(g, RK, side);
    drawPads(g, 1.25);
  }
  g.restore();
  g.strokeStyle = "#fff";
  g.lineWidth = 1.5;
  for (const c of circ)
    if (!c.t && !c.off) {
      g.beginPath();
      g.arc(sx(c.x), sy(c.y), 7, 0, 6.283);
      g.stroke();
    }
  for (const p of parts) {
    const a = p.hold ? 1 : p.l / p.L;
    g.globalAlpha = a;
    if (p.ring) {
      g.strokeStyle = p.c;
      g.lineWidth = 2 * a + 0.5;
      g.beginPath();
      g.arc(sx(p.x), sy(p.y), p.ring + (1 - a) * 26, 0, 6.283);
      g.stroke();
    } else if (p.hull != null) {
      shipDraw({ x: p.x, y: p.y, a: p.hull, col: p.c });
    } else if (p.flash) {
      g.fillStyle = p.c;
      g.globalAlpha = a * 0.7;
      g.beginPath();
      g.arc(sx(p.x), sy(p.y), p.flash * (1.2 - a * 0.6), 0, 6.283);
      g.fill();
    } else {
      g.strokeStyle = p.c;
      g.lineWidth = p.w || 1.5;
      const pvx = p.vx + (p.mx || 0),
        pvy = p.vy + (p.my || 0),
        px = sx(p.x),
        py = sy(p.y);
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px - pvx * EXP.trail, py - pvy * EXP.trail);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  if (duel()) for (const s of [P2, ...extra[1]]) shipDraw(s);
  for (const s of [...extra[0], P1]) shipDraw(s);
  g.restore();
  const mx = W - MW - 8,
    my = 8,
    [vx0, vy0, size] = FORMS ? FORMS.view : [0, 0, WW], // the part of the map on the minimap
    k = MW / (2 * size),
    left = mx - 2 * vx0 * k, // where the grid begins
    top = my - 2 * vy0 * k;
  if (!mini || mini.side !== side) mini = Object.assign(buildMini(side), { side });
  g.globalAlpha = 0.85;
  g.drawImage(mini, mx, my, MW, MW);
  g.globalAlpha = 1;
  g.lineWidth = 1;
  g.strokeStyle = "#556";
  g.strokeRect(mx, my, MW, MW);
  g.save();
  g.beginPath();
  g.rect(mx, my, MW, MW);
  g.clip();
  g.strokeStyle = "rgba(255,255,255,.35)";
  if (TORUS) {
    for (const ox of [-WD, 0, WD])
      for (const oy of [-WD, 0, WD]) {
        const vx = camx + ox,
          vy = camy + oy;
        if (vx + W > 0 && vx < WD && vy + H > 0 && vy < WD) g.strokeRect(mx + vx * k, my + vy * k, W * k, H * k);
      }
  } else g.strokeRect(left + camx * k, top + camy * k, vw * k, vh * k);
  g.restore();
  g.fillStyle = "#fff";
  for (const c of circ)
    if (!c.t && !c.off) {
      g.beginPath();
      g.arc(left + c.x * k, top + c.y * k, DIM ? 2.8 : 1.8, 0, 6.283);
      g.fill();
    }
  if (duel()) {
    g.fillStyle = P2.col;
    for (const s of FISSION ? fleet(1) : [P2]) g.fillRect(left + s.x * k - 2, top + s.y * k - 2, 4, 4);
  }
  if (CLIMB) {
    g.fillStyle = "#ffdc3c";
    g.fillRect(left + P1.home.x0 * k - 1, top + P1.home.py * k - 1, (P1.home.x1 - P1.home.x0) * k + 2, 2);
  }
  g.fillStyle = P1.col;
  for (const s of FISSION ? fleet(0) : [P1]) g.fillRect(left + s.x * k - 2.5, top + s.y * k - 2.5, 5, 5);
  if (mode == "learn" && (stage != RACE || cd > 0)) drawLesson();
  else if (mode == "time") {
    const me = cname(myC);
    txt(`${me} ○ ${P1.n}/${circ.length}`, 12, 30, 24, P1.col, "left");
    txt(`⏱ ${fmt(tm)}`, 12, 60, 24, "#ffdc3c", "left");
    txt(NAMES[map], 12, 86, 16, "#8f93c8", "left");
    const top = times.data?.top[0];
    if (top && state != "over") txt(`High Score ${fmt(top.f)} · ${cname(top.c)}`, 12, 108, 16, "#8f93c8", "left");
  } else {
    const foe = mode != "online" ? "BW" : oppC;
    const same = !!foe && foe === myC;
    const me = cname(myC) + (same ? " (You)" : "");
    const them = foe
      ? mode != "online"
        ? "Botswana" + (same ? " (Bot)" : "")
        : cname(foe) + (same ? " (Friend)" : "")
      : "Friend";
    txt(`${me} ○ ${P1.n}/${need}`, 12, 30, 24, P1.col, "left");
    txt(`${them} ○ ${P2.n}/${need}`, 12, 60, 24, P2.col, "left");
    if (mode != "learn") txt(`wins ${wins[0]}–${wins[1]} · ${NAMES[map]}`, 12, 86, 16, "#8f93c8", "left");
  }
  if (state == "over") {
    // In every mode, the result comes first, the table 1.5 s later, and the buttons 1.5 s after that.
    if (!overlay && performance.now() - overAt >= 1500 && mode != "learn") mode == "time" ? drawHighscores() : drawRecord();
    txt(msg, W / 2, H / 2 - 14, mode == "time" ? 44 : 56, "#7dff9a");
    if (msg2) txt(msg2, W / 2, H / 2 + 24, 22, "#ffdc3c");
  } else if (P1.dead) txt("Crashed!", W / 2, H / 2 + 90, 44, "#ff8a8a");
  if (cd > 0) {
    txt(Math.ceil(cd / 60), W / 2, H / 2 - 40, 96, "#ffdc3c");
    if (mode != "learn") txt(NAMES[map], W / 2, H / 2 - 150, 30, "#cfd2ff");
  }
  drawAim();
  menuIcon();
  fsIcon();
  if (overlay) drawOverlay();
}
let mp = null,
  tick = 0,
  cd = 0,
  oppC = null,
  room = "",
  pick = null, // the map for the first race in this room, by position, or null for any
  lmsg = "";
const RESIGNED = "Your opponent resigned",
  FOE_LOST = "Your opponent has no ships left",
  YOU_LOST = "You have no ships left",
  NOBODY = "Nobody has any ships left",
  CALLED_OFF = "Called Off";
const send = (o) => mp?.send(o),
  sendMe = () => send({ t: "me", c: myC }),
  baseTitle = document.title;
// The left corner in flight, y below the top: under the score and beside the minimap.
function cornerPlace(y) {
  const r = cv.getBoundingClientRect(),
    sc = r.width / W;
  return { left: r.left + 10 * sc, top: r.top + y * sc, width: Math.min(r.width - (MW + 26) * sc, 360) };
}
// The line that shows up when someone else has the game open, with a button to challenge them.
const onlineEl = document.getElementById("online"),
  lobby = createLobby(onlineEl, {
    store,
    cname,
    url: () => lobbyUrl(location.origin, myPid, MAPS),
    me: () => ({ c: myC }),
    // Only while you're free to race: in the menu, or flying alone, but not while you're still learning to.
    free: () => !mp && !picking() && !(mode == "learn" && (state == "play" || state == "over")) && ["menu", "fame", "settings", "play", "over"].includes(state),
    busy: () => state == "play",
    // At the top of the menu. In flight it's tucked into the corner under the score, beside the minimap.
    place() {
      const r = cv.getBoundingClientRect(),
        sc = r.width / W;
      const inMenu = state == "menu" || state == "fame" || state == "settings";
      if (inMenu && r.height < 560) return { left: r.left + 10 * sc, top: r.top + 10 * sc, width: 250 }; // a phone on its side: beside the title
      if (inMenu)
        return { mid: true, left: r.left + r.width / 2, top: r.top + 12 * sc, width: Math.min(r.width - 16, 420) };
      return cornerPlace(mode == "time" ? 122 : 100);
    },
    onMatch: (code, who) => startMP(code, false, who),
  });
// During an online race: one of you would like another map. It sits where the lobby's line does in flight.
const mapAskEl = document.getElementById("map-ask"),
  mapAsk = createMapAsk(mapAskEl, {
    names: NAMES,
    send,
    who: () => (oppC ? cname(oppC) : "Your friend"),
    current: () => NAMES[map],
    place: () => cornerPlace(100),
  });
// Your opponent when the lobby matched you, instead of a friend with an invite link. If they aren't in the room
// within a few seconds, or drop out and stay away, you go back to the menu.
let rival = null,
  rivalTimer = 0;
function awaitRival() {
  clearTimeout(rivalTimer);
  rivalTimer = setTimeout(() => {
    const who = rival;
    if (!who || !mp?.open || mp.n >= 2) return;
    leave();
    lobby.notice(who, "left");
  }, 12000);
}
const rejoin = () => startMP(room, false, rival, pick);
function leave() {
  clearTimeout(rivalTimer);
  rival = null;
  joinAlerts?.clear();
  mapAsk.clear();
  mp?.leave();
  mp = null;
  oppC = null;
  pick = null;
  cd = 0;
  overlay = null;
  omSel = 0;
  clearInputs();
  syncControlDOM();
  state = "menu";
  document.title = baseTitle;
}
function share() {
  const u = location.origin + location.pathname + "?r=" + room + (pick == null ? "" : "&map=" + mapSlug(NAMES[pick])),
    text = `Race me ${pick == null ? "" : `on ${NAMES[pick]} `}in Space Ace!`;
  if (navigator.share)
    navigator.share({ title: "Space Ace", text, url: u }).catch(() => {});
  else if (navigator.clipboard) {
    navigator.clipboard.writeText(u);
    lmsg = "Invite link copied!";
  }
}
// who: the opponent, when the lobby matched you.
// at: the map for the first race, if the invite link names one or you had picked one before the connection dropped.
function startMP(code, host, who = null, at = null) {
  leave();
  pick = at;
  rival = who;
  room = code;
  mode = "online";
  wins = [0, 0];
  state = "lobby";
  lmsg = "Connecting…";
  const ws = new WebSocket(roomUrl(location.origin, code, myPid, MAPS, pick));
  mp = connectRoom(ws, MAPS, {
    onOpen() {
      lmsg = "Waiting for your friend…";
      if (rival) awaitRival();
      sendMe();
    },
    onMessage: net,
    onClose(reason) {
      joinAlerts?.clear();
      mapAsk.clear();
      document.title = baseTitle;
      state = "lobby";
      overlay = null;
      omSel = 0;
      clearInputs();
      lmsg = reason;
    },
  });
}
// Back in the app with the connection gone (the phone slept): reconnect.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState == "visible" && state == "lobby" && mp && mp.closed && !mp.full) rejoin();
});
function net(m) {
  const f = (v) => Math.max(-9999, Math.min(9999, +v || 0));
  if (m.t == "me") {
    if (/^[A-Z]{2}$/.test(m.c)) oppC = m.c;
  } else if (m.t == "peer") {
    pick = MAPS[m.map] ? m.map : null;
    if (rival && !m.me) send({ t: "start" }); // both of you already said yes
    document.title = !rival && m.n >= 2 && !m.me ? "▶ Your friend is here · " + baseTitle : baseTitle;
    if (m.friendJoined && state === "lobby") joinAlerts?.joined(room);
    if (m.n < 2 || m.me) joinAlerts?.clear();
    if (m.n < 2) {
      mapAsk.clear();
      oppC = null;
      if (rival) awaitRival();
      if (state != "menu") {
        // Whoever resigns by leaving takes the result screen with them, so say it here.
        lmsg = state == "over" && msg2 == RESIGNED ? RESIGNED + ". You win!" : "Waiting for your friend…";
        state = "lobby";
        overlay = null;
        omSel = 0;
        clearInputs();
      }
    }
  } else if (m.t == "mapask") {
    if (MAPS[m.i]) mapAsk.asked(m.i, m.p === mp.slot);
  } else if (m.t == "mapno") {
    mapAsk.declined();
  } else if (m.t == "mapoff") {
    mapAsk.clear();
  } else if (m.t == "result") {
    mapAsk.clear();
    wins = m.wins;
    const won = m.winner === mp.slot;
    record.add(MAPS[map][4].seed, "humans", won);
    endRound(won ? "You Win!" : "You Lose", m.lost ? (won ? FOE_LOST : YOU_LOST) : won && m.resigned ? RESIGNED : "");
  } else if (m.t == "withdrawn") {
    mapAsk.clear();
    endRound(CALLED_OFF, m.p === mp.slot ? "You withdrew" : "Your opponent withdrew");
  } else if (m.t == "go") {
    joinAlerts?.clear();
    mapAsk.clear();
    pick = null;
    wins = m.wins;
    document.title = baseTitle;
    newRound(m.map, m.layout);
    P2.tx = P2.x;
    P2.ty = P2.y;
    P2.th = 0;
    cd = 180;
    hidePostActions();
    state = "play";
  } else if (m.t == "split") {
    if (!FISSION) return;
    const mine = m.p === mp.slot ? 0 : 1,
      a = fleet(mine).find((s) => s.id === m.a),
      b = fleet(m.own ? mine : 1 - mine).find((s) => s.id === m.b);
    if (m.b) collide(a, b, m); // one of them may have just crashed
    else if (a) join(split(a, [a.vx, a.vy], m.n));
  } else if (m.t == "side") {
    if (FORMS) setWorld(m.side ? 1 : 0);
  } else if (m.t == "took") {
    const c = circ && circ[m.i];
    if (c && !c.t) {
      c.t = 1;
      if (undecided() && overlay == "main") resignFrom = performance.now() + 700;
      const w = m.p == mp.slot ? P1 : P2;
      w.n++;
      pop(c, w.col);
      if (FISSION && w === P1 && c.by && !c.by.dead && fleet(0).includes(c.by)) decay(c.by, c.by.a);
    }
  } else if (m.t == "s" && FISSION && (state == "play" || state == "over")) {
    if (P2.dead) return;
    const ships = [[m.i, m.x, m.y, m.vx, m.vy, m.a], ...(m.f || [])];
    foeShips(m.d ? [] : ships.map(([id, ...s]) => [id, ...s.map(f)]));
    P2.th = m.th ? 1 : 0;
  } else if (m.t == "s" && (state == "play" || state == "over")) {
    P2.tx = f(m.x);
    P2.ty = f(m.y);
    P2.vx = f(m.vx);
    P2.vy = f(m.vy);
    P2.a = f(m.a);
    P2.th = m.th ? 1 : 0;
    if (m.d && !P2.dead) boom(P2);
    else if (!m.d && P2.dead) parts = parts.filter((p) => p.owner !== P2);
    P2.dead = m.d ? 1 : 0;
  }
}
let last = 0,
  acc = 0;
function loop(t) {
  acc += Math.min(100, t - last);
  last = t;
  while (acc > 16.67) {
    update();
    acc -= 16.67;
  }
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
// Invite links open a join screen first, so the friend can pick a country before the race: ?r=CODE.
// The link can name a map for the first race, as in ?r=CODE&map=seven-seas. A name we don't know is
// ignored, and the room picks as usual.
// CODE_back comes from the "your friend joined" notification: that's you coming back, so it goes straight in.
function openInvite(s, at) {
  const [c, back] = String(s).split("_");
  room = roomOf(c);
  if (!room) return;
  if (back == "back") return startMP(room);
  pick = findMap(NAMES, at);
  state = "join";
}
// ?mode=bot or ?mode=time goes straight into a race against the bot or a time trial, on a random map unless the link
// names one, as in ?mode=time&map=seven-seas. A reload starts the same race again.
function startLink() {
  solo(soloLink.mode, soloLink.map);
}
if (typeof location != "undefined") {
  const q = new URLSearchParams(location.search),
    qr = q.get("r");
  if (qr) openInvite(qr, q.get("map"));
  else if (["bot", "time"].includes(q.get("mode"))) {
    soloLink = { mode: q.get("mode"), map: findMap(NAMES, q.get("map")) };
    if (chosen) startLink(); // a new player says first which country they race for
  }
}

export { changeMap, update, draw, state, mode, W, H, camx, camy, P1, P2, need, circ, pads, physics, WP as openPath, fameTab, fameSel, fameLayout, MAP_ORDER, map, extra, view };
