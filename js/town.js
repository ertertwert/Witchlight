/* town.js
   Towns: the people who live there, talking to them, and what they sell.
   A town is an ordinary area in map.js with no enemies. Letters in its
   object grid stand for people, listed in the area's "people" table.
   Top: prices and services. Middle: the people and what they say.
   Bottom: the talk panel and the shop panel. */

/* ---------- prices ---------- */
/* What each thing is worth in coin. Thrown weapons and stacks are priced per piece. */
const VALUES = {
  knife:15, club:25, revolver:80, rifle:140, arcPistol:220, throwKnife:6,
  clothes:10, leathers:60, plate:150, coat:180,
  hat:8, hood:8, goggles:25, potHelm:30,
  rounds:2, cells:25, bandage:10, toolRoll:30, lockpicks:30
};
for (const table of [WEAPONS, ARMOURS, HEADS, STACKS]) for (const id in table) table[id].value = VALUES[id] || 0;

/* Barter moves both prices in your favour. (guess)
   Buying: 160% of value at Barter 0, down to 105% at best.
   Selling: 25% of value at Barter 0, up to 80% at best. */
const buyRate  = ch => clamp(1.6 - ch.skills.barter / 250, 1.05, 1.6);
const sellRate = ch => clamp(.25 + ch.skills.barter / 300, .25, .8);
const pieceCount = item => item.kind === 'stack' ? 1 : itemCount(item);        // gear is sold whole, stacks one at a time
const buyPrice  = (ch, item) => Math.max(1, Math.ceil(itemDef(item).value * buyRate(ch)) * pieceCount(item));
const sellPrice = (ch, item) => Math.max(1, Math.floor(itemDef(item).value * sellRate(ch))) * pieceCount(item);
const coinOf = ch => stackCount(ch, 'coin');
function payCoin(ch, n){ setStack(ch, 'coin', coinOf(ch) + n); refreshCharacter(ch); }

/* A trader's shelves are made the first time you look, then kept for the whole game. */
function shopStock(id){
  if (!Game.shops[id]) Game.shops[id] = PEOPLE[id].stock();
  return Game.shops[id];
}
function addToStock(stock, item){
  const same = item.kind === 'stack' && stock.find(s => s.kind === 'stack' && s.key === item.key);
  if (same) same.n += item.n; else stock.push(item);
}
/* Buy n of a stack, or the whole of a piece of gear. */
function buyItem(ch, stock, item, n = 1){
  const stack = item.kind === 'stack';
  n = stack ? Math.min(n, item.n) : 1;
  const cost = buyPrice(ch, item) * n;
  if (cost > coinOf(ch) || !stock.includes(item)) return false;
  if (stack){ item.n -= n; if (!item.n) stock.splice(stock.indexOf(item), 1); takeItem(ch, makeStack(item.key, n)); }
  else { stock.splice(stock.indexOf(item), 1); takeItem(ch, item); }
  payCoin(ch, -cost);
  return true;
}
/* Sell n of a stack you carry, or one piece of gear out of your pack. Worn gear must be taken off first. */
function sellItem(ch, stock, item, n = 1){
  const stack = item.kind === 'stack';
  if (stack){
    n = Math.min(n, stackCount(ch, item.key));
    if (n < 1) return false;
    setStack(ch, item.key, stackCount(ch, item.key) - n);
    addToStock(stock, makeStack(item.key, n));
    payCoin(ch, sellPrice(ch, item) * n);
  } else {
    if (!ch.pack.includes(item)) return false;
    ch.pack.splice(ch.pack.indexOf(item), 1);
    stock.push(item);
    payCoin(ch, sellPrice(ch, item));
  }
  return true;
}

