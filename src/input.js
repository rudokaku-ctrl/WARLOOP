(() => {
  'use strict';

  const { clamp, controls } = Warloop;

  // Only guard touches can steer after their action ends.
  function finishAction(pointer) {
    pointer.role = pointer.role === 'attack' ? 'inactive' : 'look';
  }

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
      const attack = target.closest('#attack');
      const guard = target.closest('#guard');
      let role = attack ? 'attack' : guard ? 'guard' :
        this.layout.containsMove(event.clientX, event.clientY) ? 'stick' :
          event.clientX - bounds.left >= bounds.width * 0.5 ? 'look' : null;
      if (!role) return;
      if (role !== 'look' && this.handlers.actionLocked?.()) {
        if (role !== 'guard') return;
        role = 'look';
      }
      if (role !== 'look' && [...this.pointers.values()].some(pointer => pointer.role === role)) return;
      event.preventDefault();
      const pointer = { role, x: event.clientX, y: event.clientY };
      if (role === 'attack' || role === 'guard') {
        const { fraction, minDistance, maxDistance } = role === 'attack' ? controls.flick : controls.dodgeFlick;
        pointer.originX = pointer.x;
        pointer.originY = pointer.y;
        pointer.threshold = clamp((attack ?? guard).clientWidth * fraction, minDistance, maxDistance);
        if (role === 'guard') pointer.guardStarted = pointer.lastSample = event.timeStamp / 1000;
      }
      this.pointers.set(event.pointerId, pointer);
      this.surface.setPointerCapture(event.pointerId);
      if (role === 'stick') this.mountStick(pointer, event.clientX, event.clientY);
      if (role === 'attack' || role === 'guard') {
        if (!this.handlers[role](true, false)) {
          finishAction(pointer);
          return;
        }
        // The old finger's release must not end the new action.
        const replaced = role === 'attack' ? 'guard' : 'attack';
        for (const contact of this.pointers.values()) {
          if (contact.role === replaced) finishAction(contact);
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
      else if (pointer.role === 'attack') this.tryFlick(pointer, event);
      else if (pointer.role === 'guard') this.readGuard(pointer, event);
      else if (pointer.role === 'look') {
        this.handlers.look(event.clientX - pointer.x, event.clientY - pointer.y);
      }
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    }

    tryFlick(pointer, event) {
      const dx = event.clientX - pointer.originX;
      const dy = event.clientY - pointer.originY;
      if (!(Math.hypot(dx, dy) >= pointer.threshold)) return;
      const direction = Math.abs(dy) * controls.flick.verticalBias > Math.abs(dx)
        ? (dy < 0 ? 'up' : 'down') : (dx < 0 ? 'left' : 'right');
      if (this.handlers.flick(direction)) finishAction(pointer);
    }

    readGuard(pointer, event) {
      const state = this.handlers.guardState();
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      const { maxTime, minSpeed, sampleTimeLimit } = controls.dodgeFlick;
      const time = event.timeStamp / 1000;
      // A pause while holding guard is not part of the speed of the next swipe.
      const sampleTime = clamp(time - pointer.lastSample, 0.001, sampleTimeLimit);
      pointer.lastSample = time;
      if (state === 'guardSetup') {
        const x = event.clientX - pointer.originX;
        const y = pointer.originY - event.clientY;
        if (time - pointer.guardStarted <= maxTime && Math.hypot(x, y) >= pointer.threshold &&
            this.handlers.dodge([x, y])) pointer.role = 'inactive';
        return;
      }
      const fast = state === 'guard' && Math.hypot(dx, dy) >= minSpeed * sampleTime;

      // Hold the recent fast motion until it becomes a dodge or can be used for looking.
      const pending = pointer.guardStroke;
      if (pending && (!fast || time - pending.start > maxTime)) {
        this.handlers.look(pending.x, pending.y);
        pointer.guardStroke = null;
      }
      if (!fast) {
        this.handlers.look(dx, dy);
        return;
      }
      const stroke = pointer.guardStroke ?? { x: 0, y: 0, start: time - sampleTime };
      stroke.x += dx;
      stroke.y += dy;
      if (Math.hypot(stroke.x, stroke.y) < pointer.threshold) {
        if (pointer.guardStroke) return;
        pointer.guardStroke = stroke;
        window.setTimeout(() => {
          if (pointer.role !== 'guard' || pointer.guardStroke !== stroke) return;
          this.handlers.look(stroke.x, stroke.y);
          pointer.guardStroke = null;
        }, maxTime * 1000);
        return;
      }
      if (this.handlers.dodge([stroke.x, -stroke.y])) pointer.role = 'inactive';
      else this.handlers.look(stroke.x, stroke.y);
      pointer.guardStroke = null;
    }

    up(event, interrupted = false) {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      if (pointer.role === 'attack' && !interrupted) this.tryFlick(pointer, event);
      if (pointer.role === 'guard' && !interrupted) this.readGuard(pointer, event);
      pointer.guardStroke = null;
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
        if (pointer.role === 'attack' || pointer.role === 'guard') finishAction(pointer);
      }
    }

    clearPointer(pointerId) {
      this.up({ pointerId }, true);
      if (this.surface.hasPointerCapture(pointerId)) this.surface.releasePointerCapture(pointerId);
    }
  }

  Warloop.TouchControls = TouchControls;
})();
