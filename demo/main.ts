/**
 * LUDO ARENA — Démo jouable autonome (mode entraînement).
 * Utilise EXACTEMENT le moteur du jeu (src/engine) : règles, IA, géométrie, contrat d'autorité.
 * Construite par `npm run build:demo` en un seul fichier HTML (aucun serveur requis).
 */
import {
  createGame, chooseMove, GameAuthority, secureDice, tokenPoint, pathPoints,
  TRACK_CELLS, HOME_COLUMNS, BASE_CORNER, SAFE_SQUARES, START_OFFSET, BASE, FINISH, LAST_TRACK,
  type Color, type Difficulty, type GameMode, type GameState,
} from '../src/engine/index.ts';

declare const LOGO: string;
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const SVGNS = 'http://www.w3.org/2000/svg';
const HEX: Record<Color, [string, string, string]> = {
  blue: ['#3B82F6', '#93C5FD', '#1D4ED8'], red: ['#EF4444', '#FCA5A5', '#B91C1C'],
  green: ['#22C55E', '#86EFAC', '#15803D'], yellow: ['#EAB308', '#FDE047', '#A16207'],
};
const ME = 'me';
const EMOJIS = ['😂', '😭', '😡', '😎', '🔥', '❤️', '👏', '😱', '🤣', '👍'];

type Lang = 'fr' | 'ht';
const T = {
  fr: { tagline: 'Le Ludo en ligne, en temps réel', duel: 'Duel 1 contre 1', classic: 'Classique à 4', easy: 'Facile', normal: 'Normal', hard: 'Difficile',
    start: 'Jouer contre l’ordinateur', tuto: 'Entraînement guidé', diff: 'Difficulté', mode: 'Mode', roll: 'Lancer le dé', yourTurn: 'À vous de jouer',
    pick: 'Choisissez un pion', turnOf: 'Tour de {n}', you: 'Vous', bot: 'Ordinateur', noMove: 'Aucun déplacement possible', three: 'Trois 6 : tour perdu',
    captured: '{n} capture un pion !', won: 'Victoire !', lost: 'Défaite', again: 'Rejouer', lobby: 'Retour au menu', details: 'Voir le détail', rules: 'Règles',
    note: 'Démo d’entraînement : les résultats ne comptent pas dans les statistiques officielles. Le jeu en ligne (Google, amis, tournois) fonctionne une fois Supabase connecté.',
    t1: 'Objectif : amener vos 4 pions au centre avant l’adversaire.', t2: 'Touchez « Lancer le dé ». Il faut un 6 pour sortir un pion.',
    t3: 'Les pions jouables brillent en or. Touchez-en un (ou tapez 1 à 4).', t4: 'Arriver sur un pion adverse le renvoie à sa base, sauf sur les cases étoilées.',
    ok: 'Compris', skip: 'Passer', quit: 'Quitter', sound: 'Son', reduce: 'Réduire les animations', place: '{n}e place', version: 'Règles v',
    rulesBody: 'Il faut un 6 pour sortir un pion. Un 6, une capture ou un pion arrivé donnent un tour supplémentaire. Au troisième 6 consécutif, le tour est perdu. Cases étoilées et cases de départ : sûres. Ailleurs, arriver sur un pion adverse le renvoie à sa base. Nombre exact pour entrer au centre. Sans coup possible, le tour passe. Le premier qui amène ses 4 pions au centre gagne.' },
  ht: { tagline: 'Ludo sou entènèt, an tan reyèl', duel: 'Dwèl 1 kont 1', classic: 'Klasik a 4', easy: 'Fasil', normal: 'Nòmal', hard: 'Difisil',
    start: 'Jwe kont òdinatè a', tuto: 'Antrennman gide', diff: 'Nivo difikilte', mode: 'Mòd', roll: 'Voye zo a', yourTurn: 'Se tou pa w',
    pick: 'Chwazi yon pyon', turnOf: 'Se tou {n}', you: 'Ou menm', bot: 'Òdinatè', noMove: 'Pa gen okenn mouvman posib', three: 'Twa 6 : ou pèdi tou a',
    captured: '{n} manje yon pyon !', won: 'Viktwa !', lost: 'Defèt', again: 'Jwe ankò', lobby: 'Retounen nan meni an', details: 'Gade detay yo', rules: 'Règ yo',
    note: 'Demo antrennman : rezilta yo pa konte nan estatistik ofisyèl yo. Jwèt sou entènèt la (Google, zanmi, tounwa) ap mache lè Supabase konekte.',
    t1: 'Objektif : mennen 4 pyon ou yo nan mitan an anvan advèsè a.', t2: 'Peze « Voye zo a ». Fòk ou fè 6 pou soti yon pyon.',
    t3: 'Pyon ou ka jwe yo klere an lò. Peze youn (oswa tape 1 rive 4).', t4: 'Si w ateri sou pyon yon advèsè, li retounen lakay li, eksepte sou kaz zetwal yo.',
    ok: 'Mwen konprann', skip: 'Sote', quit: 'Kite', sound: 'Son', reduce: 'Diminye animasyon yo', place: '{n}yèm plas', version: 'Règ v',
    rulesBody: 'Fòk ou fè 6 pou soti yon pyon. Yon 6, yon pyon ou manje oswa yon pyon ki rive ba w yon lòt tou. Nan twazyèm 6 youn dèyè lòt, ou pèdi tou a. Kaz zetwal ak kaz depa : an sekirite. Lòt kote, si w ateri sou pyon yon advèsè, li retounen lakay li. Fòk ou fè chif egzak la pou antre nan mitan an. Si w pa gen mouvman, tou a pase. Premye moun ki mennen 4 pyon li nan mitan an genyen.' },
};
let lang: Lang = (localStorage.getItem('la-lang') as Lang) || 'fr';
const t = (k: keyof typeof T.fr, n?: string | number) => T[lang][k].replace('{n}', String(n ?? ''));
let soundOn = localStorage.getItem('la-sound') !== '0';
let reduce = localStorage.getItem('la-reduce') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------- Sons synthétisés ----------------
let actx: AudioContext | null = null;
function beep(seq: [number, number][]) {
  if (!soundOn) return;
  try {
    actx ??= new AudioContext();
    let at = actx.currentTime;
    for (const [f, d] of seq) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = f; o.type = 'triangle';
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.15, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + d);
      o.connect(g).connect(actx.destination); o.start(at); o.stop(at + d + 0.02); at += d * 0.9;
    }
  } catch { /* ignore */ }
}

