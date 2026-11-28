(() => {
  'use strict';

  const { clamp, controls } = Warloop;
  const storageKey = 'warloop.controls.v1';
  const names = ['attack', 'guard', 'move'];
  const validPoint = point => Array.isArray(point) && point.length === 2 &&
    point.every(n => Number.isFinite(n) && n >= 0 && n <= 1);
  const load = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      return Object.fromEntries(names.filter(name => validPoint(saved?.[name])).map(name => [name, saved[name]]));
    } catch {
      return {};
    }
  };

  class ControlLayout {
    constructor(area, elements, bar) {
      this.area = area;
      this.elements = elements;
      this.bar = bar;
      this.saved = load();
      this.draft = null;
      this.drag = null;
      area.style.setProperty('--action-scale', controls.actionScale);
      area.addEventListener('pointerdown', event => this.down(event));
      area.addEventListener('pointermove', event => this.move(event));
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        area.addEventListener(type, event => {
          if (event.pointerId === this.drag?.id) this.cancelDrag();
        });
      }
      document.getElementById('resetLayout').addEventListener('click', () => {
        this.cancelDrag();
        this.draft = {};
        this.render();
      });
      const observer = new ResizeObserver(() => {
        this.cancelDrag();
        this.render();
      });
      observer.observe(area);
      this.render();
    }

    get editing() { return this.draft !== null; }

    open() {
      this.draft = { ...this.saved };
      this.bar.hidden = false;
      this.elements.move.hidden = false;
      this.area.classList.add('editing');
      this.render();
    }

    close(save) {
      this.cancelDrag();
      let persisted = true;
      if (save) {
        this.saved = this.draft;
        try {
          localStorage.setItem(storageKey, JSON.stringify(this.saved));
        } catch {
          persisted = false;
        }
      }
      this.draft = null;
      this.bar.hidden = true;
      this.elements.move.hidden = true;
      this.area.classList.remove('editing');
      this.render();
      return persisted;
    }

    containsMove(x, y) {
      const rect = this.area.getBoundingClientRect();
      const [left, top] = this.positions.move;
      const [width, height] = this.sizes.move;
      return x >= rect.left + left && x < rect.left + left + width &&
        y >= rect.top + top && y < rect.top + top + height;
    }

    render() {
      const { width, height } = this.area.getBoundingClientRect();
      const { attack, guard, move } = this.elements;
      const edge = 7;
      const attackSize = attack.offsetWidth, guardSize = guard.offsetWidth;
      this.sizes = {
        attack: [attackSize, attackSize],
        guard: [guardSize, guardSize],
        move: [width * controls.moveZone.width, height * controls.moveZone.height],
      };
      this.limits = Object.fromEntries(names.map(name => {
        const [w, h] = this.sizes[name], margin = name === 'move' ? 0 : edge;
        return [name, [margin, margin, Math.max(margin, width - w - margin), Math.max(margin, height - h - margin)]];
      }));
      const [right, bottom] = this.limits.attack.slice(2);
      const [offsetX, offsetY] = controls.attackOffset;
      const defaults = {
        attack: [right - offsetX, bottom - offsetY],
        guard: [right - offsetX - guardSize - controls.actionGap, bottom - offsetY - guardSize * controls.guardLift],
        move: this.fromRatio('move', controls.moveZone.initial),
      };
      const positions = this.draft ?? this.saved;
      this.positions = Object.fromEntries(names.map(name =>
        [name, positions[name] ? this.fromRatio(name, positions[name]) : this.constrain(name, defaults[name])]));
      this.separateButtons();
      for (const name of names) {
        const [x, y] = this.positions[name];
        const element = this.elements[name];
        element.style.left = `${x}px`;
        element.style.top = `${y}px`;
      }
      move.style.width = `${this.sizes.move[0]}px`;
      move.style.height = `${this.sizes.move[1]}px`;
    }

    constrain(name, [x, y]) {
      const [left, top, right, bottom] = this.limits[name];
      return [clamp(x, left, right), clamp(y, top, bottom)];
    }

    fromRatio(name, [x, y]) {
      const [left, top, right, bottom] = this.limits[name];
      return [left + x * (right - left), top + y * (bottom - top)];
    }

    toRatio(name, [x, y]) {
      const [left, top, right, bottom] = this.limits[name];
      return [(x - left) / (right - left || 1), (y - top) / (bottom - top || 1)];
    }

    center(name, [x, y]) {
      const radius = this.sizes[name][0] / 2;
      return [x + radius, y + radius];
    }

    get clearance() {
      return (this.sizes.attack[0] + this.sizes.guard[0]) / 2 + controls.actionGap;
    }

    buttonsOverlap(attack, guard) {
      const [ax, ay] = this.center('attack', attack);
      const [gx, gy] = this.center('guard', guard);
      return Math.hypot(gx - ax, gy - ay) < this.clearance - 0.01;
    }

    separateButtons() {
      const { attack, guard } = this.positions;
      if (!this.buttonsOverlap(attack, guard)) return;
      const [ax, ay] = this.center('attack', attack);
      const radius = this.sizes.guard[0] / 2;
      const clearance = this.clearance;
      const candidates = [
        [ax - clearance - radius, guard[1]], [ax + clearance - radius, guard[1]],
        [guard[0], ay - clearance - radius], [guard[0], ay + clearance - radius],
      ].map(point => this.constrain('guard', point)).filter(point => !this.buttonsOverlap(attack, point));
      candidates.sort((a, b) => Math.hypot(a[0] - guard[0], a[1] - guard[1]) -
        Math.hypot(b[0] - guard[0], b[1] - guard[1]));
      if (candidates.length) this.positions.guard = candidates[0];
    }

    down(event) {
      const control = event.target.closest('[data-control]');
      if (!this.editing || this.drag || !control || event.button !== 0) return;
      event.preventDefault();
      const name = control.dataset.control;
      const [x, y] = this.positions[name];
      this.drag = { id: event.pointerId, name, x: x - event.clientX, y: y - event.clientY };
      this.area.setPointerCapture(event.pointerId);
    }

    move(event) {
      if (event.pointerId !== this.drag?.id) return;
      const { name, x, y } = this.drag;
      const position = this.constrain(name, [event.clientX + x, event.clientY + y]);
      const { attack, guard } = this.positions;
      if ((name === 'attack' && this.buttonsOverlap(position, guard)) ||
          (name === 'guard' && this.buttonsOverlap(attack, position))) return;
      // Commit both visible positions after a resize has separated the saved pair.
      if (name !== 'move') {
        this.draft.attack = this.toRatio('attack', attack);
        this.draft.guard = this.toRatio('guard', guard);
      }
      this.draft[name] = this.toRatio(name, position);
      this.render();
    }

    cancelDrag() {
      if (!this.drag) return;
      const { id } = this.drag;
      this.drag = null;
      if (this.area.hasPointerCapture(id)) this.area.releasePointerCapture(id);
    }
  }

  Warloop.ControlLayout = ControlLayout;
})();