/* ---------- services ---------- */
const HEAL_HP_PER_COIN = 2, BLIGHT_CURE_COST = 12, INN_COST = 10, INN_BLIGHT = 2;      // (guess)
const healCost = ch => Math.ceil((ch.maxHp - ch.hp) / HEAL_HP_PER_COIN);
function sleepAtInn(w){
  const ch = w.hero;
  payCoin(ch, -INN_COST);
  w.clock += CAMP_HOURS * 60;
  if (ch.blight) addBlight(ch, -Math.min(INN_BLIGHT, ch.blight));
  ch.hp = ch.maxHp; ch.focus = ch.maxFocus;
  say(w, 'YOU SLEEP ' + CAMP_HOURS + ' HOURS IN A REAL BED. HEALTH AND FOCUS RESTORED.', 'c4');
}

/* ---------- the people ----------
   look:  how they are drawn, from the same layers as the hero.
   lines: what they say. Every person starts at lines.start. A line has text
          and options. An option can do one of four things:
            to:'name'   jump to another line
            run(w)      do something and return the reply to show
            shop:true   open their shop
            leave:true  end the talk
          cost(ch) is the coin it needs; off(ch) returns a reason it cannot be picked.
          A line with no options gets a single BACK option. */
const PEOPLE = {
  osk:{ name:'WARDEN OSK', role:'GATE WARDEN', look:{ armour:'plate', head:'helm', weapon:'rifle', skin:1, hair:4 },
    lines:{
      start:{ text:'HOLD THERE. ROAD DUST AND ALL YOUR OWN TEETH, SO YOU ARE NO HOUND. WELCOME TO LASTLIGHT. KEEP YOUR IRON LOW INSIDE THE WALLS.',
        options:[{ label:'WHAT IS THIS PLACE?', to:'place' }, { label:'WHAT IS OUT ON THE ROADS?', to:'roads' }, { label:'ANY WORK FOR A TRAVELLER?', to:'work' }, { label:'GOODBYE.', leave:true }] },
      place:{ text:'THE LAST LAMPS BEFORE THE REACH. THE OLD WALLS HELD WHEN THE SKY BURNED, SO PEOPLE STAYED. TILDA TRADES, BROTHER ASHLOCK MENDS, AND JORY RENTS BEDS AT THE KETTLE.' },
      roads:{ text:'HOUNDS, MOSTLY, AND THICKER AFTER DARK. NORTH OF HERE THE GROUND GLOWS AROUND A RING OF STANDING STONES. WE CALL IT THE GLASS BARROW. THE BLIGHT GETS IN YOUR BONES OUT THERE.',
        enter(){ Game.known.barrow = true; } },
      work:{ text:'NOT TODAY. BUT THE COUNCIL IS ARGUING ABOUT THE HOUNDS, AND ARGUMENTS HERE END IN SOMEONE BEING PAID. ASK ME AGAIN SOON.' }
    } },
  tilda:{ name:'TILDA VANE', role:'TRADER', look:{ armour:'coat', head:'hat', weapon:'none', skin:0, hair:1 },
    stock:() => [makeWeapon('revolver'), makeWeapon('knife'), makeWeapon('throwKnife', 0, 4), makeArmour('leathers'), makeArmour('plate'), makeHead('goggles'), makeHead('potHelm'),
                 makeStack('rounds', 40), makeStack('cells', 3), makeStack('bandage', 6), makeStack('lockpicks', 1)],
    lines:{
      start:{ text:'EVERYTHING ON THIS TABLE WAS DUG UP, TRADED FOR OR LEFT BEHIND BY SOMEONE WHO NO LONGER NEEDS IT. LOOK ALL YOU LIKE.',
        options:[{ label:'SHOW ME WHAT YOU HAVE.', shop:true }, { label:'HOW ARE YOUR PRICES SET?', to:'prices' }, { label:'GOODBYE.', leave:true }] },
      prices:{ text:'BY HOW WELL YOU HAGGLE. A SHARP TONGUE PAYS LESS AND SELLS FOR MORE. YOURS LOOKS TO BE WORTH ABOUT WHAT I AM OFFERING.' }
    } },
  ashlock:{ name:'BROTHER ASHLOCK', role:'BLIGHTWRIGHT', look:{ armour:'coat', head:'hood', weapon:'none', skin:2, hair:3 },
    lines:{
      start:{ text:'SIT. LET ME SEE WHAT THE ROAD HAS DONE TO YOU. FLESH I CAN CLOSE FOR A FEW COIN. THE BLIGHT TAKES LONGER, AND IT NEVER THANKS ME.',
        options:[
          { label:'TEND MY WOUNDS.', cost:healCost, off:ch => ch.hp >= ch.maxHp ? 'NOT HURT' : null,
            run(w){ const ch = w.hero; payCoin(ch, -healCost(ch)); ch.hp = ch.maxHp; return 'HOLD STILL. THERE. YOU WILL SCAR, BUT YOU WILL WALK.'; } },
          { label:'DRAW OUT SOME BLIGHT.', cost:() => BLIGHT_CURE_COST, off:ch => ch.blight ? null : 'NO BLIGHT',
            run(w){ const ch = w.hero; payCoin(ch, -BLIGHT_CURE_COST); addBlight(ch, -1); return ch.blight ? 'THAT IS ONE THREAD OF IT PULLED. THERE IS MORE IN YOU.' : 'THAT IS THE LAST OF IT. YOU ARE CLEAN, FOR NOW.'; } },
          { label:'WHAT IS THE BLIGHT?', to:'blight' }, { label:'GOODBYE.', leave:true }] },
      blight:{ text:'WHAT WAS LEFT WHEN THE OLD WORLD BURNED ITS MAGIC AND ITS MACHINES TOGETHER. IT SITS IN THE GROUND AND IN SPELLS CAST CARELESSLY. A LITTLE WEAKENS YOU. REST EASES IT. I CAN DRAW OUT THE REST.' }
    } },
  jory:{ name:'OLD JORY', role:'KEEPER OF THE KETTLE', look:{ armour:'leathers', head:'none', weapon:'none', skin:1, hair:3 },
    lines:{
      start:{ text:'THE LAMP AND KETTLE. STEW IS HOT, BEDS ARE DRY, AND NOTHING WITH FOUR LEGS GETS PAST THE DOOR. YOU LOOK LIKE YOU COULD USE ALL THREE.',
        options:[
          { label:'A BED FOR THE NIGHT.', cost:() => INN_COST,
            run(w){ sleepAtInn(w); return 'UP YOU GET. ' + CAMP_HOURS + ' HOURS, AND YOU SNORED THROUGH ALL OF THEM.'; } },
          { label:'HEARD ANYTHING LATELY?', to:'rumour' }, { label:'GOODBYE.', leave:true }] },
      rumour:{ text:'A CARAVAN WAS DUE FROM THE WEST THREE DAYS AGO. NO WORD. AND THE HOUNDS HAVE STARTED RUNNING IN BIGGER PACKS, LIKE SOMETHING IS HERDING THEM.' }
    } },
  pip:{ name:'PIP', role:'LAMPLIGHTER', look:{ armour:'clothes', head:'goggles', weapon:'none', skin:0, hair:2 },
    lines:{
      start:{ text:'I LIGHT THE WITCHLAMPS EVERY DUSK. THEY BURN WITHOUT OIL IF YOU ASK THEM RIGHT. ARE YOU FROM OUTSIDE? IS IT TRUE THE HOUNDS ARE MADE OF ASH?',
        options:[{ label:'ASH AND TEETH, MOSTLY.', to:'ash' }, { label:'GOODBYE.', leave:true }] },
      ash:{ text:'I KNEW IT. OSK SAYS I CANNOT GO SEE UNTIL I AM TALLER THAN HIS RIFLE.' }
    } }
};
function newNpc(id, i, j){
  const person = PEOPLE[id];
  return { kind:'npc', id, person, name:person.name, i, j, x:i, y:j, facing: i < MAP_N / 2 ? 1 : -1, alive:true, shake:0, walkFrame:0 };
}
const npcAt = (world, i, j) => world.npcs.find(n => n.i === i && n.j === j) || null;