// ---------------- Plateau SVG ----------------
function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}
function symbol(color: Color, cx: number, cy: number, r: number, fill: string, parent: Element) {
  if (color === 'blue') el('circle', { cx, cy, r: r * 0.75, fill }, parent);
  if (color === 'red') el('polygon', { points: `${cx},${cy - r} ${cx + r * 0.9},${cy + r * 0.7} ${cx - r * 0.9},${cy + r * 0.7}`, fill }, parent);
  if (color === 'green') el('rect', { x: cx - r * 0.7, y: cy - r * 0.7, width: r * 1.4, height: r * 1.4, rx: r * 0.15, fill }, parent);
  if (color === 'yellow') el('polygon', { points: `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`, fill }, parent);
}

function drawBoard(svg: SVGSVGElement) {
  svg.innerHTML = '';
  const P = svg.id || 'b';
  const defs = el('defs', {}, svg);
  for (const c of Object.keys(HEX) as Color[]) {
    const lg = el('linearGradient', { id: `${P}-g-${c}`, x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': HEX[c][0] }, lg); el('stop', { offset: 1, 'stop-color': HEX[c][2] }, lg);
    const rg = el('radialGradient', { id: `${P}-t-${c}`, cx: 0.35, cy: 0.3, r: 0.8 }, defs);
    el('stop', { offset: 0, 'stop-color': HEX[c][1] }, rg); el('stop', { offset: 0.55, 'stop-color': HEX[c][0] }, rg); el('stop', { offset: 1, 'stop-color': HEX[c][2] }, rg);
  }
  el('rect', { x: 0, y: 0, width: 15, height: 15, rx: 0.5, fill: '#0B1222' }, svg);
  for (const c of Object.keys(BASE_CORNER) as Color[]) {
    const [r, col] = BASE_CORNER[c];
    el('rect', { x: col + 0.08, y: r + 0.08, width: 5.84, height: 5.84, rx: 0.45, fill: `url(#${P}-g-${c})` }, svg);
    el('rect', { x: col + 0.9, y: r + 0.9, width: 4.2, height: 4.2, rx: 0.45, fill: '#0F172A', opacity: 0.92 }, svg);
    for (let i = 0; i < 4; i++) { const p = tokenPoint(c, BASE, i); el('circle', { cx: p.x, cy: p.y, r: 0.62, fill: 'none', stroke: HEX[c][0], 'stroke-width': 0.08, opacity: 0.75 }, svg); }
    symbol(c, col + 3, r + 3, 0.32, HEX[c][0], svg);
  }
  const startColor = new Map<number, Color>((Object.keys(START_OFFSET) as Color[]).map(c => [START_OFFSET[c], c]));
  TRACK_CELLS.forEach(([r, c], i) => {
    const sc = startColor.get(i);
    el('rect', { x: c + 0.04, y: r + 0.04, width: 0.92, height: 0.92, rx: 0.14, fill: sc ? HEX[sc][0] : '#E2E8F0', opacity: 0.93 }, svg);
    if (sc) symbol(sc, c + 0.5, r + 0.5, 0.22, '#fff', svg);
    else if (SAFE_SQUARES.has(i)) {
      const pts = Array.from({ length: 10 }, (_, k) => { const a = (Math.PI / 5) * k - Math.PI / 2, rr = k % 2 ? 0.16 : 0.36; return `${c + 0.5 + rr * Math.cos(a)},${r + 0.5 + rr * Math.sin(a)}`; }).join(' ');
      el('polygon', { points: pts, fill: '#94A3B8' }, svg);
    }
  });
  for (const c of Object.keys(HOME_COLUMNS) as Color[]) for (const [r, col] of HOME_COLUMNS[c]) el('rect', { x: col + 0.04, y: r + 0.04, width: 0.92, height: 0.92, rx: 0.14, fill: HEX[c][0], opacity: 0.88 }, svg);
  el('polygon', { points: '6,9 9,9 7.5,7.5', fill: HEX.blue[0] }, svg);
  el('polygon', { points: '6,6 6,9 7.5,7.5', fill: HEX.red[0] }, svg);
  el('polygon', { points: '6,6 9,6 7.5,7.5', fill: HEX.green[0] }, svg);
  el('polygon', { points: '9,6 9,9 7.5,7.5', fill: HEX.yellow[0] }, svg);
  el('circle', { cx: 7.5, cy: 7.5, r: 1.25, fill: '#0F172A', stroke: '#F59E0B', 'stroke-width': 0.06 }, svg);
  el('image', { href: LOGO, x: 6.45, y: 6.95, width: 2.1, height: 1.1, preserveAspectRatio: 'xMidYMid meet' }, svg);
  el('g', { id: 'tokens' }, svg);
}

// ---------------- Jeu ----------------
let auth: GameAuthority;
let state: GameState;
let difficulty: Difficulty = 'normal';
let mode: GameMode = 'duel';
let busy = false;
let tutoStep = -1;
const tokenEls = new Map<string, SVGGElement>();
const lastProg = new Map<string, number>();

function offsetsFor(s: GameState) {
  const groups = new Map<string, string[]>();
  for (const p of s.players) p.tokens.forEach((prog, i) => {
    if (prog === BASE || prog === FINISH) return;
    const pt = tokenPoint(p.color, prog, i); const k = `${pt.x},${pt.y}`;
    if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(`${p.id}:${i}`);
  });
  const out = new Map<string, [number, number]>();
  for (const g of groups.values()) g.forEach((key, n) => out.set(key, g.length === 1 ? [0, 0] : [((n % 2) - 0.5) * 0.32, (Math.floor(n / 2) - (g.length > 2 ? 0.5 : 0)) * 0.32]));
  return out;
}

function setPos(g: SVGGElement, x: number, y: number) { g.style.transform = `translate(${x}px, ${y}px)`; }

function renderTokens(animate: boolean) {
  const layer = $('#tokens') as unknown as SVGGElement;
  const offs = offsetsFor(state);
  const cur = state.players[state.currentIndex];
  const legal = new Set(cur.id === ME && state.phase === 'awaiting_move' && !busy ? state.legalMoves : []);
  for (const p of state.players) p.tokens.forEach((prog, i) => {
    const key = `${p.id}:${i}`;
    let g = tokenEls.get(key);
    if (!g) {
      g = el('g', { class: 'tok', 'data-key': key }, layer) as SVGGElement;
      el('circle', { r: 0.62, fill: 'transparent' }, g);
      el('circle', { r: 0.5, fill: 'none', stroke: '#F59E0B', class: 'ring' }, g);
      el('ellipse', { cx: 0.04, cy: 0.12, rx: 0.36, ry: 0.3, fill: '#000', opacity: 0.35 }, g);
      el('circle', { r: 0.36, fill: `url(#board-t-${p.color})`, stroke: HEX[p.color][2], 'stroke-width': 0.05, class: 'body' }, g);
      symbol(p.color, 0, 0, 0.15, '#fff', g);
      el('polygon', { points: '-0.14,-0.72 0.14,-0.72 0,-0.52', fill: '#F59E0B', class: 'arrow' }, g);
      g.addEventListener('click', () => { if (g!.classList.contains('legal')) humanMove(i); });
      g.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && g!.classList.contains('legal')) { e.preventDefault(); humanMove(i); } });
      tokenEls.set(key, g);
      const pt = tokenPoint(p.color, prog, i); setPos(g, pt.x, pt.y); lastProg.set(key, prog);
    }
    const isLegal = p.id === ME && legal.has(i);
    g.classList.toggle('legal', isLegal);
    g.setAttribute('tabindex', isLegal ? '0' : '-1');
    g.setAttribute('role', isLegal ? 'button' : 'img');
    g.setAttribute('aria-label', `${p.name} ${i + 1}${isLegal ? ' — ' + t('pick') : ''}`);
    if (isLegal) layer.appendChild(g);
    const [dx, dy] = offs.get(key) ?? [0, 0];
    const prev = lastProg.get(key)!;
    const target = tokenPoint(p.color, prog, i);
    if (animate && !reduce && prog > prev && prev !== BASE && prog - prev <= 6) {
      const pts = pathPoints(p.color, prev, prog, i);
      g.style.transition = 'transform .11s ease-in-out';
      pts.forEach((pt, k) => setTimeout(() => setPos(g!, pt.x + (k === pts.length - 1 ? dx : 0), pt.y + (k === pts.length - 1 ? dy : 0)), k * 115));
    } else {
      g.style.transition = reduce || !animate ? 'none' : 'transform .3s ease';
      setPos(g, target.x + dx, target.y + dy);
    }
    lastProg.set(key, prog);
  });
}

