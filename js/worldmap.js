/* worldmap.js
   The overland map between places. The hero is a marker on a grid of 12 x 12
   cells. Each step takes game time by terrain, may add Blight, and may turn up
   a random encounter. Places on the map open the isometric areas in map.js.
   Top half: the map and travel rules. Bottom half: the screen. */

const WORLD_NAME = 'THE BURNED REACH';
const CELL = 12, WORLD_W = 32, WORLD_H = 14;
/* . wastes   = old road   t dead woods   ~ blighted ground   ^ hills   w tar mere
   R, B, T are the places listed in LOCATIONS. */
const WORLD_ROWS = [
"^^^^..........tt......~~~~......",
"^^^.....tt.....t.....~~~~~~..^^.",
"^^....R========......~~~B~~..^^^",
"^.....=..tt...=.......~~~~....^^",
"......=.......=.....t..~~......^",
"..tt..=.......====......t.......",
"..ttt.=..^^......=..............",
"......=.^^^^.....=....ww........",
"......=..^^......=...wwww...tt..",
"...====..........=====www....t..",
"...=....tt...........=..........",
"...=...ttt......^^...=====T.....",
"...=....t......^^^^.............",
"................^^.............."];
/* minutes: time to cross one cell. danger: % chance of an encounter per cell.
   blight: Blight gained per cell unless your Blight Resistance turns it. All (guess). */
const TERRAIN = {
  '.':{ name:'WASTES',          minutes:60, danger:10 },
  '=':{ name:'OLD ROAD',        minutes:30, danger:4 },
  't':{ name:'DEAD WOODS',      minutes:90, danger:14 },
  '~':{ name:'BLIGHTED GROUND', minutes:60, danger:16, blight:1 },
  '^':{ name:'BROKEN HILLS',    blocked:true },
  'w':{ name:'TAR MERE',        blocked:true }
};
const LOCATIONS = [
  { id:'ruin',   x:6,  y:2,  name:'THE HOLLOW RUIN',  icon:'ruin',   area:'ruin' },
  { id:'barrow', x:24, y:2,  name:'THE GLASS BARROW', icon:'barrow', area:'barrow' },
  { id:'town',   x:26, y:11, name:'LASTLIGHT',        icon:'town',   area:'lastlight' },
  { id:'caravan', x:3, y:12, name:'THE BROKEN CARAVAN', icon:'wreck', area:'caravan', hidden:true }     // hidden: not on the map until a quest marks it
];
const CAMP_HOURS = 8, CAMP_DANGER = 20, CAMP_BLIGHT = 1;        // (guess)

/* Everything that lasts between areas: the hero, the clock, where you are on
   the world map, and the state of each place you have visited. */
const Game = { hero:null, clock:0, pos:{ x:0, y:0 }, areas:{}, known:{}, shops:{}, quests:{}, learned:{}, party:[], encounters:0 };
const WorldMap = { busy:false, event:null, x:0, y:0, step:0, hover:null };

function startGame(ch){
  Object.assign(Game, { hero:ch, clock:17 * 60 + 30, pos:{ x:6, y:2 }, areas:{}, known:{ ruin:true }, shops:{}, quests:{}, learned:{}, party:[], encounters:0 });
  Object.assign(WorldMap, { busy:false, event:null, x:6, y:2, hover:null });
  enterArea('ruin');
}
/* Open a place. Its world is kept, so dead hounds stay dead and looted crates stay empty. */
function enterArea(id){
  let w = Game.areas[id];
  if (!w) w = Game.areas[id] = newWorld(Game.hero, AREAS[id], Game.clock);
  else placeHero(w, Game.hero);
  w.clock = Game.clock;
  world = w; App.screen = 'play';
}
function leaveArea(){
  Game.clock = world.clock;
  if (world.area.temporary) unbake(world.area.id);          // encounter maps are thrown away
  App.screen = 'worldmap';
}

const worldChar = (x, y) => (WORLD_ROWS[y] || '')[x] || '^';
const onMap = l => !l.hidden || !!Game.known[l.id];
const locationAt = (x, y) => LOCATIONS.find(l => l.x === x && l.y === y && onMap(l)) || null;
const terrainAt = (x, y) => TERRAIN[worldChar(x, y)] || TERRAIN['='];      // places sit on the road
const isRoadLike = (x, y) => worldChar(x, y) === '=' || !!locationAt(x, y);

