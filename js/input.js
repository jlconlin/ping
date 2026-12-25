// Keyboard, mouse, gamepad and touch, merged into one input object per step.
export class Input {
  constructor(canvas, ui, onPause, onView = () => {}) {
    this.canvas = canvas; this.ui = ui; this.keys = new Set(); this.dx = this.dy = 0; this.mouse = false; this.decoy = false; this.live = false; this.padStart = false; this.onPause = onPause; this.drag = false; this.onView = onView;
    const game = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyF', 'KeyQ', 'Space', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    addEventListener('keydown', (e) => {
      if (!this.live) return;
      if (e.code === 'Escape' || e.code === 'KeyP') { this.onPause(); return; }
      if (e.code === 'KeyV' && !e.repeat && !e.metaKey && !e.ctrlKey) { onView(); return; }
      if (!game.includes(e.code) || e.metaKey || e.ctrlKey) return;
      e.preventDefault(); if (e.code === 'KeyQ' && !e.repeat) this.decoy = true; this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.release(); if (this.live) this.onPause(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.live) return;
      e.preventDefault();
      if (document.pointerLockElement !== canvas) this.lock(); // a refusal is often temporary, so always ask again
      if (e.button === 0) this.mouse = true; if (e.button === 2) this.decoy = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse = false; });
    addEventListener('mousemove', (e) => {
      if (!this.live) return;
      // Where pointer lock is refused (some embedded frames), plain mouse movement still steers.
      if (document.pointerLockElement === canvas || this.noLock) { this.dx += Math.max(-200, Math.min(200, e.movementX)); this.dy += Math.max(-200, Math.min(200, e.movementY)); }
      // Without capture the cursor runs out of room, so resting it at a side keeps turning.
      const u = e.clientX / innerWidth; this.edge = this.noLock ? (u > 0.93 ? 1 : u < 0.07 ? -1 : 0) : 0;
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === canvas) { this.locked = true; this.noLock = false; this.edge = 0; }
      else if (this.locked) { this.locked = false; if (this.live) this.onPause(); }
    });
    document.addEventListener('pointerlockerror', () => { this.noLock = true; });
  }
  lock() {
    if (matchMedia('(pointer: coarse)').matches || !this.canvas.requestPointerLock) return;
    try { const p = this.canvas.requestPointerLock(); p?.catch?.((e) => { if (e.name !== 'InvalidStateError') this.noLock = e.name === 'NotSupportedError' || e.name === 'SecurityError' || e.name === 'WrongDocumentError'; }); } catch { this.noLock = true; }
  }
  unlock() { this.locked = false; if (document.pointerLockElement) document.exitPointerLock(); }
  release() { this.keys.clear(); this.mouse = false; this.decoy = false; this.dx = this.dy = 0; this.edge = 0; }

  read(dt, settings) {
    const k = this.keys, on = (...c) => (c.some((x) => k.has(x)) ? 1 : 0), t = this.ui.touch, s = 0.0021 * settings.sensitivity, inv = settings.invertY ? -1 : 1;
    const o = {
      x: on('KeyD') - on('KeyA'), z: on('KeyW') - on('KeyS'), y: on('Space') - on('KeyC'),
      yaw: this.dx * s + (on('ArrowRight') - on('ArrowLeft') + (this.edge || 0)) * dt * 1.7, pitch: (-this.dy * s + (on('ArrowUp') - on('ArrowDown')) * dt * 1.4) * inv,
      ping: this.mouse || !!on('KeyF'), quiet: !!on('ShiftLeft', 'ShiftRight'), decoy: this.decoy,
    };
    this.dx = this.dy = 0; this.decoy = false;
    if (t && t.active) {
      o.x += t.x; o.z += t.y; o.y += t.lift; o.yaw += t.lookX * 0.0052 * settings.sensitivity; o.pitch -= t.lookY * 0.0052 * settings.sensitivity * inv; t.lookX = t.lookY = 0;
      o.ping ||= t.ping; o.quiet ||= t.quiet; if (t.decoy) { o.decoy = true; t.decoy = false; }
    }
    const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected && p.mapping === 'standard');
    if (pad) {
      const a = (i) => (Math.abs(pad.axes[i]) < 0.14 ? 0 : pad.axes[i]), b = (i) => pad.buttons[i]?.pressed;
      o.x += a(0); o.z -= a(1); o.yaw += a(2) * Math.abs(a(2)) * dt * 2.6 * settings.sensitivity; o.pitch -= a(3) * Math.abs(a(3)) * dt * 2 * settings.sensitivity * inv;
      o.y += (b(0) ? 1 : 0) - (b(1) ? 1 : 0); o.ping ||= b(7); o.quiet ||= b(6);
      if (b(5) && !this.padDecoy) o.decoy = true; this.padDecoy = b(5);
      if (b(3) && !this.padView) this.onView(); this.padView = b(3);
      if (b(9) && !this.padStart) this.onPause(); this.padStart = b(9);
    }
    return o;
  }
}
