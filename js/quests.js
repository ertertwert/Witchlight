/* quests.js
   Jobs people give you. A quest is an entry in QUESTS; its progress lives in
   Game.quests[id] as { done, count }. People offer and pay out quests through
   their talk lines in town.js, using questOptions() below.
   Top: the quests. Middle: the rules. Bottom: the journal panel. */

/* goal(q, ch):  the journal line for where you are now.
   ready(q, ch): true when you can hand it in.
   take:         stacks handed over on completion.
   reward:       coin, xp, items (a function, so each game gets fresh ones), recipe (a recipe id you learn).
   start():      runs when the quest is accepted.
   on.kill(q, enemy): runs for every enemy you kill while the quest is open. */
const QUESTS = {
  hounds:{ name:'THIN THE PACK', giver:'WARDEN OSK', need:5,
    goal:(q) => q.count >= 5 ? 'RETURN TO WARDEN OSK AT THE LASTLIGHT GATE.' : 'KILL ASH HOUNDS ANYWHERE IN THE REACH: ' + q.count + ' OF 5.',
    ready:(q) => q.count >= 5,
    on:{ kill(q, enemy){ if (enemy.def && enemy.def.hound) q.count++; } },
    reward:{ coin:60, xp:100 } },
  caravan:{ name:'THE MISSING CARAVAN', giver:'OLD JORY',
    start(){ Game.known.caravan = true; },
    goal:(q, ch) => stackCount(ch, 'ledger') ? 'BRING THE CARAVAN LEDGER TO OLD JORY IN LASTLIGHT.'
                                             : 'FIND THE CARAVAN WHERE THE OLD ROAD ENDS IN THE SOUTH-WEST. IT IS MARKED ON YOUR MAP.',
    ready:(q, ch) => stackCount(ch, 'ledger') > 0,
    take:{ ledger:1 },
    reward:{ coin:50, xp:150 } },
  reavers:{ name:'BREAK THE REAVERS', giver:'REEVE HALDA',
    start(){ Game.known.reavers = true; },
    /* counts every reaver you have ever killed, so clearing the camp before taking the job still counts */
    goal:() => reaversKilled() >= 4 ? 'RETURN TO REEVE HALDA IN CINDERFORD.' : 'KILL REAVERS. THEIR CAMP IS NORTH OF THE EAST ROAD, MARKED ON YOUR MAP: ' + reaversKilled() + ' OF 4.',
    ready:() => reaversKilled() >= 4,
    reward:{ coin:90, xp:180 } },
  archive:{ name:'WHAT THE ARCHIVE KEPT', giver:'REEVE HALDA',
    start(){ Game.known.archive = true; },
    goal:(q, ch) => stackCount(ch, 'core') ? 'BRING THE ARCHIVE CORE TO REEVE HALDA IN CINDERFORD.'
                                           : 'TAKE THE CORE FROM THE STRONGBOX IN THE QUIET ARCHIVE, SOUTH OF LASTLIGHT. THE BOX IS LOCKED: BRING LOCKPICKS AND LOCKS + TRAPS 60.',
    ready:(q, ch) => stackCount(ch, 'core') > 0,
    take:{ core:1 },
    reward:{ coin:120, xp:220, items:() => [makeWeapon('carbine')] } },
  glass:{ name:'GLASS FOR THE BLIGHTWRIGHT', giver:'BROTHER ASHLOCK',
    goal:(q, ch) => stackCount(ch, 'glass') >= 2 ? 'BRING THE BARROW GLASS TO BROTHER ASHLOCK IN LASTLIGHT.'
                                                : 'FIND BARROW GLASS AT THE GLASS BARROW: ' + stackCount(ch, 'glass') + ' OF 2.',
    ready:(q, ch) => stackCount(ch, 'glass') >= 2,
    take:{ glass:2 },
    reward:{ xp:80, items:() => [makeStack('tonic', 2)], recipe:'tonic' } }
};