/* ---------- talking ---------- */
const Talk = { npc:null, line:'start', reply:null, fresh:false };
/* Walk next to someone if needed, then start the talk. */
async function openTalk(w, npc, path){
  if (path.length) await heroWalk(w, path);
  if (w.mode !== 'explore' || w.busy || tileDist(w.hero, npc) > 1) return;
  face(w.hero, npc); face(npc, w.hero);
  Object.assign(Talk, { npc, line:'start', reply:null, fresh:true });        // fresh: the click that opened the talk must not also pick an option
  App.overlay = 'talk';
}
function talkOptions(){
  const line = Talk.npc.person.lines[Talk.line];
  return line.options || [{ label:'BACK.', to:'start' }];
}
function pickTalkOption(w, o){
  if (o.leave) App.overlay = null;
  else if (o.shop){ Object.assign(Shop, { id:Talk.npc.id, pick:null, pages:[0, 0] }); App.overlay = 'shop'; }
  else if (o.to){
    Talk.line = o.to; Talk.reply = null;
    const line = Talk.npc.person.lines[o.to];
    if (line.enter) line.enter(w);
  } else if (o.run) Talk.reply = o.run(w);
}
Overlays.talk = function(){
  const w = world, ch = w.hero, person = Talk.npc.person, x = 52, y = 56, width = 280;
  const lines = wrap(Talk.reply || person.lines[Talk.line].text, 56), options = talkOptions();
  const h = 30 + lines.length * 7 + options.length * 11, fresh = Talk.fresh;
  Talk.fresh = false;
  frame(x, y, width, h, 'u1');
  rect(x + 6, y + 6, 20, 26, 'u2'); stamp(heroSprite({ ...person.look, weapon:'none' }), x + 16, y + 31);
  text(person.name, x + 32, y + 7, 'b3'); text(person.role, x + 36 + textWidth(person.name), y + 7, 'c3');
  textRight('COIN ' + coinOf(ch), x + width - 8, y + 7, 'b3');
  lines.forEach((l, n) => text(l, x + 32, y + 17 + n * 7, 'w'));
  options.forEach((o, n) => {
    const oy = y + 23 + lines.length * 7 + n * 11, cost = o.cost ? o.cost(ch) : 0;
    const why = (o.off && o.off(ch)) || (cost > coinOf(ch) ? 'NOT ENOUGH COIN' : null);
    const hover = !why && pointerIn(x + 30, oy - 2, width - 36, 11);
    if (hover){ rect(x + 30, oy - 2, width - 36, 11, 'u3'); Input.cursor = 'pointer'; }
    text((n + 1) + ' ' + o.label, x + 34, oy + 1, why ? 'u3' : hover ? 'm3' : 'm2');
    if (why) textRight(why, x + width - 10, oy + 1, 'c3'); else if (o.cost) textRight(cost + ' COIN', x + width - 10, oy + 1, 'b3');
    if (!why && !fresh && ((hover && Input.click) || Input.keys.includes(String(n + 1)))) pickTalkOption(w, o);
  });
};