/* Survival makes you faster and harder to surprise. (guess) */
function travelMinutes(ch, terrain){
  return Math.round(terrain.minutes * (1 - ch.skills.survival / 250) * (hasPerk(ch, 'wayfarer') ? .75 : 1));
}
function encounterChance(ch, danger){
  return danger * (isNight(Game.clock) ? 1.5 : 1) * (1 - Math.min(ch.skills.survival, 150) / 200) * (hasPerk(ch, 'wayfarer') ? .5 : 1);
}
const encounterFortune = ch => 10 + ch.stats.LCK * 4;        // % of encounters that go your way (rules doc)
const spotChance = ch => clamp(30 + ch.stats.PER * 6, 5, 95);  // % to see trouble first (guess)

/* Quickest route by travel time. Returns the cells to walk through, or null. */
function worldPath(from, to){
  if (terrainAt(to.x, to.y).blocked) return null;
  const key = (x, y) => y * WORLD_W + x, best = new Map([[key(from.x, from.y), 0]]), came = new Map();
  const open = [{ x:from.x, y:from.y, cost:0 }];
  while (open.length){
    open.sort((a, b) => a.cost - b.cost);
    const cur = open.shift();
    if (cur.x === to.x && cur.y === to.y){
      const path = [];
      for (let c = cur; c && !(c.x === from.x && c.y === from.y); c = came.get(key(c.x, c.y))) path.unshift(c);
      return path;
    }
    for (const [dx, dy] of STEPS){
      const x = cur.x + dx, y = cur.y + dy;
      if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H || terrainAt(x, y).blocked) continue;
      const cost = cur.cost + travelMinutes(Game.hero, terrainAt(x, y));
      if (best.has(key(x, y)) && best.get(key(x, y)) <= cost) continue;
      best.set(key(x, y), cost); came.set(key(x, y), cur);
      open.push({ x, y, cost });
    }
  }
  return null;
}

/* Walk the marker along a path, cell by cell, until it arrives or something happens. */
async function travel(path){
  if (WorldMap.busy || WorldMap.event) return;
  WorldMap.busy = true;
  const ch = Game.hero;
  for (const cell of path){
    const fx = Game.pos.x, fy = Game.pos.y, terrain = terrainAt(cell.x, cell.y);
    await tween(220, k => { WorldMap.x = fx + (cell.x - fx) * k; WorldMap.y = fy + (cell.y - fy) * k; WorldMap.step = k < 1 ? 1 + (k * 4 | 0) % 2 : 0; });
    Game.pos = { x:cell.x, y:cell.y };
    Game.clock += travelMinutes(ch, terrain);
    ch.focus = Math.min(ch.maxFocus, ch.focus + ch.focusRegen);
    if (terrain.blight && d100() > ch.blightRes){ addBlight(ch, terrain.blight); say(world, 'THE BLIGHT SEEPS IN. BLIGHT ' + ch.blight + '.', 'm2'); }
    for (const l of LOCATIONS) if (!Game.known[l.id] && !l.hidden && Math.max(Math.abs(l.x - cell.x), Math.abs(l.y - cell.y)) <= 4){
      Game.known[l.id] = true; say(world, 'YOU SIGHT ' + l.name + '.', 'b3'); }
    const here = locationAt(cell.x, cell.y);
    if (!here && d100() <= encounterChance(ch, terrain.danger)){ randomEncounter(false); break; }
  }
  WorldMap.busy = false;
}

