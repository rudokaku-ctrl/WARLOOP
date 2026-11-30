(() => {
  'use strict';

  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
  const shiftKeys = new Set(['ShiftLeft', 'ShiftRight']);
  const wheelQuietTime = 180;
  const wheelChargeGrace = 140;
  const maxMouseSample = 240;

  class DesktopControls {
    constructor(surface, handlers) {
      this.surface = surface;
      this.handlers = handlers;
      this.keys = new Set();
      this.enabled = false;
      this.locked = false;
      this.nextSweep = 'left';
      this.lastWheel = -Infinity;
      this.interruptActions();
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
      else this.handlers.clearLook();
      this.handlers.lock(this.locked, lost && this.enabled);
    }

    lockFailed() {
      if (this.enabled && !this.active) this.handlers.lockError();
    }

    reset() {
      if (this.heldAttack || this.pendingWheel) this.handlers.attack(false);
      if (this.guardHeld) this.handlers.guard(false, true);
      this.interruptActions();
      this.keys.clear();
      this.lastWheel = -Infinity;
      this.handlers.clearLook();
    }

    interruptActions() {
      this.clearWheel();
      this.heldAttack = null;
      this.guardHeld = false;
    }

    clearWheel() {
      const pending = this.pendingWheel;
      if (pending) window.clearTimeout(pending.timer);
      this.pendingWheel = null;
      return pending;
    }

    finishWheel() {
      const pending = this.clearWheel();
      if (pending && this.active && !this.handlers.flick(pending.direction)) this.handlers.attack(false);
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
      if (event.button === 0 && this.pendingWheel) {
        if (performance.now() >= this.pendingWheel.deadline) {
          this.finishWheel();
        } else {
          const { direction } = this.clearWheel();
          if (this.handlers.confirmCharge()) this.heldAttack = direction;
        }
        return;
      }
      if (event.button === 0 && !this.heldAttack && this.handlers.attack(true, this.nextSweep)) {
        this.heldAttack = this.nextSweep;
        this.guardHeld = false;
      }
      if (event.button === 2 && !this.guardHeld && this.handlers.guard(true)) {
        this.clearWheel();
        this.guardHeld = true;
        this.heldAttack = null;
      }
    }

    mouseUp(event) {
      if (!this.active) return;
      if (event.button === 0 && this.heldAttack) {
        const direction = this.heldAttack;
        this.heldAttack = null;
        if (!this.handlers.flick(direction)) this.handlers.attack(false);
        else if (direction === this.nextSweep) this.nextSweep = direction === 'left' ? 'right' : 'left';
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
      const direction = event.deltaY < 0 ? 'up' : 'down';
      if (this.heldAttack) {
        if (direction !== this.heldAttack && this.handlers.selectCharge(direction)) this.heldAttack = direction;
        return;
      }
      if (this.pendingWheel || !fresh || !this.handlers.attack(true, direction, true)) return;
      this.guardHeld = false;
      const deadline = performance.now() + wheelChargeGrace;
      const timer = window.setTimeout(() => this.finishWheel(), wheelChargeGrace);
      this.pendingWheel = { direction, deadline, timer };
    }
  }

  Warloop.DesktopControls = DesktopControls;
})();
