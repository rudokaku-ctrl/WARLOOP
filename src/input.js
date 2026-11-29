(() => {
  'use strict';

  const { clamp, controls } = Warloop;

  class TouchControls {
    constructor(surface, stick, layout, handlers) {
      this.surface = surface;
      this.stick = stick;
      this.layout = layout;
      this.handlers = handlers;
      this.pointers = new Map();
      this.axes = [0, 0];
      this.enabled = false;
      surface.addEventListener('pointerdown', event => this.down(event));
      // Follow tracked fingers even if the browser releases their pointer capture.
      window.addEventListener('pointermove', event => this.move(event), true);
      window.addEventListener('pointerup', event => this.up(event), true);
      window.addEventListener('pointercancel', event => this.up(event, true), true);
      surface.addEventListener('contextmenu', event => event.preventDefault());
      surface.addEventListener('gesturestart', event => event.preventDefault(), { passive: false });
      const reset = () => {
        this.reset();
        this.layout.cancelDrag();
      };
      for (const type of ['blur', 'pagehide', 'orientationchange']) window.addEventListener(type, reset);
      for (const type of ['visibilitychange', 'freeze', 'fullscreenchange', 'webkitfullscreenchange']) {
        document.addEventListener(type, reset);
      }
      // Mobile browser chrome can resize the viewport without ending a held touch.
      const resize = () => {
        for (const [pointerId, pointer] of this.pointers) {
          if (pointer.role === 'stick') this.clearPointer(pointerId);
        }
        this.layout.cancelDrag();
      };
      window.addEventListener('resize', resize);
      window.visualViewport?.addEventListener('resize', resize);
      screen.orientation?.addEventListener?.('change', reset);
      this.stick.style.setProperty('--dash-angle', `${controls.dash.enterAngle}deg`);
      this.stick.style.setProperty('--dash-start', `${100 * 2 * controls.stickTravel * controls.dash.enterDistance}%`);
    }

    mountStick(pointer, x, y) {
      this.stick.hidden = false;
      const rect = this.layout.area.getBoundingClientRect();
      const half = this.stick.offsetWidth / 2;
      pointer.originX = x;
      pointer.originY = y;
      pointer.travel = Math.max(1, half * 2 * controls.stickTravel);
      const margin = half + 2;
      this.stick.style.left = `${clamp(x - rect.left, margin, rect.width - margin)}px`;
      this.stick.style.top = `${clamp(y - rect.top, margin, rect.height - margin)}px`;
      this.readStick(pointer, x, y);
    }

    down(event) {
      if (!this.enabled || event.pointerType !== 'touch') return;
      const target = event.target;
      if (target.closest('#tools, #lab, .overlay, #rotation, #layoutBar')) return;
      const bounds = this.surface.getBoundingClientRect();
      let role = target.closest('#attack') ? 'attack' : target.closest('#guard') ? 'guard' :
        this.layout.containsMove(event.clientX, event.clientY) ? 'stick' :
          event.clientX - bounds.left >= bounds.width * 0.5 ? 'look' : null;
      if (!role) return;
      if (role !== 'look' && this.handlers.actionLocked?.()) {
        if (role === 'stick') return;
        role = 'look';
      }
      if (role !== 'look' && [...this.pointers.values()].some(pointer => pointer.role === role)) return;
      event.preventDefault();
      const pointer = { role, x: event.clientX, y: event.clientY };
      this.pointers.set(event.pointerId, pointer);
      this.surface.setPointerCapture(event.pointerId);
      if (role === 'stick') this.mountStick(pointer, event.clientX, event.clientY);
      if (role === 'attack' || role === 'guard') {
        if (!this.handlers[role](true, false)) {
          pointer.role = 'look';
          return;
        }
        // A canceled action's finger can still steer, but its release cannot end the new action.
        const replaced = role === 'attack' ? 'guard' : 'attack';
        for (const contact of this.pointers.values()) {
          if (contact.role === replaced) contact.role = 'look';
        }
      }
    }

    readStick(pointer, clientX, clientY) {
      const x = (clientX - pointer.originX) / pointer.travel;
      const y = (clientY - pointer.originY) / pointer.travel;
      const length = Math.hypot(x, y);
      const deadZone = controls.stickDeadZone;
      const magnitude = clamp((length - deadZone) / (1 - deadZone), 0, 1);
      this.axes = length ? [x / length * magnitude, -y / length * magnitude] : [0, 0];
      this.stick.style.setProperty('--sx', `${pointer.travel * this.axes[0]}px`);
      this.stick.style.setProperty('--sy', `${-pointer.travel * this.axes[1]}px`);
    }

    move(event) {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      if (pointer.role === 'stick') this.readStick(pointer, event.clientX, event.clientY);
      else this.handlers.look(event.clientX - pointer.x, event.clientY - pointer.y);
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    }

    up(event, interrupted = false) {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      this.pointers.delete(event.pointerId);
      if (pointer.role === 'stick') {
        this.axes = [0, 0];
        this.stick.hidden = true;
        this.handlers.stopMoving();
      }
      if (pointer.role === 'attack' || pointer.role === 'guard') this.handlers[pointer.role](false, interrupted);
    }

    reset() {
      for (const pointerId of this.pointers.keys()) this.clearPointer(pointerId);
    }

    interruptActions() {
      for (const [pointerId, pointer] of this.pointers) {
        if (pointer.role === 'stick') this.clearPointer(pointerId);
        if (pointer.role === 'attack' || pointer.role === 'guard') pointer.role = 'look';
      }
    }

    clearPointer(pointerId) {
      this.up({ pointerId }, true);
      if (this.surface.hasPointerCapture(pointerId)) this.surface.releasePointerCapture(pointerId);
    }
  }

  Warloop.TouchControls = TouchControls;
})();