/* ---------- encounters ---------- */
const plural = n => n + (n === 1 ? ' ASH HOUND' : ' ASH HOUNDS');
function randomEncounter(asleep){
  const ch = Game.hero;
  if (d100() <= encounterFortune(ch)){
    if (!asleep && roll(1, 2) === 1){
      const found = randomLoot(); for (const item of found) takeItem(ch, item);
      showEvent('A LUCKY FIND', 'HALF BURIED BY THE ROADSIDE YOU FIND A CACHE: ' + found.map(itemName).join(', ') + '.', [{ label:'TAKE IT' }]);
    } else if (!asleep){
      showEvent('A TRAVELLER IN NEED', 'A WOUNDED TRAVELLER SITS BY A DEAD FIRE AND ASKS IF YOU CAN SPARE A BANDAGE.', [
        { label:'GIVE A BANDAGE', disabled: !ch.items.bandage, run(){
            ch.items.bandage--; setStack(ch, 'coin', stackCount(ch, 'coin') + 15); refreshCharacter(ch);
            const up = grantXp(ch, 25);
            say(world, 'THE TRAVELLER PRESSES 15 COIN ON YOU. +25 XP.' + (up ? ' YOU REACH LEVEL ' + ch.level + '!' : ''), 'b3'); } },
        { label:'WALK ON' }]);
    } else showEvent('A QUIET NIGHT', 'SOMETHING CIRCLES YOUR CAMP IN THE DARK, THEN THINKS BETTER OF IT.', [{ label:'OK' }]);
    return;
  }
  const n = roll(1, 2) + (ch.level >= 3 ? 1 : 0);
  if (!asleep && d100() <= spotChance(ch))
    showEvent('ASH HOUNDS AHEAD', 'YOU SPOT ' + plural(n) + ' BEFORE THEY CATCH YOUR SCENT. YOU COULD FIGHT, OR SLIP AWAY UNSEEN.', [
      { label:'FIGHT', run:() => enterEncounter(n, false) }, { label:'SLIP AWAY' }]);
  else showEvent('AMBUSH!', (asleep ? 'YOU WAKE TO GROWLING. ' : '') + plural(n) + (n === 1 ? ' COMES' : ' COME') + ' OUT OF THE DUST BEFORE YOU CAN REACT.', [
      { label:'FIGHT', run:() => enterEncounter(n, true) }]);
}
function showEvent(title, textLine, buttons){ WorldMap.event = { title, text:textLine, buttons }; }
function randomLoot(){
  const table = [() => makeStack('rounds', roll(4, 8)), () => makeStack('bandage', roll(1, 2)), () => makeStack('coin', roll(5, 20)),
                 () => makeStack('cells', 1), () => makeWeapon('throwKnife', 0, roll(1, 2)),
                 () => makeStack('scrap', roll(1, 3)), () => makeStack('rags', roll(1, 3)), () => makeStack('ashbloom', roll(1, 2))];
  const a = roll(0, table.length - 1), b = (a + roll(1, table.length - 1)) % table.length;
  return [table[a](), table[b]()];
}
/* A throwaway stretch of road for a random fight. Spotted first: the hounds
   start far off. Ambushed: they start close and the fight begins at once. */
function makeEncounterArea(n, ambush){
  const grid = Array.from({ length:MAP_N }, () => Array(MAP_N).fill('.'));
  const hero = ambush ? { i:6, j:7 } : { i:2, j:7 };
  const spots = ambush ? [[9,6],[8,9],[6,4]] : [[11,5],[12,9],[10,11]];
  grid[7][0] = 'X'; grid[7][MAP_N - 1] = 'X'; grid[hero.j][hero.i] = 'H';
  for (let k = 0; k < n; k++) grid[spots[k][1]][spots[k][0]] = 'h';
  const freeSpot = () => { for (let tries = 0; tries < 50; tries++){
    const i = roll(0, MAP_N - 1), j = roll(0, MAP_N - 1);
    if (j !== 7 && grid[j][i] === '.' && Math.max(Math.abs(i - hero.i), Math.abs(j - hero.j)) > 1) return [i, j]; } return null; };
  for (const code of 'ssssrrrbb'){ const s = freeSpot(); if (s) grid[s[1]][s[0]] = code; }
  if (d100() <= Game.hero.stats.LCK * 6){ const s = freeSpot(); if (s) grid[s[1]][s[0]] = 'c'; }     // Luck: something worth finding
  return { id:'enc' + (++Game.encounters), name:'THE OPEN ROAD', temporary:true,
    ground: Array.from({ length:MAP_N }, (_, j) => (j === 7 ? '=' : '.').repeat(MAP_N)),
    objects: grid.map(row => row.join('')),
    loot:{ c:{ name:'ABANDONED CRATE', items:randomLoot } },
    intro: ambush ? 'THEY ARE ON YOU.' : 'THE HOUNDS HAVE NOT SEEN YOU YET. THE ROAD LEADS OUT BEHIND YOU.' };
}
function enterEncounter(n, ambush){
  world = newWorld(Game.hero, makeEncounterArea(n, ambush), Game.clock);
  App.screen = 'play';
  if (ambush){ world.busy = true; startCombat(world, true).then(() => { world.busy = false; }); }
}
/* Rest: Focus returns in full (rules doc), half your health and a little Blight eases (guess). It takes 8 hours and is not always safe. */
function makeCamp(){
  if (WorldMap.busy || WorldMap.event) return;
  const ch = Game.hero;
  Game.clock += CAMP_HOURS * 60;
  ch.focus = ch.maxFocus; restParty(.5);
  const eased = Math.min(CAMP_BLIGHT, ch.blight);
  if (eased) addBlight(ch, -eased);            // before healing, so health can fill the room Blight gives back
  ch.hp = Math.min(ch.maxHp, ch.hp + Math.ceil(ch.maxHp / 2));
  say(world, 'YOU CAMP FOR ' + CAMP_HOURS + ' HOURS. FOCUS RESTORED, WOUNDS EASED.' + (eased ? ' BLIGHT ' + ch.blight + '.' : ''), 'c4');
  /* Survival is your % chance to forage ashbloom while you camp (guess) */
  if (d100() <= ch.skills.survival){ const n = roll(1, 2); takeItem(ch, makeStack('ashbloom', n)); say(world, 'YOU FORAGE ' + n + ' ASHBLOOM NEAR CAMP.', 'b3'); }
  if (!locationAt(Game.pos.x, Game.pos.y) && d100() <= encounterChance(ch, CAMP_DANGER)) randomEncounter(true);
}
function enterHere(){
  const here = locationAt(Game.pos.x, Game.pos.y);
  if (!here || WorldMap.busy || WorldMap.event) return;
  Game.known[here.id] = true;
  enterArea(here.area);
}