function chips() {
  const box = $('#chips'); box.innerHTML = '';
  for (const p of state.players) {
    const active = p.id === state.players[state.currentIndex].id && state.phase !== 'finished';
    const home = p.tokens.filter(x => x === FINISH).length;
    const d = document.createElement('div');
    d.className = `chip${active ? ' active' : ''}`;
    d.dataset.pid = p.id;
    d.innerHTML = `<span class="dot" style="background:${HEX[p.color][0]}"><svg viewBox="-1 -1 2 2" width="12" height="12"></svg></span>
      <span class="nm">${p.isBot ? '🤖 ' : ''}${p.id === ME ? t('you') : p.name}</span><span class="hm">♛ ${home}/4</span>`;
    symbol(p.color, 0, 0, 0.6, '#fff', d.querySelector('svg')!);
    box.appendChild(d);
  }
}

function status(msg?: string) {
  const cur = state.players[state.currentIndex];
  const s = state.phase === 'finished' ? '' : cur.id === ME ? (state.phase === 'awaiting_roll' ? t('yourTurn') : t('pick')) : t('turnOf', cur.name);
  const st = $('#status'); st.textContent = s; st.classList.toggle('mine', cur.id === ME);
  const btn = $<HTMLButtonElement>('#roll');
  btn.disabled = !(cur.id === ME && state.phase === 'awaiting_roll' && !busy);
  $('#dice').classList.toggle('hl', !btn.disabled);
  if (msg) toast(msg);
}