/* ---------- the shop ---------- */
const Shop = { id:null, pick:null, pages:[0, 0] };       // pick = { item, mine } for the selected row
const SHOP_ROWS = 9;
function drawShopRow(item, x, y, w, selected, price, dull){
  const hover = pointerIn(x, y, w, 13);
  if (selected || hover) rect(x, y, w, 13, selected ? 'u3' : 'u2');
  if (selected) rect(x, y, 2, 13, 'm2');
  itemIcon(item, x + 4, y);
  text(itemName(item), x + 20, y + 4, selected ? 'm3' : 'w');
  textRight(String(price), x + w - 4, y + 4, dull ? 'u3' : 'b3');
  if (hover) Input.cursor = 'pointer';
  return hover;
}
Overlays.shop = function(){
  const w = world, ch = w.hero, person = PEOPLE[Shop.id], stock = shopStock(Shop.id);
  dim(); frame(22, 8, 340, 190, 'u1');
  text(person.name + "'S GOODS", 30, 14, 'b3'); textRight('YOUR COIN: ' + coinOf(ch), 354, 14, 'b3');
  const mine = packItems(ch).filter(item => !(item.kind === 'stack' && item.key === 'coin'));
  /* two lists side by side: what you could sell, what you could buy */
  const column = (list, side, x, title, priceOf) => {
    const pages = Math.max(1, Math.ceil(list.length / SHOP_ROWS)), page = Shop.pages[side] = Math.min(Shop.pages[side], pages - 1);
    text(title, x + 4, 25, 'c3');
    if (pages > 1){
      if (smallButton(x + 130, 23, '<', page === 0)) Shop.pages[side]--;
      if (smallButton(x + 143, 23, '>', page === pages - 1)) Shop.pages[side]++;
    }
    if (!list.length) text(side ? 'SOLD OUT.' : 'NOTHING TO SELL.', x + 4, 40, 'c3');
    list.slice(page * SHOP_ROWS, (page + 1) * SHOP_ROWS).forEach((item, n) => {
      const picked = Shop.pick && Shop.pick.mine === !side && (Shop.pick.item === item || (item.kind === 'stack' && Shop.pick.item.kind === 'stack' && Shop.pick.item.key === item.key));
      if (picked) Shop.pick.item = item;                     // stacks are rebuilt every frame, so follow the fresh one
      const price = priceOf(ch, item);
      if (drawShopRow(item, x, 34 + n * 13, 156, picked, price, side === 1 && price > coinOf(ch))){
        if (Input.click) Shop.pick = { item, mine: !side };
        if (Input.doubleClick){ if (side) buyItem(ch, stock, item); else sellItem(ch, stock, item); }
      }
    });
  };
  column(mine, 0, 28, 'YOUR PACK - SELL PRICE', sellPrice);
  column(stock, 1, 198, 'FOR SALE - PRICE', buyPrice);
  rect(191, 24, 1, 128, 'u3');

  /* the selected thing, and the buttons that trade it */
  const pick = Shop.pick, live = pick && (pick.mine ? mine.includes(pick.item) : stock.includes(pick.item));
  if (live){
    const item = pick.item, stack = item.kind === 'stack', have = stack ? item.n : 1;
    wrap(itemDef(item).name + ': ' + itemAbout(item), 80).slice(0, 3).forEach((l, n) => text(l, 30, 156 + n * 7, n ? 'c4' : 'w'));
    const trade = n => { if (pick.mine) sellItem(ch, stock, item, n); else buyItem(ch, stock, item, n); };
    const each = pick.mine ? sellPrice(ch, item) : buyPrice(ch, item), verb = pick.mine ? 'SELL' : 'BUY';
    const cant = n => !pick.mine && each * Math.min(n, have) > coinOf(ch);
    if (uiButton(30, 180, 60, verb + (stack ? ' 1' : ''), { disabled:cant(1), hot:!cant(1) })) trade(1);
    if (stack && have > 1 && uiButton(94, 180, 60, verb + ' ' + Math.min(5, have), { disabled:cant(5) })) trade(5);
    if (stack && have > 5 && uiButton(158, 180, 60, verb + ' ALL ' + have, { disabled:cant(have) })) trade(have);
  } else {
    Shop.pick = null;
    text('CLICK A THING TO SEE IT. DOUBLE CLICK TO BUY OR SELL ONE.', 30, 156, 'c3');
    text('BARTER ' + ch.skills.barter + ': YOU PAY ' + Math.round(buyRate(ch) * 100) + '% OF VALUE AND SELL FOR ' + Math.round(sellRate(ch) * 100) + '%.', 30, 164, 'c3');
  }
  weightLine(ch, 30, 172);
  if (uiButton(258, 180, 44, 'BACK')){ App.overlay = 'talk'; Talk.line = 'start'; Talk.reply = null; }
  if (uiButton(306, 180, 48, 'LEAVE')) App.overlay = null;
};
