(() => {
  'use strict';

  const { rules, clamp, mix, smooth, V, rotate, place, localize } = Warloop;
  const idleHand = [0.46, 1.22, -0.47];
  const idleBlade = V.unit([0.25, 0.83, -0.49]);
  const idleShield = [-0.57, 1.16, -0.43];
  const idlePose = { hand: idleHand, blade: idleBlade, shield: idleShield, shieldTurn: -0.38, guard: 0, aim: 0 };
  const shieldGuardPose = {
    hand: [0.51, 1.43, -0.41], blade: V.unit([0.33, 0.93, -0.11]),
    shield: [-0.13, 1.36, -0.63], shieldTurn: 0, guard: 1, aim: 1,
  };
  const swordGuardPose = { ...shieldGuardPose, hand: [-0.43, 1.44, -0.59], blade: V.unit([0.99, 0.10, 0]) };
  const attackStates = ['charging', 'windup', 'active', 'recovery'];
  const blendStates = ['guardSetup', 'guardRecovery', 'cancelToAttack', 'attackAbort'];
  const chargeBlendTime = 0.17;
  const chargeProfiles = {
    left: { hand: [0.68, 1.47, -0.30], blade: [0.48, 0.52, -0.71], coil: 0.38 },
    right: { hand: [-0.34, 1.51, -0.59], blade: [-0.64, 0.48, -0.59], coil: -0.46,
      shield: [-0.77, 1.03, -0.30] },
    up: { hand: [0.33, 1.33, -0.33], blade: [0.04, 0.22, -0.98], coil: 0.17 },
    down: { hand: [0.34, 1.78, -0.25], blade: [0.08, 0.93, 0.33], coil: 0.06 },
  };
  const chargePoses = Object.fromEntries(Object.entries(chargeProfiles).map(([direction, profile]) => [
    direction, [0.42, 0.73, 1].map((amount, level) => ({
      ...idlePose, aim: 1, brace: [0.30, 0.65, 1][level], coil: profile.coil * amount,
      hand: V.lerp(idleHand, profile.hand, amount),
      blade: V.unit(V.lerp(idleBlade, profile.blade, amount)),
      shield: V.lerp(idleShield, profile.shield ?? [-0.49, 1.26, -0.49], amount),
      shieldTurn: mix(idlePose.shieldTurn, -0.23, amount),
    })),
  ]));

  function blendPose(from, to, t) {
    return {
      hand: V.lerp(from.hand, to.hand, t),
      blade: V.unit(V.lerp(from.blade, to.blade, t)),
      shield: V.lerp(from.shield, to.shield, t),
      shieldTurn: mix(from.shieldTurn, to.shieldTurn, t),
      guard: mix(from.guard, to.guard, t),
      aim: mix(from.aim, to.aim, t),
      brace: mix(from.brace ?? 0, to.brace ?? 0, t),
      coil: mix(from.coil ?? 0, to.coil ?? 0, t),
    };
  }

  function clipPose(weapon, direction, progress) {
    const frames = weapon.motion[direction];
    const end = frames.findIndex(frame => progress <= frame.at);
    const to = frames[Math.max(1, end)];
    const from = frames[Math.max(0, end - 1)];
    const weight = smooth(clamp((progress - from.at) / (to.at - from.at), 0, 1));
    return {
      hand: V.lerp(from.hand, to.hand, weight),
      blade: V.unit(V.lerp(from.blade, to.blade, weight)),
    };
  }

  function chargeProgress(held) {
    return 0.16 * smooth(clamp(held / 0.24, 0, 1));
  }

  function combatAim(actor) {
    const pitch = actor.pitch ?? 0;
    const distance = 1.86;
    return place([0, 1.56 + Math.sin(pitch) * distance, -Math.cos(pitch) * distance], actor);
  }

  function aimedStrike(actor, direction, progress, animation) {
    if (direction !== 'up' && direction !== 'down') return animation;
    const thrust = direction === 'up';
    const weight = thrust
      ? smooth(clamp((progress - 0.24) / 0.16, 0, 1)) * (1 - smooth(clamp((progress - 0.75) / 0.20, 0, 1)))
      : smooth(clamp((progress - 0.40) / 0.20, 0, 1)) * (1 - smooth(clamp((progress - 0.60) / 0.23, 0, 1)));
    if (!weight) return animation;

    const { weapon } = actor;
    const aim = equipmentFrame(actor, animation).toLocal(combatAim(actor));
    const strike = clipPose(weapon, direction, thrust ? 0.63 : 0.60);
    const axis = V.unit(V.sub(aim, strike.hand));
    const alignedHand = V.sub(aim, V.scale(axis, weapon.bladeLength));
    // Move the thrust along its blade axis. Offset the overhead arc at the frame that crosses the aim.
    const hand = thrust ? V.add(alignedHand, V.scale(axis, strike.hand[2] - animation.hand[2]))
      : V.add(animation.hand, V.sub(alignedHand, strike.hand));
    const blade = thrust ? axis : V.add(animation.blade, V.sub(axis, strike.blade));
    return { ...animation, hand: V.lerp(animation.hand, hand, weight),
      blade: V.unit(V.lerp(animation.blade, blade, weight)) };
  }

  function attackPose(actor, direction, progress) {
    const animation = { ...idlePose, ...clipPose(actor.weapon, direction, clamp(progress, 0, 0.40)),
      aim: smooth(clamp(progress / 0.16, 0, 1)) };
    return aimedStrike(actor, direction, progress, animation);
  }

  function chargePose(fighter, held) {
    const { weapon, stamina, chargeDirection } = fighter;
    const frames = chargePoses[chargeDirection];
    let ready = blendPose(idlePose, frames[0], smooth(clamp(held / 0.16, 0, 1)));
    for (let level = 1; level < frames.length; level++) {
      const threshold = weapon.chargeAt[level];
      const lead = level === 1 ? 0.12 : 0.21;
      const approach = smooth(clamp((held - threshold + lead) / lead, 0, 1));
      const available = smooth(clamp((stamina - weapon.attackCost[level] + 0.6) / 1.2, 0, 1));
      ready = blendPose(ready, frames[level], approach * available);
    }
    return ready;
  }

  function visualChargeTime({ chargeStart }, elapsed) {
    // Keep the ready pose reached during the wheel grace period while actual charging catches up.
    return chargeStart === null ? elapsed : Math.max(chargeStart, elapsed - chargeStart);
  }

  function blendChargeChange({ chargeChange }, target) {
    return chargeChange ? blendPose(chargeChange.from, target, smooth(chargeChange.elapsed / chargeBlendTime)) : target;
  }

  function pose(fighter, visual = false) {
    const { state, elapsed, weapon, attackDirection } = fighter;
    const transition = visual ? fighter.visualTransition : fighter.transitionPose;
    if (state === 'charging' || state === 'windup') {
      const held = state === 'charging' ? elapsed : fighter.releaseHold;
      const start = chargeProgress(held);
      const ready = attackPose(fighter, 'left', start);
      if (state === 'charging') {
        return visual ? blendChargeChange(fighter, chargePose(fighter, visualChargeTime(fighter, held))) : ready;
      }
      const phase = clamp(elapsed / weapon.windup, 0, 1);
      const selected = attackPose(fighter, attackDirection, mix(start, 0.40, phase));
      const windup = attackDirection === 'left' ? selected : blendPose(ready, selected, smooth(clamp(phase * 2.5, 0, 1)));
      const blend = smooth(clamp(phase / 0.55, 0, 1));
      // The charge animation blends into the existing blade path before the active window.
      return visual && transition && blend < 1 ? blendPose(transition, windup, blend) : windup;
    }
    if (state === 'active' || state === 'recovery') {
      const progress = state === 'active'
        ? mix(0.40, 0.75, elapsed / weapon.active)
        : mix(0.75, 1, elapsed / weapon.recovery);
      const shield = attackDirection === 'right' ? V.lerp(idleShield, [-0.70, 0.87, -0.07], Math.sin(progress * Math.PI)) : idleShield;
      const animation = { ...idlePose, ...clipPose(weapon, attackDirection, clamp(progress, 0, 1)), shield,
        aim: 1 - smooth(clamp((progress - 0.75) / 0.25, 0, 1)) };
      return aimedStrike(fighter, attackDirection, progress, animation);
    }
    if (state === 'dodge') {
      const [x, , z] = rotate(fighter.dodgeDirection, -fighter.yaw);
      const weight = fighter.dodgeWeight;
      const base = blendPose(transition, idlePose, smooth(clamp(elapsed / 0.15, 0, 1)));
      return {
        ...base,
        hand: V.add(base.hand, V.scale([x * 0.13 + 0.05, -0.21, z * 0.14 + 0.08], weight)),
        blade: V.unit(V.lerp(base.blade, [0.53, 0.57, -0.51], weight * 0.7)),
        shield: V.add(base.shield, V.scale([x * 0.12 - 0.03, -0.15, z * 0.14 + 0.09], weight)),
        shieldTurn: base.shieldTurn + x * weight * 0.22,
      };
    }
    if (state === 'guard') return fighter.shield ? shieldGuardPose : swordGuardPose;
    if (blendStates.includes(state)) {
      const progress = clamp(elapsed / fighter.duration, 0, 1);
      let target = idlePose;
      if (state === 'guardSetup') target = fighter.shield ? shieldGuardPose : swordGuardPose;
      if (state === 'cancelToAttack') {
        const held = fighter.pendingFlick?.held ?? Math.min(elapsed, fighter.duration);
        target = visual ? chargePose(fighter, fighter.pendingFlick?.visualHeld ?? visualChargeTime(fighter, held))
          : attackPose(fighter, 'left', chargeProgress(held));
      }
      let current = blendPose(transition, target, smooth(progress));
      if (state === 'cancelToAttack') {
        const shove = Math.sin(Math.PI * smooth(progress));
        current.hand[2] -= shove * 0.31;
        current.shield[2] -= shove * 0.35;
        if (visual) current = blendChargeChange(fighter, current);
      }
      return current;
    }
    if (state === 'hitStagger') {
      const progress = clamp(elapsed / fighter.duration, 0, 1);
      const flinch = Math.sin(Math.PI * progress);
      const recoil = { ...idlePose, hand: V.lerp(idleHand, [0.79, 0.98, 0.42], flinch),
        shield: V.lerp(idleShield, [-0.78, 0.92, 0.26], flinch) };
      return blendPose(transition, recoil, smooth(clamp(progress * 3, 0, 1)));
    }
    if (state === 'blockStagger') {
      const progress = clamp(elapsed / fighter.duration, 0, 1);
      const { hand, blade, normal, pose: previous } = fighter.rebound;
      const push = rules.reboundDistance * smooth(clamp(progress / 0.34, 0, 1));
      const turn = smooth(clamp((progress - 0.16) / 0.21, 0, 1));
      const pulled = {
        ...previous, aim: 0,
        hand: localize(V.add(hand, V.scale(normal, push)), fighter),
        blade: rotate(V.unit(V.lerp(blade, normal, 0.27 * turn)), -fighter.yaw),
      };
      return blendPose(pulled, idlePose, smooth(clamp((progress - 0.36) / 0.64, 0, 1)));
    }
    if (state === 'dead') return blendPose(transition, idlePose, smooth(clamp(elapsed / 0.35, 0, 1)));
    return idlePose;
  }

  function equipmentFrame(actor, animation = pose(actor)) {
    const angle = clamp(actor.pitch ?? 0, -actor.weapon.aimLimit, actor.weapon.aimLimit) * animation.aim;
    const c = Math.cos(angle), s = Math.sin(angle);
    const pivot = 1.5;
    const pitchPoint = ([x, y, z], sin) => [x, pivot + (y - pivot) * c - z * sin, (y - pivot) * sin + z * c];
    return {
      tilt: point => pitchPoint(point, s),
      toWorld: point => place(pitchPoint(point, s), actor),
      toLocal: point => pitchPoint(localize(point, actor), -s),
    };
  }

  function attackCapsule(fighter) {
    const animation = pose(fighter);
    const { hand, blade } = animation;
    const { toWorld } = equipmentFrame(fighter, animation);
    const { bladeStart, bladeLength, bladeRadius: radius } = fighter.weapon;
    return {
      a: toWorld(V.add(hand, V.scale(blade, bladeStart))),
      b: toWorld(V.add(hand, V.scale(blade, bladeLength))),
      radius,
    };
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
    return { point, normal, bladeRatio: t };
  }

  const touches = (capsule, box) => Boolean(capsuleContact(capsule, box));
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

  function reboundPose(actor, contact) {
    const { a, b } = contact.capsule;
    const blade = V.unit(V.sub(b, a));
    const axisPoint = V.lerp(a, b, contact.bladeRatio);
    const offset = mix(actor.weapon.bladeStart, actor.weapon.bladeLength, contact.bladeRatio);
    const hand = V.sub(axisPoint, V.scale(blade, offset));
    return { hand, blade, normal: contact.normal, pose: pose(actor) };
  }

  class Fighter {
    constructor(equipment, events) {
      this.weapon = equipment.weapon;
      this.shield = equipment.shield && this.weapon.allowsShield;
      this.events = events;
      this.position = [0, 0, 3.5];
      this.yaw = 0;
      this.pitch = -0.055;
      this.hp = rules.maxHp;
      this.stamina = rules.maxStamina;
      this.attackDirection = 'left';
      this.enter('idle');
    }

    enter(state, duration = 0) {
      const blend = blendStates.includes(state) || state === 'dodge' || state === 'hitStagger' || state === 'dead';
      this.visualTransition = blend || state === 'windup' ? pose(this, true) : null;
      this.transitionPose = blend ? pose(this) : null;
      if (state !== 'blockStagger') this.rebound = null;
      if (state !== 'dodge') this.dodgeDirection = null;
      this.guardReleased = false;
      this.pendingFlick = null;
      if (state !== 'charging' && state !== 'cancelToAttack') {
        this.chargeStart = 0;
        this.chargeDirection = 'left';
        this.chargeChange = null;
      }
      this.state = state;
      this.elapsed = 0;
      this.duration = duration;
      this.retreatDirection = this.staggered ? rotate([0, 0, 1], this.yaw) : null;
      if (state === 'idle') {
        this.cancelUsed = false;
        this.didBlock = false;
      }
    }

    get chargeTime() {
      if (this.state === 'charging' || (this.state === 'cancelToAttack' && !this.pendingFlick)) {
        if (this.chargeStart === null) return 0;
        const max = this.weapon.chargeAt.at(-1);
        return this.elapsed >= max + this.chargeStart ? max : this.elapsed - this.chargeStart;
      }
      return null;
    }

    get chargeLevel() {
      const time = this.chargeTime;
      if (time === null) return this.level ?? 0;
      const { attackCost, chargeAt } = this.weapon;
      let level = 0;
      while (level < chargeAt.length - 1 && time >= chargeAt[level + 1] &&
             this.stamina >= attackCost[level + 1]) level++;
      return level;
    }

    get guarding() { return this.state === 'guard'; }
    get preparingGuard() { return this.state === 'guardSetup'; }
    get attacking() { return attackStates.includes(this.state) || this.state === 'cancelToAttack'; }
    get dodging() { return this.state === 'dodge'; }
    get dodgeWeight() {
      if (!this.dodging) return 0;
      const peak = rules.dodge.travel * 0.42;
      return smooth(clamp(this.elapsed / peak, 0, 1)) *
        (1 - smooth(clamp((this.elapsed - peak) / (this.duration - peak), 0, 1)));
    }
    get staggered() { return this.state === 'hitStagger' || this.state === 'blockStagger'; }
    get staggerProgress() { return this.staggered ? clamp(this.elapsed / this.duration, 0, 1) : 0; }
    get slow() { return this.state !== 'idle'; }
    get guardVolume() {
      return hitBox(this, this.weapon.guardVolumes[this.shield ? 'shield' : 'sword'], equipmentFrame(this));
    }

    dodge([x, y], yaw = this.yaw) {
      const canStart = this.state === 'idle' || this.guarding || (this.preparingGuard && !this.cancelUsed);
      if (!canStart || !this.motion?.grounded) return false;
      if (!Number.isFinite(x) || !Number.isFinite(y) || (!x && !y)) return false;
      this.enter('dodge', rules.dodge.travel + rules.dodge.recovery);
      this.dodgeDirection = rotate(V.unit([x, 0, -y]), yaw);
      return true;
    }

    dodgeStep(dt) {
      if (!this.dodging) return null;
      const { distance, travel } = rules.dodge;
      const start = smooth(clamp(this.elapsed / travel, 0, 1));
      const end = smooth(clamp((this.elapsed + dt) / travel, 0, 1));
      const step = distance * (end - start);
      return [this.dodgeDirection[0] * step, this.dodgeDirection[2] * step];
    }

    retreatStep(dt) {
      if (!this.staggered) return null;
      const start = this.staggerProgress;
      const end = clamp((this.elapsed + dt) / this.duration, 0, 1);
      // A smooth change in speed, independent of camera input and simulation tick size.
      const distance = this.state === 'hitStagger' ? rules.hitRetreat : rules.blockRetreat;
      const step = distance * (smooth(end) - smooth(start));
      return [this.retreatDirection[0] * step, this.retreatDirection[2] * step];
    }

    spend(amount) {
      this.stamina = Math.max(0, this.stamina - amount);
    }

    canAfford(amount) {
      if (this.stamina >= amount) return true;
      this.events.notice('スタミナ不足');
      return false;
    }

    beginCharge(held = 0) {
      this.level = 0;
      this.enter('charging');
      this.elapsed = held;
    }

    attackDown(direction = 'left', awaitCharge = false) {
      if (!Object.hasOwn(this.weapon.motion, direction)) return false;
      if (this.state === 'idle' && this.canAfford(this.weapon.attackCost[0])) {
        this.beginCharge();
      } else if (this.guarding || this.preparingGuard ||
                 (this.state === 'guardRecovery' && this.guardReleased && this.elapsed < rules.guardRecovery)) {
        if (!this.cancelInto('cancelToAttack', this.weapon.cancelToAttackTime, this.weapon.attackCost[0])) return false;
      } else return false;
      this.chargeDirection = direction;
      this.chargeStart = awaitCharge ? null : 0;
      return true;
    }

    confirmCharge() {
      if (this.chargeTime === null || this.chargeStart !== null) return false;
      this.chargeStart = this.elapsed;
      return true;
    }

    selectCharge(direction) {
      if (this.chargeTime === null || !Object.hasOwn(this.weapon.motion, direction)) return false;
      if (direction !== this.chargeDirection) {
        this.chargeChange = { from: pose(this, true), elapsed: 0 };
        this.chargeDirection = direction;
      }
      return true;
    }

    attackUp() {
      if (this.chargeTime === null) return;
      if (this.state === 'charging' && !this.cancelUsed && this.elapsed < 0.035) this.enter('idle');
      else this.enter('attackAbort', rules.guardRecovery);
    }

    attackFlick(direction) {
      const held = this.chargeTime;
      if (held === null || !Object.hasOwn(this.weapon.motion, direction) ||
          !this.canAfford(this.weapon.attackCost[0])) return false;
      if (this.state === 'cancelToAttack') {
        this.selectCharge(direction);
        this.pendingFlick = { direction, held, visualHeld: visualChargeTime(this, this.elapsed) };
      } else {
        this.releaseCharge(direction);
      }
      return true;
    }

    releaseCharge(direction) {
      this.attackDirection = direction;
      this.level = this.chargeLevel;
      this.releaseHold = this.chargeTime;
      this.enter('windup');
    }

    guardDown() {
      if (this.state === 'idle' && this.stamina > 0) {
        this.enter('guardSetup', this.weapon.guardSetup);
        return true;
      } else if (this.attacking) {
        return this.cancelInto('guardSetup', this.weapon.guardSetup);
      }
      return false;
    }

    cancelInto(state, duration, nextCost = 0) {
      if (this.cancelUsed || !this.canAfford(rules.cancelCost + nextCost)) return false;
      this.cancelUsed = true;
      this.enter(state, duration);
      this.spend(rules.cancelCost);
      return true;
    }

    guardUp(interrupted = false) {
      if (!this.guarding && !this.preparingGuard) return;
      this.endGuard();
      this.guardReleased = !interrupted;
    }

    endGuard() {
      this.enter('guardRecovery', this.didBlock ? rules.blockedRecovery : rules.guardRecovery);
    }

    block() {
      this.didBlock = true;
      this.spend(this.shield ? this.weapon.shieldBlockCost : this.weapon.swordBlockCost);
      this.events.notice(this.stamina ? '防御成功' : '防御解除　スタミナ切れ');
      if (!this.stamina) this.endGuard();
    }

    reboundAt(contact) {
      this.rebound = reboundPose(this, contact);
      this.enter('blockStagger', rules.blockStagger);
    }

    receiveDamage(damage) {
      if (this.state === 'dead') return;
      this.hp = Math.max(0, this.hp - damage);
      this.events.hurt(damage);
      if (!this.hp) this.enter('dead');
      else this.enter('hitStagger', rules.hitStagger);
    }

    tick(dt) {
      if (this.state === 'dead') return;
      this.stamina = Math.min(rules.maxStamina, this.stamina + rules.staminaRegen * dt);
      this.elapsed += dt;
      if (this.chargeChange) {
        this.chargeChange.elapsed += dt;
        if (this.chargeChange.elapsed >= chargeBlendTime) this.chargeChange = null;
      }
      if (this.state === 'charging') {
        this.elapsed = Math.min(this.elapsed, this.weapon.chargeAt.at(-1) + (this.chargeStart ?? 0));
      } else if (this.state === 'windup' && this.elapsed >= this.weapon.windup) {
        const cost = this.weapon.attackCost[this.level];
        if (!this.canAfford(cost)) {
          this.enter('attackAbort', this.weapon.recovery);
          return;
        }
        this.spend(cost);
        this.enter('active');
        this.events.swing(this.level);
      } else if (this.state === 'active' && this.elapsed >= this.weapon.active) {
        // Sample the final active pose before switching to recovery.
        this.elapsed = this.weapon.active;
        this.events.strike();
        if (this.state === 'active') this.enter('recovery');
      } else if (this.state === 'recovery' && this.elapsed >= this.weapon.recovery) {
        this.enter('idle');
      } else if (this.preparingGuard && this.elapsed >= this.duration) {
        this.enter('guard');
      } else if (this.guarding) {
        this.spend(rules.guardDrain * dt);
        if (!this.stamina) {
          this.endGuard();
          this.events.notice('防御解除　スタミナ切れ');
        }
      } else if (this.state === 'cancelToAttack' && this.elapsed >= this.duration) {
        const flick = this.pendingFlick;
        const visual = flick && this.chargeStart !== 0 ? pose(this, true) : null;
        this.beginCharge(flick?.held ?? this.elapsed);
        if (flick) {
          this.chargeStart = 0;
          this.releaseCharge(flick.direction);
          if (visual) this.visualTransition = visual;
        }
      } else if ((this.dodging || this.staggered || this.state === 'guardRecovery' || this.state === 'attackAbort') &&
                 this.elapsed >= this.duration) {
        this.enter('idle');
      }
    }
  }

  // Interpolate consecutive blade segments so fast motion does not tunnel through boxes.
  function sweep(previous, current) {
    if (!previous) return [current];
    const distance = Math.max(V.length(V.sub(previous.a, current.a)), V.length(V.sub(previous.b, current.b)));
    const count = Math.max(1, Math.min(28, Math.ceil(distance / (current.radius * 0.58))));
    const samples = [previous];
    for (let i = 1; i < count; i++) samples.push({
      a: V.lerp(previous.a, current.a, i / count),
      b: V.lerp(previous.b, current.b, i / count),
      radius: current.radius,
    });
    samples.push(current);
    return samples;
  }

  Object.assign(Warloop, { Fighter, pose, equipmentFrame, combatAim, attackCapsule, hitBox, segmentBox, sweep, touches,
    capsuleContact, firstContact, reboundPose });
})();