const PIPS: Record<number, [number, number][]> = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[28, 25], [72, 25], [28, 50], [72, 50], [28, 75], [72, 75]] };
function showDice(v: number | null) {
  const svg = $('#dice svg'); svg.innerHTML = '';
  if (!v) { const tx = el('text', { x: 50, y: 62, 'text-anchor': 'middle', 'font-size': 38, 'font-weight': 800, fill: '#94A3B8' }, svg); tx.textContent = '?'; return; }
  for (const [x, y] of PIPS[v]) el('circle', { cx: x, cy: y, r: 9, fill: v === 6 || v === 1 ? '#B91C1C' : '#0F172A' }, svg);
  $('#dice').setAttribute('aria-label', `Dé : ${v}`);
}

let toastTimer = 0;
function toast(m: string) { const e = $('#toast'); e.textContent = m; e.classList.add('show'); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => e.classList.remove('show'), 1800); }

function reactFrom(pid: string, emoji: string) {
  const chip = document.querySelector(`.chip[data-pid="${pid}"]`);
  if (!chip || document.body.classList.contains('noreact')) return;
  const b = document.createElement('span'); b.className = 'bubble'; b.textContent = emoji; chip.appendChild(b);
  setTimeout(() => b.remove(), 2200);
}

function apply(res: { state: GameState }) {
  state = res.state;
  const name = (id: string) => (id === ME ? t('you') : state.players.find(p => p.id === id)!.name);
  let msg: string | undefined;
  for (const e of state.events) {
    if (e.type === 'roll') { showDice(e.dice); beep([[420, 0.05], [520, 0.06]]); }
    if (e.type === 'move') {
      if (e.captured.length) { msg = t('captured', name(e.playerId)); beep([[520, 0.08], [260, 0.14]]);
        // Les adversaires automatisés réagissent parfois aux captures
        if (e.playerId === ME) state.players.filter(p => p.isBot && e.captured.some(c => c.playerId === p.id)).forEach(p => setTimeout(() => reactFrom(p.id, ['😡', '😭', '😱'][Math.floor(Math.random() * 3)]), 500));
        else setTimeout(() => reactFrom(e.playerId, ['😎', '🔥', '🤣'][Math.floor(Math.random() * 3)]), 500);
      } else beep(e.finishedToken ? [[660, 0.08], [880, 0.12]] : [[660, 0.05]]);
    }
    if (e.type === 'pass') msg = e.reason === 'three_sixes' ? t('three') : t('noMove');
  }
  renderTokens(true); chips(); status(msg);
  if (state.phase === 'finished') setTimeout(showResult, 700);
  else setTimeout(botTurn, 650);
}