/* ---------- pictures ---------- */
const WORLD_ICONS = {
  ruin:  ["............","..kkk.......",".kCCkk..kk..",".kCcCk.kCCk.",".kCcCkkkCck.",".kCccCCCCck.",".kcccccccck.","..kkkkkkkk..","............","............","............","............"],
  town:  ["............",".....kk.....","....kRRk.kk.","...kRRRRkRRk","..kRRRRRRRRk","..kWWkWWkWWk","..kWyWWkWyWk","..kWWWWkWWWk","kkkkkkkkkkkk","kPkPkPkPkPkP","kkkkkkkkkkkk","............"],
  wreck: ["............","............","...kkkkk....","..kWWWWWk...","..kWyWWWk.k.","..kWWWWkkkPk",".kkkkkkPPPk.",".kPkkPkkkk..","..kk.kk.....","............","............","............"],
  barrow:["............",".....M......","....kmk.....","....kCk.....","....kmk.....","....kCk..k..",".k..kmk.kck.","kck.kCk.kck.","kck.kCk.kkk.",".m.mkkkm.m..","..m.m.m.m...","............"]
};
const WORLD_ICON_MAP = { k:'k', C:'c4', c:'c2', R:'r3', W:'l3', y:'b3', P:'l2', M:'m3', m:'m2' };
const MARKER = ["..kkk..",".kHHHk.",".kssSk.","..kkk..",".kPPPk.","kPPPPPk","kPPpPPk",".kPpPk.",".kLkLk.",".kk.kk."];
function drawWorldCell(x, y){
  const ch = worldChar(x, y), cx = x * CELL, cy = y * CELL;
  for (let py = 0; py < CELL; py++) for (let p = 0; p < CELL; p++){
    const X = cx + p, Y = cy + py, n = hash(X >> 1, Y, 70), m = hash(X, Y, 71);
    let k = n < .08 ? 'g2' : n > .95 ? 'g4' : 'g3';
    if (ch === '~') k = m > .93 ? 'm2' : ((X + Y) & 1) ? 'u3' : 'm1';
    if (ch === 'w') k = m > .95 ? 'a3' : n < .2 ? 'k' : 'a1';
    px(X, Y, k);
  }
  if (ch === '^') for (const [ox, oy, s] of [[3, 2, 4], [8, 5, 5]]) for (let r = 0; r < s; r++){
    rect(cx + ox - r, cy + oy + r, 2 * r + 1, 1, 'e2'); rect(cx + ox - r, cy + oy + r, r + 1, 1, r < 2 ? 'g4' : 'g1'); }
  if (ch === 't') for (const [ox, oy] of [[2, 3], [7, 1], [9, 6], [4, 7]]){
    rect(cx + ox, cy + oy, 1, 4, 'l1'); px(cx + ox - 1, cy + oy + 1, 'l2'); px(cx + ox + 1, cy + oy, 'l2'); px(cx + ox - 1, cy + oy - 1, 'l1'); }
  if (isRoadLike(x, y)){
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) if (isRoadLike(x + dx, y + dy))
      for (let s = 0; s <= 6; s++) rect(cx + 5 + dx * s - (dy ? 1 : 0), cy + 5 + dy * s - (dx ? 1 : 0), dy ? 3 : 1, dx ? 3 : 1, hash(cx + s * dx, cy + s * dy, 72) < .2 ? 'a3' : 'a2');
    rect(cx + 4, cy + 4, 3, 3, 'a2');
  }
}
const worldSprite = () => bake('worldmap', WORLD_W * CELL, WORLD_H * CELL, 0, 0, 0, 0, () => {
  for (let y = 0; y < WORLD_H; y++) for (let x = 0; x < WORLD_W; x++) drawWorldCell(x, y);
  for (const l of LOCATIONS) if (!l.hidden) sprite(WORLD_ICONS[l.icon], WORLD_ICON_MAP, l.x * CELL, l.y * CELL);
});
function hoursText(minutes){ const h = minutes / 60 | 0, m = minutes % 60; return (h ? h + 'H' : '') + (h && m ? ' ' : '') + (m || !h ? m + 'M' : ''); }

