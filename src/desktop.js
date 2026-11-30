(() => {
  'use strict';

  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
  const shiftKeys = new Set(['ShiftLeft', 'ShiftRight']);
  const wheelQuietTime = 180;

  class DesktopControls {
    constructor(surface, handlers) {
      this.surface = surface;
      this.handlers = handlers;
      this.keys = new Set();
      this.enabled = false;
      this.locked = false;
      this.nextSweep = 'left';
      this.lastWheel = -Infinity;
      this.attackHeld = this.guardHeld = false;
      document.addEventListener('pointerlockchange', () => this.lockChanged());
      document.addEventListener('pointerlockerror', () => this.lockFailed());
      window.addEventListener('keydown', event => this.keyDown(event));
      window.addEventListener('keyup', event => this.keys.delete(event.code));
      window.addEventListener('blur', () => this.reset());
      window.addEventListener('pagehide', () => this.reset());
      document.addEventListener('mousemove', event => {
        if (this.active) this.handlers.look(event.movementX, event.movementY);
      });
      document.addEventListener('mousedown', event => this.mouseDown(event));
      document.addEventListener('mouseup', event => this.mouseUp(event));
      document.addEventListener('wheel', event => this.wheel(event), { passive: false });
      surface.addEventListener('contextmenu', event => {
        if (this.active) event.preventDefault();
      });
    }

    get active() { return this.enabled && document.pointerLockElement === this.surface; }

    get axes() {
      const x = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
      const y = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
      const length = Math.hypot(x, y) || 1;
      return [x / length, y / length];
    }

    capture() {
      if (!this.enabled || this.active) return;
      try {
        if (!this.surface.requestPointerLock) {
          this.lockFailed();
          return;
        }
        this.surface.requestPointerLock()?.catch(() => this.lockFailed());
      } catch {
        this.lockFailed();
      }
    }

    release() {
      this.reset();
      this.locked = false;
      if (document.pointerLockElement === this.surface) document.exitPointerLock();
    }

    lockChanged() {
      if (!this.enabled && document.pointerLockElement === this.surface) {
        this.release();
        return;
      }
      const lost = this.locked && !this.active;
      this.locked = this.active;
      if (!this.locked) this.reset();
      this.handlers.lock(this.locked, lost && this.enabled);
    }

    lockFailed() {
      if (this.enabled && !this.active) this.handlers.lockError();
    }

    reset() {
      if (this.attackHeld) this.handlers.attack(false);
      if (this.guardHeld) this.handlers.guard(false, true);
      this.interruptActions();
      this.keys.clear();
      this.lastWheel = -Infinity;
      this.handlers.clearLook();
    }

    interruptActions() {
      this.attackHeld = this.guardHeld = false;
    }

    keyDown(event) {
      if (event.code === 'Escape' && this.handlers.escape()) {
        event.preventDefault();
        return;
      }
      if (!this.active) return;
      if (movementKeys.has(event.code)) {
        event.preventDefault();
        if (!event.repeat) this.keys.add(event.code);
      } else if (shiftKeys.has(event.code)) {
        event.preventDefault();
        if (!event.repeat) {
          if (![...shiftKeys].some(key => this.keys.has(key))) {
            const [x, y] = this.axes;
            if (this.handlers.dodge(x || y ? [x, y] : [0, -1])) this.guardHeld = false;
          }
          this.keys.add(event.code);
        }
      } else if (event.code === 'KeyV') {
        event.preventDefault();
        if (!event.repeat) this.handlers.camera();
      } else if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
        event.preventDefault();
      }
    }

    mouseDown(event) {
      if (!this.active || (event.button !== 0 && event.button !== 2)) return;
      event.preventDefault();
      if (event.button === 0 && !this.attackHeld && this.handlers.attack(true)) {
        this.attackHeld = true;
        this.guardHeld = false;
      }
      if (event.button === 2 && !this.guardHeld && this.handlers.guard(true)) {
        this.guardHeld = true;
        this.attackHeld = false;
      }
    }

    mouseUp(event) {
      if (!this.active) return;
      if (event.button === 0 && this.attackHeld) {
        this.attackHeld = false;
        if (this.handlers.flick(this.nextSweep)) this.nextSweep = this.nextSweep === 'left' ? 'right' : 'left';
        else this.handlers.attack(false);
      } else if (event.button === 2 && this.guardHeld) {
        this.guardHeld = false;
        this.handlers.guard(false);
      }
    }

    wheel(event) {
      if (!this.active) return;
      event.preventDefault();
      if (!event.deltaY) return;
      const fresh = event.timeStamp - this.lastWheel >= wheelQuietTime;
      this.lastWheel = event.timeStamp;
      if (!fresh || this.attackHeld || !this.handlers.attack(true)) return;
      this.guardHeld = false;
      if (!this.handlers.flick(event.deltaY < 0 ? 'up' : 'down')) this.handlers.attack(false);
    }
  }

  Warloop.DesktopControls = DesktopControls;
})();
