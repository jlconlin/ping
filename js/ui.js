// Interface layer for Ping: menus, HUD, captions and touch controls.

export const DEFAULT_SETTINGS = {
  master: .8, music: .7, sfx: .9, sensitivity: 1, invertY: false,
  quality: 'auto', difficulty: 'normal', captions: true, reduceFlash: false, palette: 'abyss', view: 'cockpit',
};

const STORE = 'ping.settings';
const RANGES = { master: [0, 1], music: [0, 1], sfx: [0, 1], sensitivity: [.2, 3] };
const CHOICES = { quality: ['low', 'auto', 'high'], difficulty: ['calm', 'normal', 'cruel'], palette: ['abyss', 'amber', 'contrast'], view: ['cockpit', 'outside'] };
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const $ = (id) => document.getElementById(id);
const coarse = () => matchMedia('(pointer: coarse)').matches;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return node;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '–';
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const bestText = (best) => (best ? `Best ${formatTime(best.time)}, ${best.pings} ${best.pings === 1 ? 'ping' : 'pings'}` : '');
const stats = (pairs) => el('dl', { class: 'stats' }, ...pairs.map(([label, value]) => el('div', {}, el('dt', { text: label }), el('dd', { text: String(value) }))));

function loadSettings() {
  const out = { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '{}') || {};
    for (const key of Object.keys(out)) {
      const v = raw[key];
      if (typeof v !== typeof out[key]) continue;
      if (CHOICES[key] && !CHOICES[key].includes(v)) continue;
      if (RANGES[key]) { if (Number.isFinite(v)) out[key] = clamp(v, ...RANGES[key]); }
      else out[key] = v;
    }
  } catch { /* storage blocked or corrupt: use defaults */ }
  return out;
}