/* ---------- the screen ---------- */
Screens.worldmap = function(){
  const ch = Game.hero, here = locationAt(Game.pos.x, Game.pos.y), idle = !WorldMap.busy && !WorldMap.event;
  usePalette(paletteFor(Game.clock));
  if (!WorldMap.busy){ WorldMap.x = Game.pos.x; WorldMap.y = Game.pos.y; }
  rect(0, 0, SCREEN_W, SCREEN_H, 'k');
  stamp(worldSprite(), 0, 0);

  /* place names, once you have seen them. Hidden places are drawn only once a quest marks them. */
  for (const l of LOCATIONS){
    if (!onMap(l)) continue;
    if (l.hidden) sprite(WORLD_ICONS[l.icon], WORLD_ICON_MAP, l.x * CELL, l.y * CELL);
    const name = Game.known[l.id] ? l.name : 'UNKNOWN', x = clamp(l.x * CELL + 6 - (textWidth(name) >> 1), 2, SCREEN_W - textWidth(name) - 2), y = l.y * CELL + 14;
    text(name, x + 1, y + 1, 'k'); text(name, x, y, Game.known[l.id] ? 'w' : 'c3');
  }

  /* the route to the cell under the pointer */
  let hint = null;
  const hx = Input.x / CELL | 0, hy = Input.y / CELL | 0;
  if (idle && !Input.blocked && !pointerIn(296, 0, 88, 18) && Input.x >= 0 && Input.y >= 0 && Input.y < WORLD_H * CELL && !(hx === Game.pos.x && hy === Game.pos.y)){
    const terrain = terrainAt(hx, hy), place = locationAt(hx, hy);
    if (!WorldMap.hover || WorldMap.hover.x !== hx || WorldMap.hover.y !== hy) WorldMap.hover = { x:hx, y:hy, path:worldPath(Game.pos, { x:hx, y:hy }) };
    const path = WorldMap.hover.path, label = place ? (Game.known[place.id] ? place.name : 'AN UNKNOWN PLACE') : terrain.name;
    if (!path) hint = label + ': NO WAY THROUGH';
    else {
      for (const c of path) rect(c.x * CELL + 5, c.y * CELL + 5, 2, 2, 'm3');
      rect(hx * CELL, hy * CELL, CELL, 1, 'm2'); rect(hx * CELL, hy * CELL + CELL - 1, CELL, 1, 'm2'); rect(hx * CELL, hy * CELL, 1, CELL, 'm2'); rect(hx * CELL + CELL - 1, hy * CELL, 1, CELL, 'm2');
      hint = label + ': ' + hoursText(path[path.length - 1].cost) + ' AWAY';
      Input.cursor = 'pointer';
      if (Input.click) travel(path);
    }
  } else if (idle && hx === Game.pos.x && hy === Game.pos.y && here && Input.click && !Input.blocked) enterHere();

  /* the hero's marker */
  const mx = Math.round(WorldMap.x * CELL) + 2, my = Math.round(WorldMap.y * CELL) + 1 - (WorldMap.step === 1 ? 1 : 0);
  sprite(MARKER, { k:'k', H:HAIR_COLOURS[ch.hair][0], s:SKIN_TONES[ch.skin][0], S:SKIN_TONES[ch.skin][1], P:'h2', p:'h1', L:'l2' }, mx, my);

  /* HUD: the same frame as in an area, with travel actions */
  rect(0, WORLD_H * CELL, SCREEN_W, HUD_Y - WORLD_H * CELL, 'k');
  drawHudFrame(world);
  const X = [254, 297, 340], canLevel = ch.pointsToSpend || ch.perksToPick;
  if (uiButton(X[0], 178, 42, 'ENTER', { disabled: !idle || !here, hot: idle && !!here, hint: here ? 'ENTER ' + here.name : 'NOTHING TO ENTER HERE' })) enterHere();
  if (uiButton(X[1], 178, 42, 'CAMP', { disabled: !idle, hint:'CAMP ' + CAMP_HOURS + ' HOURS: FULL FOCUS, HALF YOUR HEALTH BACK, -' + CAMP_BLIGHT + ' BLIGHT. NOT ALWAYS SAFE.' })) makeCamp();
  if (uiButton(X[2], 178, 42, 'LEVEL UP', { disabled: !idle || !canLevel, hot: idle && !!canLevel, hint: canLevel ? 'SPEND YOUR LEVEL GAINS (L)' : 'NOTHING TO SPEND YET' })) openLevelUp();
  if (uiButton(X[0], 192, 42, 'PACK', { disabled: !idle, hint:'PACK (I)' })) App.overlay = 'pack';
  if (uiButton(X[1], 192, 42, 'SHEET', { disabled: !idle, hint:'CHARACTER SHEET (C)' })) App.overlay = 'sheet';
  if (uiButton(X[2], 192, 42, 'OPTIONS')) App.overlay = 'options';
  const under = terrainAt(Game.pos.x, Game.pos.y);
  text(here ? 'AT ' + here.name : under.name + ' - ' + hoursText(travelMinutes(ch, under)) + ' A STEP', 255, 208, 'c4');

  if (uiButton(300, 3, 40, 'QUESTS', { disabled: !idle, hint:'JOURNAL: YOUR QUESTS (J)' })) App.overlay = 'journal';
  if (uiButton(342, 3, 38, 'CRAFT', { disabled: !idle, hint:'CRAFTING: MAKE THINGS FROM MATERIALS (K)' })) App.overlay = 'craft';
  const banner = 'DAY ' + ((Game.clock / 1440 | 0) + 1) + ' - ' + clockText(Game.clock) + ' - ' + WORLD_NAME;
  frame(4, 4, textWidth(banner) + 10, 11, 'u2'); text(banner, 9, 7, 'b3');
  hint = Input.hint || hint || (idle ? (here ? 'CLICK THE MAP TO TRAVEL, OR ENTER ' + here.name : 'CLICK THE MAP TO TRAVEL') : null);
  if (hint && !WorldMap.event){ frame(4, 17, textWidth(hint) + 10, 11, 'u1'); text(hint, 9, 20, 'w'); }
  drawParty(4, 31);

  /* something happened on the road */
  const ev = WorldMap.event;
  if (ev){
    const lines = wrap(ev.text, 50), h = 52 + lines.length * 8;
    dim(); frame(82, 50, 220, h, 'u1');
    textCentre(ev.title, 192, 58, 'm2', 2);
    lines.forEach((l, n) => textCentre(l, 192, 76 + n * 8, 'w'));
    const bw = 100, total = ev.buttons.length * (bw + 4) - 4;
    ev.buttons.forEach((b, n) => {
      if (uiButton(192 - total / 2 + n * (bw + 4), 50 + h - 19, bw, b.label, { disabled:b.disabled, hot:n === 0 && !b.disabled })){ WorldMap.event = null; if (b.run) b.run(); }
    });
  }
};
