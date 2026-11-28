(() => {
  'use strict';

  const { clamp } = Warloop;

  class TouchControls {
    constructor(surface, stick, handlers) {
      this.surface = surface;
      this.stick = stick;
      this.handlers = handlers;
      this.pointers = new Map();
      this.axes = [0, 0];
      this.enabled = false;
      surface.addEventListener('pointerdown', event => this.down(event));
      surface.addEventListener('pointermove', event => this.move(event));
      surface.addEventListener('pointerup', event => this.up(event));
      surface.addEventListener('pointercancel', event => this.up(event, true));
      surface.addEventListener('lostpointercapture', event => this.up(event, true));
      surface.addEventListener('contextmenu', event => event.preventDefault());
      window.addEventListener('blur', () => this.reset());
      window.addEventListener('resize', () => this.reset());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.reset();
      });
    }

    down(event) {
      if (!this.enabled || event.pointerType !== 'touch') return;
      const target = event.target;
      if (target.closest('#tools, #lab, .overlay, #rotation')) return;
      const bounds = this.surface.getBoundingClientRect();
      const role = target.closest('#attack') ? 'attack' : target.closest('#guard') ? 'guard' :
        event.clientX - bounds.left >= bounds.width * 0.5 ? 'look' : 'stick';
      if (role !== 'look' && [...this.pointers.values()].some(pointer => pointer.role === role)) return;
      if (role === 'stick') {
        const stickBounds = this.stick.getBoundingClientRect();
        const dx = event.clientX - stickBounds.left - stickBounds.width / 2;
        const dy = event.clientY - stickBounds.top - stickBounds.height / 2;
        if (Math.hypot(dx, dy) > stickBounds.width * 0.64) return;
      }
      event.preventDefault();
      const pointer = { role, x: event.clientX, y: event.clientY };
      this.pointers.set(event.pointerId, pointer);
      this.surface.setPointerCapture(event.pointerId);
      if (role === 'stick') this.readStick(event);
      if (role === 'attack' || role === 'guard') this.handlers[role](true, false);
    }

    readStick(event) {
      const bounds = this.stick.getBoundingClientRect();
      const radius = bounds.width * 0.36;
      const x = (event.clientX - bounds.left - bounds.width / 2) / radius;
      const y = (event.clientY - bounds.top - bounds.height / 2) / radius;
      const length = Math.hypot(x, y);
      const magnitude = clamp((length - 0.12) / 0.88, 0, 1);
      this.axes = length ? [x / length * magnitude, -y / length * magnitude] : [0, 0];
      this.stick.style.setProperty('--sx', `${radius * this.axes[0]}px`);
      this.stick.style.setProperty('--sy', `${-radius * this.axes[1]}px`);
      this.stick.classList.add('held');
    }

    move(event) {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      if (pointer.role === 'stick') this.readStick(event);
      else this.handlers.look(event.clientX - pointer.x, event.clientY - pointer.y);
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    }

    up(event, cancelled = false) {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      this.pointers.delete(event.pointerId);
      if (pointer.role === 'stick') {
        this.axes = [0, 0];
        this.stick.style.setProperty('--sx', '0px');
        this.stick.style.setProperty('--sy', '0px');
        this.stick.classList.remove('held');
      }
      if (pointer.role === 'attack' || pointer.role === 'guard') this.handlers[pointer.role](false, cancelled);
    }

    reset() {
      for (const pointerId of this.pointers.keys()) {
        this.up({ pointerId }, true);
        if (this.surface.hasPointerCapture(pointerId)) this.surface.releasePointerCapture(pointerId);
      }
    }
  }

  Warloop.TouchControls = TouchControls;
})();