function humanRoll() {
  if (busy || state.players[state.currentIndex].id !== ME || state.phase !== 'awaiting_roll') return;
  busy = true; status(); $('#dice').classList.add('rolling');
  let n = 0; const spin = setInterval(() => showDice(1 + (n++ % 6)), 80);
  setTimeout(() => {
    clearInterval(spin); $('#dice').classList.remove('rolling'); busy = false;
    apply(auth.submit({ requestId: crypto.randomUUID(), expectedVersion: state.version, action: { kind: 'roll', playerId: ME } }));
    if (tutoStep === 1) tuto(2);
  }, reduce ? 100 : 600);
}
function humanMove(token: number) {
  if (busy || state.phase !== 'awaiting_move' || state.players[state.currentIndex].id !== ME) return;
  apply(auth.submit({ requestId: crypto.randomUUID(), expectedVersion: state.version, action: { kind: 'move', playerId: ME, token } }));
  if (tutoStep === 2) tuto(3);
}
function botTurn() {
  if (state.phase === 'finished') return;
  const cur = state.players[state.currentIndex];
  if (!cur.isBot || busy) return;
  busy = true;
  setTimeout(() => {
    busy = false;
    if (state.phase === 'awaiting_roll') apply(auth.submit({ requestId: crypto.randomUUID(), expectedVersion: state.version, action: { kind: 'roll', playerId: cur.id } }));
    else apply(auth.submit({ requestId: crypto.randomUUID(), expectedVersion: state.version, action: { kind: 'move', playerId: cur.id, token: chooseMove(state, difficulty) } }));
  }, reduce ? 150 : 420);
}

function showResult() {
  const won = state.winnerId === ME;
  beep(won ? [[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.25]] : [[392, 0.15], [330, 0.25]]);
  $('#res-title').textContent = won ? t('won') : t('lost');
  $('#res-trophy').classList.toggle('gold', won);
  $('#res-version').textContent = `${t('version')}${state.rulesVersion}`;
  $('#res-list').innerHTML = state.ranking.map((id, i) => {
    const p = state.players.find(x => x.id === id)!;
    return `<li class="${id === ME ? 'me' : ''}"><b>${i + 1}</b><span class="dot" style="background:${HEX[p.color][0]}"></span><span>${id === ME ? t('you') : p.name}</span><small>${t('place', i + 1)}</small></li>`;
  }).join('');
  $('#result').classList.add('open');
}

function startGame(m: GameMode, d: Difficulty, tutorial = false) {
  mode = m; difficulty = d;
  const bots = m === 'duel' ? 1 : 3;
  state = createGame(m, [{ id: ME, name: t('you') }, ...Array.from({ length: bots }, (_, i) => ({ id: `bot${i}`, name: `${t('bot')} ${i + 1}`, isBot: true }))]);
  auth = new GameAuthority(state, secureDice);
  tokenEls.clear(); lastProg.clear();
  drawBoard($('#board') as unknown as SVGSVGElement);
  showDice(null);
  $('#menu').classList.remove('open'); $('#result').classList.remove('open'); $('#game').classList.add('open');
  renderTokens(false); chips(); status();
  tuto(tutorial ? 0 : -1);
}

