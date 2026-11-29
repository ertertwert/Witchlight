/* main.js
   Starts everything: sizes the canvas, listens to the pointer and keyboard,
   and runs the frame loop that calls the current screen. */
const canvas = document.getElementById('game');
drawTo(canvas.getContext('2d'));

/* Scale by whole numbers so every game pixel stays square and crisp. */
function fitCanvas(){
  const stage = canvas.parentElement, w = stage.clientWidth, h = window.innerHeight - 56;
  const scale = Math.max(1, Math.floor(Math.min(w / SCREEN_W, h / SCREEN_H)));
  canvas.style.width = w < SCREEN_W ? '100%' : SCREEN_W * scale + 'px';
}
addEventListener('resize', fitCanvas); fitCanvas();

function pointerTo(e){
  const r = canvas.getBoundingClientRect();
  Input.x = Math.floor((e.clientX - r.left) * SCREEN_W / r.width);
  Input.y = Math.floor((e.clientY - r.top) * SCREEN_H / r.height);
}
canvas.addEventListener('pointermove', pointerTo);
canvas.addEventListener('pointerdown', e => { pointerTo(e); if (e.button === 2) Input.rightClick = true; else Input.click = true; });
canvas.addEventListener('dblclick', e => { pointerTo(e); Input.doubleClick = true; });
canvas.addEventListener('contextmenu', e => e.preventDefault());      // right click is ours, for item menus
canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse'){ Input.x = -1; Input.y = -1; } });
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  Input.keys.push(e.key);
  if (e.key === ' ' || e.key === 'Backspace') e.preventDefault();
});

const HOTKEYS = { c:'sheet', i:'pack', j:'journal', k:'craft' };
let lastTime = performance.now();
function frameLoop(now){
  const dt = Math.min(50, now - lastTime); lastTime = now;
  updateTweens(dt);
  Input.cursor = 'default'; Input.hint = null;
  /* A pop-up panel takes the pointer away from the screen under it. */
  const click = Input.click, wasOpen = App.overlay;
  if (App.overlay){ Input.blocked = true; Input.click = false; }
  Screens[App.screen](dt);
  if (App.overlay){
    Input.blocked = false; Input.click = click;
    if (Input.keys.includes('Escape')) App.overlay = null; else Overlays[App.overlay]();
  }
  /* C opens the character sheet, I the pack, J the journal and K crafting; the same key closes it again. */
  if (App.screen === 'play' || App.screen === 'worldmap') for (const key of Input.keys){
    const panel = HOTKEYS[key.toLowerCase()];
    if (panel && !['loot', 'options', 'levelup', 'talk', 'shop'].includes(wasOpen)) App.overlay = wasOpen === panel ? null : panel;
    if (key.toLowerCase() === 'l' && !wasOpen && world.mode === 'explore' && !world.result && !WorldMap.event) openLevelUp();
  }
  Input.click = Input.rightClick = Input.doubleClick = false; Input.keys.length = 0;
  canvas.style.cursor = Input.cursor;
  requestAnimationFrame(frameLoop);
}
requestAnimationFrame(frameLoop);
