(() => {
  'use strict';

  const { rules, spells, clamp, smooth, V, rotate, place, localize } = Warloop;
  const rest = { right: [.36, 1.26, -.48], left: [-.37, 1.23, -.43], aim: 0, strength: 0 };
  const spellPitch = actor => actor.pitch ?? 0;
  const aimDirection = actor => rotate([0, Math.sin(spellPitch(actor)), -Math.cos(spellPitch(actor))], actor.yaw);
  const aimOrigin = actor => place([0, 1.56, 0], actor);
  const combatAim = actor => V.add(aimOrigin(actor), V.scale(aimDirection(actor), 1.86));

  function blendPose(from, to, weight) {
    return { right: V.lerp(from.right, to.right, weight), left: V.lerp(from.left, to.left, weight),
      aim: from.aim + (to.aim - from.aim) * weight, strength: from.strength + (to.strength - from.strength) * weight };
  }

  function castingPose(actor, releasing) {
    const { gather, release, windup, recovery } = spells[actor.spell];
    const duration = releasing ? recovery : windup;
    const progress = clamp(actor.elapsed / duration, 0, 1);
    const ready = { right: gather[0], left: gather[1], aim: .65, strength: .75 };
    const reach = { right: release[0], left: release[1], aim: .80, strength: 1 };
    if (releasing) return blendPose(reach, rest, smooth(progress));
    return progress < .68 ? blendPose(rest, ready, smooth(progress / .68))
      : blendPose(ready, reach, smooth((progress - .68) / .32));
  }

  function pose(actor) {
    if (actor.casting) return castingPose(actor, actor.state === 'release');
    const progress = actor.duration ? clamp(actor.elapsed / actor.duration, 0, 1) : 1;
    if ((actor.state === 'swing' || actor.state === 'recover') && actor.action) {
      const action = actor.action.ability.id;
      const aim = action === 'arrow' || action === 'orb' || action === 'pillars' || action === 'fan';
      if (aim) {
        const draw = action === 'arrow' ? { ...rest, right: [.28,1.67,.07], left: [-.25,1.60,-.82], strength: .88 }
          : { ...rest, right: [.44,1.71,-.42], left: [-.30,1.34,-.50], strength: .8 };
        const shoot = { ...draw, right: action === 'arrow' ? [.54,1.68,.21] : [.30,1.59,-.79], strength: 1 };
        return actor.state === 'recover' ? blendPose(shoot,rest,smooth(progress)) : blendPose(rest,draw,smooth(progress));
      }
      const draw = { ...rest, right: [.63, 1.63, .12], left: [-.49, 1.16, -.32], strength: .7 };
      const swing = { ...rest, right: [-.32, 1.29, -.66], left: [-.42, 1.17, -.33], strength: 1 };
      if (actor.state === 'recover') return blendPose(swing, rest, smooth(progress));
      return progress < .7 ? blendPose(rest, draw, smooth(progress / .7))
        : blendPose(draw, swing, smooth((progress - .7) / .3));
    }
    if (actor.staggered || actor.state === 'dead' || actor.dodging) {
      const fold = Math.sin(Math.PI * progress);
      const target = { ...rest, right: [.52, 1.14 - .12 * fold, -.25], left: [-.52, 1.13 - .08 * fold, -.28] };
      const flinch = blendPose(rest, target, fold);
      return blendPose(actor.transitionPose, flinch, smooth(clamp(progress * 3.5, 0, 1)));
    }
    return rest;
  }

  function equipmentFrame(actor, animation = pose(actor)) {
    const angle = clamp(spellPitch(actor), -.66, .66) * animation.aim;
    const c = Math.cos(angle), s = Math.sin(angle);
    const tilt = ([x, y, z]) => [x, 1.5 + (y - 1.5) * c - z * s, (y - 1.5) * s + z * c];
    return { tilt, toWorld: point => place(tilt(point), actor) };
  }

  function spellHands(actor, animation = pose(actor)) {
    const frame = equipmentFrame(actor, animation);
    return [frame.toWorld(animation.right), frame.toWorld(animation.left)];
  }

  function hitBox(actor, volume, frame) {
    return {
      ...volume,
      toWorld: frame?.toWorld ?? (point => place(point, actor)),
      toLocal: frame?.toLocal ?? (point => localize(point, actor)),
    };
  }

  function segmentBox(a, b, center, half, radius = 0) {
    let enter = 0, leave = 1;
    for (let axis = 0; axis < 3; axis++) {
      const min = center[axis] - half[axis] - radius;
      const max = center[axis] + half[axis] + radius;
      const delta = b[axis] - a[axis];
      if (Math.abs(delta) < 0.000001) {
        if (a[axis] < min || a[axis] > max) return false;
        continue;
      }
      const t1 = (min - a[axis]) / delta;
      const t2 = (max - a[axis]) / delta;
      enter = Math.max(enter, Math.min(t1, t2));
      leave = Math.min(leave, Math.max(t1, t2));
      if (enter > leave) return false;
    }
    return true;
  }

  function capsuleContact({ a, b, radius }, box) {
    const { center, half, toLocal } = box;
    const start = V.sub(toLocal(a), center), end = V.sub(toLocal(b), center);
    if (!segmentBox(start, end, [0, 0, 0], half, radius)) return null;

    // Between crossings of the box faces, squared distance to the box is quadratic.
    const delta = V.sub(end, start);
    const breaks = [0, 1];
    for (let axis = 0; axis < 3; axis++) {
      if (!delta[axis]) continue;
      for (const face of [-half[axis], half[axis]]) {
        const t = (face - start[axis]) / delta[axis];
        if (t > 0 && t < 1) breaks.push(t);
      }
    }
    breaks.sort((x, y) => x - y);
    let nearest = null, minDistance = Infinity;
    for (let i = 1; i < breaks.length; i++) {
      const low = breaks[i - 1], high = breaks[i], mid = (low + high) / 2;
      let slope = 0, offset = 0;
      for (let axis = 0; axis < 3; axis++) {
        const value = start[axis] + delta[axis] * mid;
        const nearest = clamp(value, -half[axis], half[axis]);
        if (nearest === value) continue;
        slope += delta[axis] ** 2;
        offset += delta[axis] * (start[axis] - nearest);
      }
      const t = slope ? clamp(-offset / slope, low, high) : mid;
      const axisPoint = V.add(start, V.scale(delta, t));
      const surface = axisPoint.map((n, axis) => clamp(n, -half[axis], half[axis]));
      const outward = V.sub(axisPoint, surface);
      const distance = V.dot(outward, outward);
      if (distance < minDistance) {
        minDistance = distance;
        nearest = { surface, outward, t };
      }
    }
    if (minDistance > radius ** 2 + 1e-10) return null;
    const { surface, outward, t } = nearest;
    if (minDistance < 1e-10) {
      const distances = half.map((n, axis) => n - Math.abs(surface[axis]));
      const face = distances.indexOf(Math.min(...distances));
      outward[face] = Math.sign(surface[face]) || 1;
      surface[face] = half[face] * outward[face];
    }
    const point = box.toWorld(V.add(center, surface));
    const normal = V.unit(V.sub(box.toWorld(V.add(V.add(center, surface), outward)), point));
    return { point, normal, ratio: t };
  }

  const lerpCapsule = (from, to, t) => ({ a: V.lerp(from.a, to.a, t), b: V.lerp(from.b, to.b, t), radius: to.radius });

  function firstContact(samples, shape) {
    const query = shape.contact ? capsule => shape.contact(capsule) : capsule => capsuleContact(capsule, shape);
    for (let i = 0; i < samples.length; i++) {
      const hit = query(samples[i]);
      if (!hit) continue;
      if (!i) return { ...hit, capsule: samples[0], order: 0 };
      let low = 0, high = 1, contact = hit;
      for (let j = 0; j < 7; j++) {
        const middle = (low + high) / 2;
        const earlier = query(lerpCapsule(samples[i - 1], samples[i], middle));
        if (!earlier) low = middle;
        else {
          high = middle;
          contact = earlier;
        }
      }
      return { ...contact, capsule: lerpCapsule(samples[i - 1], samples[i], high), order: i - 1 + high };
    }
    return null;
  }

  class Fighter {
    constructor(id, motion, kind = null, stats = null) {
      this.id = id;
      this.motion = motion;
      this.kind = kind;
      this.stats = stats;
      this.position = [0, 0, 3.5];
      this.yaw = 0;
      this.pitch = -.055;
      this.maxHp = stats?.hp ?? rules.maxHp;
      this.hp = this.maxHp;
      this.stamina = rules.maxStamina;
      this.cooldowns = Object.fromEntries(Object.keys(spells).map(spell => [spell, 0]));
      this.chilledUntil = 0;
      this.enter('idle');
    }

    enter(state, duration = 0) {
      this.transitionPose = state === 'dodge' || state === 'hitStagger' || state === 'dead' ? pose(this) : rest;
      this.state = state;
      this.duration = duration;
      this.elapsed = 0;
      this.retreatDirection = this.staggered ? rotate([0, 0, 1], this.yaw) : null;
      if (!this.casting) {
        this.spell = null;
        this.target = null;
        this.castPoint = null;
        this.castView = null;
      }
    }

    get casting() { return this.state === 'casting' || this.state === 'release'; }
    get staggered() { return this.state === 'hitStagger'; }
    get dodging() { return this.state === 'dodge'; }
    get slow() { return this.state !== 'idle'; }
    get staggerProgress() { return this.staggered ? clamp(this.elapsed / this.duration, 0, 1) : 0; }
    get dodgeWeight() {
      if (!this.dodging) return 0;
      const peak = rules.dodge.travel * .42;
      return smooth(clamp(this.elapsed / peak, 0, 1)) *
        (1 - smooth(clamp((this.elapsed - peak) / (this.duration - peak), 0, 1)));
    }

    dodge([x, y], yaw = this.yaw) {
      if (this.state !== 'idle' || !this.motion.grounded || !Number.isFinite(x) || !Number.isFinite(y) || (!x && !y)) return false;
      this.enter('dodge', rules.dodge.travel + rules.dodge.recovery);
      this.dodgeDirection = rotate(V.unit([x, 0, -y]), yaw);
      return true;
    }

    dodgeStep(dt) {
      if (!this.dodging) return null;
      const { distance, travel } = rules.dodge;
      const start = smooth(clamp(this.elapsed / travel, 0, 1));
      const end = smooth(clamp((this.elapsed + dt) / travel, 0, 1));
      return [this.dodgeDirection[0] * distance * (end - start), this.dodgeDirection[2] * distance * (end - start)];
    }

    retreatStep(dt) {
      if (!this.staggered) return null;
      const start = this.staggerProgress;
      const end = clamp((this.elapsed + dt) / this.duration, 0, 1);
      const step = rules.hitRetreat * (smooth(end) - smooth(start));
      return [this.retreatDirection[0] * step, this.retreatDirection[2] * step];
    }

    receiveDamage(amount, stagger) {
      if (this.id === 0) {
        this.hp = Math.max(1, this.hp - amount);
        return;
      }
      this.hp = Math.max(0, this.hp - amount);
      if (!this.hp) this.enter('dead', .72);
      else if (stagger && (this.stats?.tier ?? 0) < 4) this.enter('hitStagger', rules.hitStagger);
    }

    tick(dt) {
      this.elapsed += dt;
      this.stamina = Math.min(rules.maxStamina, this.stamina + rules.staminaRegen * dt);
      for (const id of Object.keys(this.cooldowns)) this.cooldowns[id] = Math.max(0, this.cooldowns[id] - dt);
      if ((this.state === 'release' || this.staggered || this.dodging) && this.elapsed >= this.duration) this.enter('idle');
    }
  }

  Object.assign(Warloop, { Fighter, pose, equipmentFrame, spellHands, combatAim, aimDirection, aimOrigin, hitBox, firstContact });
})();