const TUTO = ['t1', 't2', 't3', 't4'] as const;
function tuto(step: number) {
  tutoStep = step >= TUTO.length ? -1 : step;
  const box = $('#tuto');
  if (tutoStep < 0) { box.classList.remove('open'); return; }
  $('#tuto-n').textContent = `${t('tuto')} · ${tutoStep + 1}/${TUTO.length}`;
  $('#tuto-text').textContent = t(TUTO[tutoStep]);
  box.classList.add('open');
}

function i18n() {
  document.documentElement.lang = lang;
  document.querySelectorAll<HTMLElement>('[data-t]').forEach(e => { e.textContent = t(e.dataset.t as keyof typeof T.fr); });
  document.querySelectorAll<HTMLElement>('[data-lang]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.lang === lang)));
  $('#rules-body').textContent = t('rulesBody');
}

function init() {
  (document.querySelectorAll('img.logo') as NodeListOf<HTMLImageElement>).forEach(i => (i.src = LOGO));
  const reacts = $('#reacts');
  EMOJIS.forEach(e => { const b = document.createElement('button'); b.textContent = e; b.setAttribute('aria-label', e); b.onclick = () => reactFrom(ME, e); reacts.appendChild(b); });
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode as GameMode; document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
  document.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach(b => b.onclick = () => { difficulty = b.dataset.diff as Difficulty; document.querySelectorAll('[data-diff]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
  document.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach(b => b.onclick = () => { lang = b.dataset.lang as Lang; localStorage.setItem('la-lang', lang); i18n(); if (state) { chips(); status(); } });
  $('#start').onclick = () => startGame(mode, difficulty);
  $('#start-tuto').onclick = () => startGame('duel', 'easy', true);
  $('#roll').onclick = humanRoll;
  $('#quit').onclick = () => { $('#game').classList.remove('open'); $('#menu').classList.add('open'); };
  $('#again').onclick = () => startGame(mode, difficulty);
  $('#to-menu').onclick = () => { $('#result').classList.remove('open'); $('#game').classList.remove('open'); $('#menu').classList.add('open'); };
  $('#tuto-ok').onclick = () => tuto(tutoStep + 1);
  $('#tuto-skip').onclick = () => tuto(-1);
  $('#rules-btn').onclick = () => $('#rules').classList.add('open');
  $('#rules-close').onclick = () => $('#rules').classList.remove('open');
  const snd = $<HTMLInputElement>('#opt-sound'); snd.checked = soundOn; snd.onchange = () => { soundOn = snd.checked; localStorage.setItem('la-sound', soundOn ? '1' : '0'); };
  const red = $<HTMLInputElement>('#opt-reduce'); red.checked = reduce; red.onchange = () => { reduce = red.checked; localStorage.setItem('la-reduce', reduce ? '1' : '0'); document.body.classList.toggle('reduce', reduce); };
  document.body.classList.toggle('reduce', reduce);
  window.addEventListener('keydown', (e) => {
    if (!$('#game').classList.contains('open') || $('#result').classList.contains('open')) return;
    if ((e.key === ' ' || e.key === 'Enter') && !(e.target as HTMLElement).closest('button,[role=button]')) { e.preventDefault(); humanRoll(); }
    const n = Number(e.key); if (n >= 1 && n <= 4 && state.legalMoves.includes(n - 1)) humanMove(n - 1);
  });
  i18n();
  // Aperçu du plateau sur le menu
  const prev = $('#preview') as unknown as SVGSVGElement; drawBoard(prev);
  const demo = createGame('classic', ['a', 'b', 'c', 'd'].map(id => ({ id, name: id })));
  demo.players[0].tokens = [5, 20, -1, 56]; demo.players[1].tokens = [12, -1, 52, -1]; demo.players[2].tokens = [3, 30, -1, -1]; demo.players[3].tokens = [-1, 44, 8, -1];
  const layer = prev.querySelector('#tokens')!; layer.removeAttribute('id');
  for (const p of demo.players) p.tokens.forEach((prog, i) => {
    const pt = tokenPoint(p.color, prog, i); const g = el('g', { transform: `translate(${pt.x} ${pt.y})` }, layer);
    el('circle', { r: 0.36, fill: `url(#preview-t-${p.color})`, stroke: HEX[p.color][2], 'stroke-width': 0.05 }, g); symbol(p.color, 0, 0, 0.15, '#fff', g);
  });
  void LAST_TRACK;
}
init();
