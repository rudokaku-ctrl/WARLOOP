(() => {
  'use strict';

  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
  const shiftKeys = new Set(['ShiftLeft', 'ShiftRight']);
  const maxMouseSample = 240;

  class DesktopControls {
    constructor(surface, handlers) {
      this.surface = surface;
      this.handlers = handlers;
      this.keys = new Set();
      this.enabled = false;
      this.locked = false;
      document.addEventListener('pointerlockchange', () => this.lockChanged());
      document.addEventListener('pointerlockerror', () => this.lockFailed());
      window.addEventListener('keydown', event => this.keyDown(event));
      window.addEventListener('keyup', event => this.keys.delete(event.code));
      window.addEventListener('blur', () => this.reset());
      window.addEventListener('pagehide', () => this.reset());
      document.addEventListener('mousemove', event => {
        const { movementX: x, movementY: y } = event;
        if (!this.active || !this.locked || !(Math.hypot(x, y) <= maxMouseSample)) return;
        this.handlers.look(x, y);
      });
      document.addEventListener('wheel', event => { if (this.active) event.preventDefault(); }, { passive: false });
      surface.addEventListener('contextmenu', event => { if (this.active) event.preventDefault(); });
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
      else this.handlers.clearLook();
      this.handlers.lock(this.locked, lost && this.enabled);
    }

    lockFailed() {
      if (this.enabled && !this.active) this.handlers.lockError();
    }

    reset() {
      this.keys.clear();
      this.handlers.clearLook();
    }

    interruptActions() { this.keys.clear(); }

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
            this.handlers.dodge(x || y ? [x, y] : [0, -1]);
          }
          this.keys.add(event.code);
        }
      } else if (event.code === 'KeyV') {
        event.preventDefault();
        if (!event.repeat) this.handlers.camera();
      } else if (/^Digit[1-4]$/.test(event.code)) {
        event.preventDefault();
        if (!event.repeat) this.handlers.cast(Number(event.code.at(-1)) - 1);
      } else if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
        event.preventDefault();
      }
    }

  }

  Warloop.DesktopControls = DesktopControls;
})();