/* ---------- rules ---------- */
const reaversKilled = () => (Game.kills.reaver || 0) + (Game.kills.reaverGun || 0);
const questState = id => Game.quests[id] || null;
const questOpen = id => !!Game.quests[id] && !Game.quests[id].done;
const questReady = id => questOpen(id) && QUESTS[id].ready(Game.quests[id], Game.hero);
function startQuest(id){
  if (Game.quests[id]) return;
  Game.quests[id] = { done:false, count:0 };
  if (QUESTS[id].start) QUESTS[id].start();
  say(world, 'NEW QUEST: ' + QUESTS[id].name + '. (J OPENS YOUR JOURNAL)', 'm2');
}
/* Something happened in the world; let every open quest hear about it. */
function questEvent(kind, subject){
  if (kind === 'kill' && subject.def){ const id = Object.keys(ENEMIES).find(k => ENEMIES[k] === subject.def); Game.kills[id] = (Game.kills[id] || 0) + 1; }      // a running tally by enemy type
  for (const id in Game.quests){
    const quest = QUESTS[id], q = Game.quests[id];
    if (!q.done && quest.on && quest.on[kind]) quest.on[kind](q, subject);
  }
}
/* Hand a quest in. Returns a short line listing what you were paid. */
function completeQuest(id, extraCoin = 0){
  const quest = QUESTS[id], ch = Game.hero, r = quest.reward, got = [];
  if (!questReady(id)) return '';
  for (const key in quest.take || {}) setStack(ch, key, stackCount(ch, key) - quest.take[key]);
  Game.quests[id].done = true;
  const coin = (r.coin || 0) + extraCoin;
  if (coin){ setStack(ch, 'coin', stackCount(ch, 'coin') + coin); got.push('+' + coin + ' COIN'); }
  for (const item of r.items ? r.items() : []){ takeItem(ch, item); got.push(itemName(item)); }
  if (r.recipe){ Game.learned[r.recipe] = true; got.push('RECIPE: ' + RECIPE_BY_ID[r.recipe].name); }
  refreshCharacter(ch);
  const levels = r.xp ? grantXp(ch, r.xp) : 0;
  if (r.xp) got.push('+' + r.xp + ' XP');
  say(world, 'QUEST DONE: ' + quest.name + '. ' + got.join(', ') + '.' + (levels ? ' YOU REACH LEVEL ' + ch.level + '!' : ''), 'm2');
  return '(' + got.join(', ') + ')';
}
/* The two talk options every quest giver needs: one to hear the offer, one to report back.
   ask: the option that leads to the offer line. report: the option shown while the quest is open.
   waiting: what they say if you are not finished. thanks: what they say when you are. */
function questOptions(id, { ask, offer, report, waiting, thanks }){
  return [
    { label:ask, to:offer, show:() => !questState(id) },
    { label:report, show:() => questOpen(id),
      run:() => questReady(id) ? thanks + ' ' + completeQuest(id) : waiting }
  ];
}
const acceptOption = (id, label, reply) => ({ label, then:'start', run(){ startQuest(id); return reply; } });

/* ---------- the journal ---------- */
Overlays.journal = function(){
  const ch = Game.hero, ids = Object.keys(Game.quests);
  dim(); frame(42, 8, 300, 190, 'u1');
  text('JOURNAL', 50, 14, 'b3');
  textRight(ids.filter(id => Game.quests[id].done).length + ' OF ' + ids.length + ' DONE', 334, 14, 'c3');
  if (!ids.length) wrap('NO QUESTS YET. THE PEOPLE OF LASTLIGHT AND CINDERFORD, ALONG THE OLD ROAD TO THE EAST, HAVE WORK FOR TRAVELLERS.', 66).forEach((l, n) => text(l, 50, 30 + n * 8, 'c3'));
  let y = 28;
  /* open quests first, finished ones after */
  for (const id of [...ids.filter(id => !Game.quests[id].done), ...ids.filter(id => Game.quests[id].done)]){
    const quest = QUESTS[id], q = Game.quests[id], ready = questReady(id);
    text(quest.name, 50, y, q.done ? 'c3' : 'b3');
    textRight(q.done ? 'DONE' : ready ? 'READY TO HAND IN' : 'FROM ' + quest.giver, 334, y, q.done ? 'c3' : ready ? 'm2' : 'c3');
    y += 9;
    if (!q.done) for (const l of wrap(quest.goal(q, ch), 66)){ text(l, 54, y, 'w'); y += 7; }
    y += 5;
  }
  if (uiButton(292, 180, 44, 'CLOSE')) App.overlay = null;
};