export class UI {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.settings = loadSettings();
    this.touch = { active: coarse(), x: 0, y: 0, lookX: 0, lookY: 0, lift: 0, ping: false, quiet: false, decoy: false };
    this.screenName = null;
    this._screen = $('screen');
    this._hud = $('hud');
    this._touchRoot = $('touch');
    this._cache = {};
    this._freshTimers = {};
    this._armedAt = 0;
    this._cleanups = [];
    this._back = null;
    this._phone = $('phone-canvas');
    this._phoneFrame = 0;
    this._noiseShown = 0;
    this._applyPalette();
    this._bindKeys();
    this._bindTouch();
  }

  /* ---------- plumbing ---------- */

  _emit(name, ...args) { this.handlers[name]?.(...args); }
  _sound(kind) { this._emit('onUiSound', kind); }

  _applyPalette() {
    document.documentElement.dataset.palette = this.settings.palette;
    const css = getComputedStyle(document.documentElement);
    const read = (name) => css.getPropertyValue(name).trim();
    this._colors = { ink: read('--ink'), line: read('--line'), signal: read('--signal'), danger: read('--danger') };
  }

  toggleView() { this.settings.view = this.settings.view === 'outside' ? 'cockpit' : 'outside'; this._save(); }

  _save() {
    try { localStorage.setItem(STORE, JSON.stringify(this.settings)); } catch { /* private mode */ }
    this._applyPalette();
    this._emit('onSettings', this.settings);
  }

  // Replace whatever menu is showing with a new one.
  _open(name, content, { delay = 0, keepHud = false } = {}) {
    this._close();
    this.screenName = name;
    this._screen.dataset.screen = name;
    this._screen.replaceChildren(...[].concat(content));
    this._screen.hidden = false;
    this._screen.scrollTop = 0;
    this._hud.hidden = !keepHud;
    this._touchRoot.hidden = true;
    this._resetTouch();
    if (!keepHud) { $('threat').style.opacity = 0; this._cache.threat = 0; }
    this._armedAt = performance.now() + delay;
    this._quietFocus = true;
    const target = this._screen.querySelector('[data-autofocus]') || this._focusables()[0];
    target?.focus({ preventScroll: true });
    this._quietFocus = false;
    this._pollPad();
  }

  _close() {
    $('ui').classList.remove('in-log');
    this._cleanups.splice(0).forEach((fn) => fn());
    this.screenName = null;
  }

  _focusables() {
    return [...this._screen.querySelectorAll('button, input')];
  }

  _button(label, action, { cls = 'item', sub, meta, autofocus, disabled, silent } = {}) {
    return el('button', {
      type: 'button', class: cls, 'data-autofocus': autofocus, 'aria-disabled': disabled ? 'true' : null,
      onclick: (e) => {
        e.stopPropagation();
        if (disabled || performance.now() < this._armedAt) return;
        if (!silent) this._sound('select');
        action();
      },
      onpointerenter: (e) => { if (e.pointerType === 'mouse') this._sound('move'); },
      onfocus: () => { if (!this._quietFocus) this._sound('move'); },
    }, el('span', {}, label, sub ? el('small', { text: sub }) : null), meta ? el('span', { class: 'meta', text: meta }) : null);
  }

  _backButton(to) {
    this._back = to;
    return this._button('Back', () => to(), { cls: 'back', autofocus: true });
  }

  _move(step) {
    const list = this._focusables();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const next = list[i < 0 ? 0 : (i + step + list.length) % list.length];
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
  }

  _bindKeys() {
    addEventListener('keydown', (e) => {
      const name = this.screenName;
      if (!name) return;
      const confirm = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space';
      if (name === 'log' || name === 'ending') {
        if (e.code === 'Tab') return;
        if (!confirm && e.code !== 'Escape') return;
        // Once the ending is fully shown its button handles Enter itself.
        if (name === 'ending' && this._endingShown && confirm) { e.stopPropagation(); return; }
        e.preventDefault(); e.stopPropagation();
        if (!e.repeat) this._advance?.();
        return;
      }
      if (e.code === 'Escape') {
        if (this._back && ['settings', 'howto', 'dives', 'endless'].includes(name)) {
          e.preventDefault(); e.stopPropagation();
          this._sound('select');
          this._back();
        }
        return; // on other screens the game decides what Esc means
      }
      const range = e.target instanceof HTMLInputElement;
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp' || (!range && (e.code === 'ArrowLeft' || e.code === 'ArrowRight'))) {
        e.preventDefault(); e.stopPropagation();
        this._move(e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : -1);
        return;
      }
      if (confirm || range) {
        e.stopPropagation();
        if (e.repeat && confirm) e.preventDefault();
      }
    }, true);
  }

  // Menu navigation with a gamepad; runs only while a menu is open.
  _pollPad() {
    if (this._padRaf || !navigator.getGamepads) return;
    let prev = null;
    const tick = () => {
      if (!this.screenName) { this._padRaf = 0; return; }
      const pad = [...navigator.getGamepads()].find(Boolean);
      if (pad) {
        const b = (i) => !!pad.buttons[i]?.pressed;
        const now = {
          up: b(12) || pad.axes[1] < -.6, down: b(13) || pad.axes[1] > .6,
          left: b(14) || pad.axes[0] < -.6, right: b(15) || pad.axes[0] > .6,
          a: b(0), b: b(1),
        };
        if (prev) {
          const hit = (k) => now[k] && !prev[k];
          const focus = document.activeElement;
          if (hit('up')) this._move(-1);
          if (hit('down')) this._move(1);
          if ((hit('left') || hit('right')) && focus?.type === 'range') {
            focus[hit('left') ? 'stepDown' : 'stepUp']();
            focus.dispatchEvent(new Event('input'));
          } else if (hit('left')) this._move(-1);
          else if (hit('right')) this._move(1);
          if (hit('a')) {
            if (this.screenName === 'log' || (this.screenName === 'ending' && !this._endingShown)) this._advance?.();
            else focus?.click();
          }
          if (hit('b') && this._back && ['settings', 'howto', 'dives', 'endless'].includes(this.screenName)) this._back();
        }
        prev = now;
      }
      this._padRaf = requestAnimationFrame(tick);
    };
    this._padRaf = requestAnimationFrame(tick);
  }

  /* ---------- screens ---------- */

  showTitle(data = this._titleData) {
    this._titleData = data;
    this._back = null;
    this.clearMessages();
    const dives = data?.dives || [];
    let next = dives.findIndex((d) => d.unlocked && !d.done);
    if (next < 0) next = 0;
    const endlessOpen = !!dives[1]?.done;
    const art = el('canvas', { class: 'title-art', 'aria-hidden': 'true' });
    const menu = el('nav', { class: 'menu' },
      this._button(dives[next]?.done || next > 0 ? 'Continue diving' : 'Dive', () => this._emit('onStart', next), { cls: 'item primary', autofocus: true, meta: dives[next]?.name }),
      this._button('Choose a dive', () => this._showDives()),
      this._button('Endless caves', () => this._showEndless(), { disabled: !endlessOpen, sub: endlessOpen ? null : 'Finish dive 2 to unlock' }),
      this._button('Settings', () => this.showSettings()),
      this._button('How to play', () => this._showHowTo(() => this.showTitle())),
    );
    this._open('title', [art, el('div', { class: 'title' },
      el('h1', { text: 'Ping' }),
      el('p', { class: 'sub', text: 'Salvage work in flooded caves. Whatever your sonar lights up can hear you.' }),
      menu)]);
    this._cleanups.push(this._animateTitle(art));
  }

  _showDives() {
    const dives = this._titleData?.dives || [];
    const firstNew = dives.findIndex((d) => d.unlocked && !d.done);
    this._open('dives', el('div', { class: 'panel' },
      this._backButton(() => this.showTitle()),
      el('h2', { text: 'Choose a dive' }),
      el('div', { class: 'menu' }, ...dives.map((d, i) => this._button(
        `${i + 1}. ${d.unlocked ? d.name : 'Not yet charted'}`,
        () => this._emit('onStart', i),
        {
          disabled: !d.unlocked, sub: d.unlocked ? d.blurb : 'Finish the dive before this one',
          meta: d.best ? bestText(d.best) : d.done ? 'Done' : i === firstNew ? 'Next' : '',
        })))));
  }

  _showEndless() {
    this._open('endless', el('div', { class: 'panel' },
      this._backButton(() => this.showTitle()),
      el('h2', { text: 'Endless caves' }),
      el('p', { class: 'sub', text: this._titleData?.endlessBest ? `Deepest so far: Abyss ${this._titleData.endlessBest}` : 'No best yet.' }),
      el('div', { class: 'menu' },
        this._button("Today's cave", () => this._emit('onEndless', 'daily'), { sub: 'The same cave for everyone, until midnight' }),
        this._button('Random cave', () => this._emit('onEndless', 'random'), { sub: 'A cave nobody has seen' }))));
  }

  _showHowTo(back) {
    const table = (rows) => el('table', { class: 'keys' }, el('tbody', {}, ...rows.map(([k, v]) => el('tr', {}, el('th', { scope: 'row', text: k }), el('td', { text: v })))));
    const keys = [
      ['Mouse', 'Look'], ['W and S', 'Forward and back'], ['A and D', 'Strafe'], ['Space', 'Rise'], ['C', 'Sink'],
      ['Hold Shift', 'Run silent'], ['Tap left button', 'Soft ping'], ['Hold left button', 'Loud ping'], ['Right button or Q', 'Drop a decoy'], ['V', 'Cockpit or outside view'], ['Esc', 'Pause'],
    ];
    const touch = [
      ['Left stick', 'Move'], ['Drag elsewhere', 'Look'], ['Rise and Sink', 'Change depth'], ['Tap Quiet', 'Run silent, tap again to stop'],
      ['Tap Ping', 'Soft ping'], ['Hold Ping', 'Loud ping'], ['Decoy', 'Drop a decoy'], ['View', 'Cockpit or outside view'],
    ];
    const rules = [
      'Sonar paints the cave in dots. A loud ping sees far, and is heard just as far.',
      'The things that live here are blind. Stay quiet and they lose you.',
      'Ramming a wall is loud. Brushing one is not: the screen glows on the side you are touching.',
      'A recording’s beacon calls with two rising notes. Listen before you follow.',
      'Collect every recording, then return to the ascent line where you started.',
      'The ring at the bottom is your hydrophone. A swell shows the direction of a sound; the top is dead ahead.',
    ];
    this._open('howto', el('div', { class: 'panel howto' },
      this._backButton(back),
      el('h2', { text: 'How to play' }),
      el('ul', {}, ...rules.map((r) => el('li', { text: r }))),
      el('h3', { text: 'Controls' }),
      table(this.touch.active ? touch : keys),
      el('p', { class: 'small', text: 'A gamepad also works.' })));
  }

  showSettings() {
    const from = this.screenName;
    if (from !== 'settings') this._settingsReturn = from === 'pause' ? () => this.showPause() : () => this.showTitle();
    const s = this.settings;
    const row = (label, control) => el('div', { class: 'setting' }, el('span', { class: 'name', text: label }), el('div', { class: 'control' }, control));

    const slider = (key, label, step) => {
      const [min, max] = RANGES[key];
      const fmt = (v) => (key === 'sensitivity' ? `${v.toFixed(1)}×` : `${Math.round(v * 100)}%`);
      const out = el('output', { text: fmt(s[key]) });
      const input = el('input', { type: 'range', min, max, step, 'aria-label': label });
      input.value = s[key];
      input.addEventListener('input', () => { s[key] = Number(input.value); out.textContent = fmt(s[key]); this._save(); });
      input.addEventListener('change', () => this._sound('move'));
      const r = row(label, input);
      r.lastChild.append(out);
      return r;
    };
    const toggle = (key, label) => {
      const b = el('button', { type: 'button', class: 'toggle', role: 'switch', 'aria-label': label });
      const paint = () => { b.setAttribute('aria-checked', String(s[key])); b.textContent = s[key] ? 'On' : 'Off'; };
      b.addEventListener('click', () => { s[key] = !s[key]; paint(); this._sound('select'); this._save(); });
      paint();
      return row(label, b);
    };
    const choice = (key, label, names) => {
      const group = el('div', { class: 'seg', role: 'group', 'aria-label': label });
      const paint = () => [...group.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === s[key])));
      CHOICES[key].forEach((v, i) => group.append(el('button', {
        type: 'button', 'data-v': v, text: names[i],
        onclick: () => { s[key] = v; paint(); this._sound('select'); this._save(); },
      })));
      paint();
      return row(label, group);
    };

    const back = () => this._settingsReturn();
    this._open('settings', el('div', { class: 'panel' },
      this._backButton(back),
      el('h2', { text: 'Settings' }),
      el('div', {},
        choice('difficulty', 'Difficulty (from the next dive)', ['Calm', 'Normal', 'Cruel']),
        slider('master', 'Volume', .05), slider('music', 'Music', .05), slider('sfx', 'Effects', .05),
        slider('sensitivity', 'Look speed', .1), toggle('invertY', 'Invert look up and down'),
        choice('view', 'Camera', ['Cockpit', 'Outside']),
        choice('quality', 'Picture quality', ['Low', 'Auto', 'High']),
        choice('palette', 'Colours', ['Abyss', 'Amber', 'Contrast']),
        toggle('captions', 'Sound captions'), toggle('reduceFlash', 'Reduce flashes'))));
  }

  showLoading(title, text, progress = 0) {
    if (this.screenName !== 'loading') {
      this._loadTitle = el('h2');
      this._loadText = el('p', { class: 'sub' });
      this._loadBar = el('i');
      this._loadMeter = el('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Loading', 'aria-valuemin': 0, 'aria-valuemax': 100 }, this._loadBar);
      this.clearMessages();
      this._open('loading', el('div', { class: 'panel center' }, this._loadTitle, this._loadText, this._loadMeter));
    }
    if (this._loadTitle.textContent !== title) this._loadTitle.textContent = title ?? '';
    if (this._loadText.textContent !== text) this._loadText.textContent = text ?? '';
    const p = clamp(progress || 0, 0, 1);
    this._loadBar.style.transform = `scaleX(${p})`;
    this._loadMeter.setAttribute('aria-valuenow', Math.round(p * 100));
  }

  showReady(title, text) {
    const go = () => { if (performance.now() >= this._armedAt) { this._sound('select'); this._emit('onResume'); } };
    this._open('ready', el('div', { class: 'panel center' },
      el('h2', { text: title }),
      el('p', { class: 'sub', text }),
      el('div', { class: 'menu' }, this._button(this.touch.active ? 'Tap to dive' : 'Click to dive', go, { cls: 'item primary', autofocus: true, silent: true }))), { delay: 250 });
    // The whole screen is the target.
    this._screen.addEventListener('click', go);
    this._cleanups.push(() => this._screen.removeEventListener('click', go));
  }

  showHud() {
    const wasHidden = this._hud.hidden;
    this._close();
    this._screen.hidden = true;
    this._screen.replaceChildren();
    this._hud.hidden = false;
    this._touchRoot.hidden = !this.touch.active;
    $('ui').classList.toggle('is-touch', this.touch.active);
    if (wasHidden) this._cache = {};
    document.activeElement?.blur?.();
  }

  showPause() {
    this._open('pause', el('div', { class: 'panel' },
      el('h2', { text: 'Paused' }),
      el('div', { class: 'menu' },
        this._button('Resume', () => this._emit('onResume'), { cls: 'item primary', autofocus: true }),
        this._button('Restart dive', () => this._emit('onRestart')),
        this._button('Settings', () => this.showSettings()),
        this._button('Controls and rules', () => this._showHowTo(() => this.showPause())),
        this._button('Quit to title', () => this._emit('onQuit')))));
  }

  showLog({ title, text = '', index, total }) {
    const shown = el('span');
    const rest = el('span', { class: 'rest', 'aria-hidden': 'true', text });
    const prompt = el('button', { type: 'button', class: 'small', 'data-autofocus': true, text: 'Skip' });
    this._open('log', el('article', { class: 'log' },
      el('p', { class: 'small', text: `Recording ${index} of ${total}` }),
      el('h2', { text: title }),
      el('p', { class: 'body', 'aria-label': text }, shown, rest),
      prompt), { keepHud: true });
    $('messages').hidden = true;
    $('ui').classList.add('in-log');

    const opened = performance.now();
    let n = 0, timer = 0, done = false;
    const finish = () => {
      done = true; clearInterval(timer);
      shown.textContent = text; rest.textContent = '';
      prompt.textContent = 'Close recording';
    };
    this._advance = () => {
      // Ignore the input that was already down when the recording opened.
      if (performance.now() - opened < 350) return;
      if (!done) { finish(); return; }
      this._advance = null;
      this._sound('select');
      this._close();
      this._screen.hidden = true;
      $('messages').hidden = false;
      this._emit('onCloseLog');
    };
    const onClick = (e) => { e.stopPropagation(); this._advance?.(); };
    this._screen.addEventListener('click', onClick);
    this._cleanups.push(() => { clearInterval(timer); this._screen.removeEventListener('click', onClick); $('messages').hidden = false; });
    if (still()) finish();
    else timer = setInterval(() => {
      n += 1;
      shown.textContent = text.slice(0, n); rest.textContent = text.slice(n);
      if (n >= text.length) finish();
    }, 28);
  }

  showDeath({ reason, tip, time, pings }) {
    this.clearMessages();
    this._open('death', el('div', { class: 'panel center' },
      el('h2', { text: 'The Wren is lost' }),
      el('p', { text: reason }),
      tip ? el('p', { class: 'sub', text: tip }) : null,
      stats([['Time', formatTime(time)], ['Pings', pings]]),
      el('div', { class: 'menu' },
        this._button('Dive again', () => this._emit('onRestart'), { cls: 'item primary', autofocus: true }),
        this._button('Quit to title', () => this._emit('onQuit')))), { delay: 700 });
  }

  showComplete({ name, time, pings, found, total, quietRating, isLast, endless }) {
    this.clearMessages();
    const rating = typeof quietRating === 'number' && quietRating <= 1 ? `${Math.round(quietRating * 100)}%` : quietRating;
    const label = endless ? 'Another cave' : isLast ? 'Continue' : 'Next dive';
    this._open('complete', el('div', { class: 'panel center' },
      el('h2', { text: 'Back on the surface' }),
      el('p', { class: 'sub', text: name }),
      stats([['Time', formatTime(time)], ['Pings', pings], ['Recordings', `${found} of ${total}`], ['Quietness', rating ?? '–']]),
      el('div', { class: 'menu' },
        this._button(label, () => this._emit('onNext'), { cls: 'item primary', autofocus: true }),
        this._button('Quit to title', () => this._emit('onQuit')))), { delay: 500 });
  }

  showEnding(kind, { time, pings, text = '' } = {}) {
    this.clearMessages();
    const paragraphs = (Array.isArray(text) ? text : String(text).split(/\n\s*\n/)).filter(Boolean);
    const gap = 2.6;
    const delayed = (node, i) => { node.style.animationDelay = `${i * gap}s`; return node; };
    const back = this._button('Return to title', () => this._emit('onQuit'));
    const credits = el('div', { class: 'credits' }, el('h2', { text: 'Ping' }), stats([['Time', formatTime(time)], ['Pings', pings]]), el('div', { class: 'menu' }, back));
    const body = el('div', { class: 'ending', 'data-ending': kind }, ...paragraphs.map((p, i) => delayed(el('p', { text: p }), i)), delayed(credits, paragraphs.length));
    this._open('ending', body, { delay: 600 });
    back.blur();
    this._endingShown = false;
    const reveal = () => {
      this._endingShown = true;
      body.classList.add('all');
      this._advance = null;
      back.focus({ preventScroll: true });
      credits.scrollIntoView({ block: 'nearest' });
    };
    this._advance = () => { if (performance.now() >= this._armedAt) reveal(); };
    const onClick = () => this._advance?.();
    this._screen.addEventListener('click', onClick);
    const timer = setTimeout(() => {
      this._endingShown = true;
      this._advance = null;
      back.focus({ preventScroll: true });
    }, still() ? 0 : (paragraphs.length * gap + 1) * 1000);
    if (still()) body.classList.add('all');
    this._cleanups.push(() => { clearTimeout(timer); this._screen.removeEventListener('click', onClick); });
  }

  fatal(message, title = 'Ping cannot start') {
    this._open('fatal', el('div', { class: 'panel center', role: 'alert' },
      el('h2', { text: title }),
      el('p', { text: message }),
      title !== 'Ping cannot start' ? null : el('p', { class: 'sub', text: 'It needs WebGL. Try turning on hardware acceleration, or use another browser.' }),
      el('div', { class: 'menu' }, this._button('Try again', () => location.reload(), { autofocus: true }))));
    this._back = null;
  }

  /* ---------- HUD ---------- */

  _changed(key, value) {
    if (this._cache[key] === value) return false;
    this._cache[key] = value;
    return true;
  }

  _fresh(id) {
    const node = $(id);
    node.classList.add('fresh');
    clearTimeout(this._freshTimers[id]);
    this._freshTimers[id] = setTimeout(() => node.classList.remove('fresh'), 2500);
  }

  updateHud(s) {
    if (this._changed('objective', s.objective)) { $('hud-objective').textContent = s.objective ?? ''; this._fresh('hud-task'); }
    if (this._changed('found', `${s.found}/${s.total}`)) { $('hud-found').textContent = s.total ? `${s.found} of ${s.total} recordings` : ''; this._fresh('hud-task'); }
    const depth = Math.round(s.depth);
    if (this._changed('depth', depth)) $('hud-depth').textContent = depth;
    const deg = ((Math.round(s.heading * 180 / Math.PI) % 360) + 360) % 360;
    if (this._changed('heading', deg)) $('hud-heading').textContent = `${String(deg).padStart(3, '0')}°`;

    const hull = Math.max(0, Math.ceil(s.hull));
    if (this._changed('hull', `${hull}/${s.hullMax}`)) {
      const box = $('hud-hull');
      if (s.hullMax <= 10) box.replaceChildren(...Array.from({ length: s.hullMax }, (_, i) => el('i', { class: i < hull ? 'on' : '' })));
      else {
        const bar = el('b');
        bar.style.transform = `scaleX(${clamp(hull / s.hullMax, 0, 1)})`;
        box.replaceChildren(el('span', { class: 'meter' }, bar));
      }
      box.classList.toggle('low', hull / s.hullMax <= .34);
      box.setAttribute('aria-label', `${hull} of ${s.hullMax}`);
      this._fresh('hud-sub');
    }
    if (this._changed('decoys', s.decoys)) {
      const box = $('hud-decoys');
      if (s.decoys > 0 && s.decoys <= 6) box.replaceChildren(...Array.from({ length: s.decoys }, () => el('i')));
      else box.textContent = String(s.decoys);
      this._fresh('hud-sub');
    }

    const cooling = s.cooldown > .01;
    if (this._changed('cooling', cooling)) $('reticle').classList.toggle('cooling', cooling);
    const fill = Math.round(clamp(cooling ? 1 - s.cooldown : s.charge, 0, 1) * 100);
    if (this._changed('charge', fill)) $('ret-charge').style.strokeDashoffset = 100 - fill;

    const noise = clamp(s.noise || 0, 0, 1);
    const level = Math.round(noise * 50);
    if (this._changed('noise', level)) $('noise-bar').firstElementChild.style.transform = `scaleX(${level / 50})`;
    const word = noise > .66 ? 'Loud' : noise > .33 ? 'Audible' : s.quiet ? 'Running silent' : noise > .08 ? 'Faint' : 'Silent';
    if (this._changed('word', word)) $('noise-word').textContent = word;
    if (this._changed('loud', noise > .66)) $('noise').classList.toggle('loud', noise > .66);

    const threat = Math.round(clamp(s.threat || 0, 0, 1) * 20) / 20;
    if (this._changed('threat', threat)) $('threat').style.opacity = threat * (this.settings.reduceFlash ? .4 : .75);

    this._noiseShown += (noise - this._noiseShown) * .2;
    if ((this._phoneFrame++ & 1) === 0) this._drawPhone(s);
  }

  _drawPhone(s) {
    const c = this._phone;
    const size = c.clientWidth;
    if (!size) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (c.width !== Math.round(size * dpr)) c.width = c.height = Math.round(size * dpr);
    const g = c.getContext('2d');
    const { ink, line, signal, danger } = this._colors;
    const mid = size / 2;
    const R = size * .33;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    g.lineCap = 'round';

    const backing = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    backing.addColorStop(0, 'rgba(0,0,0,.6)');
    backing.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = backing;
    g.fillRect(0, 0, size, size);

    g.strokeStyle = line; g.lineWidth = 1;
    g.beginPath(); g.arc(mid, mid, R, 0, TAU); g.stroke();
    // bearing ticks; dead ahead is longer
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 - Math.PI / 2;
      const len = i === 0 ? 8 : 3;
      g.strokeStyle = i === 0 ? ink : line;
      g.beginPath();
      g.moveTo(mid + Math.cos(a) * (R - len), mid + Math.sin(a) * (R - len));
      g.lineTo(mid + Math.cos(a) * R, mid + Math.sin(a) * R);
      g.stroke();
    }

    const now = performance.now() / 1000;
    for (const k of s.contacts || []) {
      const strength = clamp(k.strength, 0, 1);
      if (strength < .02) continue;
      const a0 = k.angle - Math.PI / 2;
      const width = .42 - strength * .16;
      const color = k.kind === 'unknown' ? ink : signal;
      const swell = (scale, alpha, weight) => {
        g.strokeStyle = color; g.globalAlpha = alpha; g.lineWidth = weight;
        g.beginPath();
        for (let i = -14; i <= 14; i++) {
          const d = i / 14 * width * 2;
          const r = R + Math.exp(-((d / width) ** 2) * 1.6) * scale;
          const x = mid + Math.cos(a0 + d) * r, y = mid + Math.sin(a0 + d) * r;
          if (i === -14) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      };
      swell(3 + strength * size * .12, .35 + strength * .65, 1 + strength * 1.6);
      // the ascent line reads as a double swell
      if (k.kind === 'exit') swell(-(2 + strength * size * .07), .3 + strength * .6, 1.2);
      g.globalAlpha = 1;
    }

    // the Wren's own noise, as a trace across the middle
    const n = this._noiseShown;
    g.strokeStyle = n > .66 ? danger : ink;
    g.globalAlpha = .45 + n * .55;
    g.lineWidth = 1.2;
    g.beginPath();
    const half = R * .72;
    for (let i = 0; i <= 40; i++) {
      const u = i / 40 * 2 - 1;
      const wobble = Math.sin(u * 19 + now * 13) * .6 + Math.sin(u * 37 - now * 21) * .4;
      const y = mid + wobble * (1 - u * u) * n * R * .7;
      if (i === 0) g.moveTo(mid + u * half, y); else g.lineTo(mid + u * half, y);
    }
    g.stroke();
    g.globalAlpha = 1;
  }

  /* ---------- messages ---------- */

  hint(text, seconds = 4) {
    const node = $('hint');
    clearTimeout(this._hintTimer);
    node.textContent = text ?? '';
    node.hidden = !text;
    if (text) this._hintTimer = setTimeout(() => { node.hidden = true; }, seconds * 1000);
  }

  caption(text, angle = null) {
    if (!this.settings.captions || !text) return;
    const list = $('captions');
    const NS = 'http://www.w3.org/2000/svg';
    const mark = document.createElementNS(NS, 'svg');
    mark.setAttribute('viewBox', '-8 -8 16 16');
    const shape = document.createElementNS(NS, angle === null || angle === undefined ? 'circle' : 'path');
    if (shape.tagName === 'circle') shape.setAttribute('r', '2.5');
    else {
      shape.setAttribute('d', 'M0 -7L5 6L0 3L-5 6Z');
      mark.style.transform = `rotate(${angle}rad)`;
      mark.setAttribute('role', 'img');
      const a = Math.atan2(Math.sin(angle), Math.cos(angle));
      mark.setAttribute('aria-label', Math.abs(a) < Math.PI / 4 ? 'ahead' : Math.abs(a) > Math.PI * 3 / 4 ? 'behind' : a > 0 ? 'right' : 'left');
    }
    mark.append(shape);
    // A repeat of the same sound refreshes its line instead of stacking.
    [...list.children].find((li) => li.dataset.text === text)?.remove();
    const li = el('li', { 'data-text': text }, mark, el('span', { text }));
    list.append(li);
    while (list.children.length > 3) list.firstElementChild.remove();
    setTimeout(() => li.classList.add('out'), 2400);
    setTimeout(() => li.remove(), 3300);
  }

  clearMessages() {
    clearTimeout(this._hintTimer);
    $('hint').hidden = true;
    $('captions').replaceChildren();
    $('flash').className = '';
  }

  flash(kind) {
    const node = $('flash');
    node.className = '';
    void node.offsetWidth; // restart the animation
    node.className = `${kind === 'hurt' ? 'hurt' : 'pickup'}${this.settings.reduceFlash ? ' soft' : ''}`;
  }

  /* ---------- touch ---------- */

  _resetTouch() {
    Object.assign(this.touch, { x: 0, y: 0, lookX: 0, lookY: 0, lift: 0, ping: false, quiet: false, decoy: false });
    this._releaseTouch?.();
  }

  _bindTouch() {
    const t = this.touch;
    const zone = $('stick-zone'), stick = $('stick'), knob = $('knob'), look = $('look');
    let stickId = null, origin = null, lookId = null, last = null;
    const held = new Map(); // pointerId -> button

    // Switch to touch controls on the first finger, even on a hybrid device.
    addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || t.active) return;
      t.active = true;
      $('ui').classList.add('is-touch');
      if (!this.screenName && !this._hud.hidden) this._touchRoot.hidden = false;
    }, true);

    const start = (node, e) => {
      e.preventDefault(); // also stops emulated mouse events reaching the game
      try { node.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    };
    const resetStick = () => {
      stickId = null; t.x = 0; t.y = 0;
      stick.style.left = stick.style.top = stick.style.bottom = '';
      knob.style.transform = '';
    };

    zone.addEventListener('pointerdown', (e) => {
      if (stickId !== null) return;
      start(zone, e);
      stickId = e.pointerId;
      origin = { x: e.clientX, y: e.clientY };
      const box = zone.getBoundingClientRect();
      stick.style.left = `${e.clientX - box.left - stick.offsetWidth / 2}px`;
      stick.style.top = `${e.clientY - box.top - stick.offsetHeight / 2}px`;
      stick.style.bottom = 'auto';
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== stickId) return;
      const R = 52;
      let dx = (e.clientX - origin.x) / R, dy = (e.clientY - origin.y) / R;
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      t.x = dx; t.y = -dy;
      knob.style.transform = `translate(${dx * R}px, ${dy * R}px)`;
    });

    look.addEventListener('pointerdown', (e) => {
      if (lookId !== null) return;
      start(look, e);
      lookId = e.pointerId;
      last = { x: e.clientX, y: e.clientY };
    });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== lookId) return;
      t.lookX += e.clientX - last.x;
      t.lookY += e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
    });

    let quietOn = false;
    $('buttons').addEventListener('pointerdown', (e) => { if (e.target.closest?.('[data-t="quiet"]')) quietOn = !quietOn; }, true);
    const sync = () => {
      const names = new Set([...held.values()].map((b) => b.dataset.t));
      t.ping = names.has('ping');
      t.quiet = quietOn; // a toggle: two thumbs cannot steer, look and hold a third button
      t.lift = (names.has('up') ? 1 : 0) - (names.has('down') ? 1 : 0);
      for (const b of $('buttons').children) b.classList.toggle('held', b.dataset.t === 'quiet' ? quietOn : names.has(b.dataset.t));
    };
    for (const b of $('buttons').children) {
      b.addEventListener('pointerdown', (e) => {
        start(b, e);
        held.set(e.pointerId, b);
        if (b.dataset.t === 'decoy') t.decoy = true;
        sync();
      });
    }

    const end = (e) => {
      if (e.pointerId === stickId) resetStick();
      if (e.pointerId === lookId) lookId = null;
      if (held.delete(e.pointerId)) sync();
    };
    this._touchRoot.addEventListener('pointerup', end);
    this._touchRoot.addEventListener('pointercancel', end);
    this._touchRoot.addEventListener('lostpointercapture', end);
    this._touchRoot.addEventListener('contextmenu', (e) => e.preventDefault());
    this._releaseTouch = () => { resetStick(); lookId = null; held.clear(); sync(); };

    $('touch-view').addEventListener('pointerdown', (e) => e.preventDefault());
    $('touch-view').addEventListener('click', () => this.toggleView());

    // There is no Esc key on a phone. Prefer onPause; otherwise send the key.
    $('touch-pause').addEventListener('pointerdown', (e) => e.preventDefault());
    $('touch-pause').addEventListener('click', () => {
      if (this.handlers.onPause) this.handlers.onPause();
      else dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    });
  }

  /* ---------- title art ---------- */

  // A sonar sweep over a cave. Each turn, something large is somewhere new.
  _animateTitle(canvas) {
    const g = canvas.getContext('2d');
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    const cave = [];
    for (let i = 0; i < 900; i++) {
      const a = rand() * TAU;
      const wall = .8 + Math.sin(a * 3 + 1) * .1 + Math.sin(a * 7) * .05;
      cave.push({ a, r: wall + rand() * rand() * .22 });
    }

    // The animal, in its own coordinates: head at +x, body trailing to -x.
    const beast = [];
    const dot = (x, y, s = 1) => beast.push({ x: x + (rand() - .5) * .012, y: y + (rand() - .5) * .012, s });
    const spine = (u) => Math.sin(u * 5.2) * .13 * u;
    const girth = (u) => .125 * (1 - u) ** .8 + .006;
    for (let i = 0; i <= 150; i++) {
      const u = i / 150, x = .34 - u * 1.05;
      dot(x, spine(u) - girth(u), 1.2);
      dot(x, spine(u) + girth(u), 1.2);
      if (i % 9 === 4) for (let j = -6; j <= 6; j++) dot(x - (1 - Math.abs(j) / 6) * .03, spine(u) + girth(u) * j / 7, .7);
    }
    // blunt skull and open jaws
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      dot(.34 + u * .25, -.125 + u * u * .075, 1.3);
      dot(.34 + u * .23, .125 - u * u * .02 + u * .04, 1.3);
      dot(.4 + u * .19, -.012 - u * .035, .9);
      dot(.4 + u * .17, .035 + u * .09, .9);
      if (i % 4 === 2) for (let j = 1; j <= 4; j++) {
        dot(.4 + u * .19, -.012 - u * .035 + j * .009, 1);
        dot(.4 + u * .17 + .01, .035 + u * .09 - j * .009, 1);
      }
    }

    const PERIOD = 6.5;
    const spots = [
      { x: .1, y: -.45, rot: .25, k: .62, flip: 1 },
      { x: -.05, y: .42, rot: -.18, k: .8, flip: -1 },
      { x: .28, y: .02, rot: -1.25, k: .74, flip: 1 },
      { x: -.02, y: -.12, rot: .06, k: 1.02, flip: -1 },
    ];
    const t0 = performance.now();
    let raf = 0;

    const draw = (now) => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const tall = h > w;
      const cx = tall ? w * .5 : w * .68;
      const cy = tall ? h * .24 : h * .5;
      const R = tall ? Math.min(w * .56, h * .25) : Math.min(h * .54, w * .34);
      const { ink, line } = this._colors;
      const frozen = still();
      const turns = frozen ? 2.99 : (now - t0) / 1000 / PERIOD + .62;
      const sweep = (turns % 1) * TAU;
      const turn = Math.floor(turns);

      g.strokeStyle = line; g.lineWidth = 1;
      for (let i = 1; i <= 4; i++) { g.globalAlpha = .55; g.beginPath(); g.arc(cx, cy, R * i / 4, 0, TAU); g.stroke(); }
      if (!frozen) {
        g.strokeStyle = ink;
        for (let i = 0; i < 40; i++) {
          const a = sweep - i * .018;
          g.globalAlpha = (i === 0 ? .55 : .2) * (1 - i / 40) ** 2;
          g.lineWidth = i === 0 ? 1.5 : R * .018;
          g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R * 1.05, cy + Math.sin(a) * R * 1.05); g.stroke();
        }
      }

      // Brightness of a point from how long ago the sweep crossed it.
      const glow = (a) => (frozen ? .4 : Math.exp(-(((sweep - a) % TAU + TAU) % TAU) * .55));
      g.fillStyle = ink;
      for (const p of cave) {
        g.globalAlpha = .06 + glow(p.a) * .5;
        g.fillRect(cx + Math.cos(p.a) * p.r * R, cy + Math.sin(p.a) * p.r * R, 1.6, 1.6);
      }
      // Ahead of the sweep it is still where it was last turn; behind, it has moved.
      for (const which of [turn, turn - 1]) {
        if (which < 1) continue;
        const spot = spots[(which - 1) % spots.length];
        const cos = Math.cos(spot.rot), sin = Math.sin(spot.rot);
        for (const p of beast) {
          const lx = p.x * spot.k * spot.flip, ly = p.y * spot.k;
          const x = spot.x + lx * cos - ly * sin, y = spot.y + lx * sin + ly * cos;
          const a = (Math.atan2(y, x) + TAU) % TAU;
          if ((a <= sweep) !== (which === turn) && !frozen) continue;
          if (frozen && which !== turn) continue;
          const b = glow(a);
          if (b < .03) continue;
          g.globalAlpha = Math.min(1, b * 1.1);
          const size = 1.4 + p.s * (.6 + b) * Math.max(1, R / 380);
          g.fillRect(cx + x * R, cy + y * R, size, size);
        }
      }
      g.globalAlpha = 1;
      if (!frozen) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    const redraw = () => { if (still()) requestAnimationFrame(draw); };
    addEventListener('resize', redraw);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', redraw); };
  }
}
