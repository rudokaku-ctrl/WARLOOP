(() => {
  'use strict';

  const { rules, clamp, mix, smooth, V, place, localize } = Warloop;
  const idleHand = [0.46, 1.22, -0.47];
  const idleBlade = [0.25, 0.83, -0.49];
  const idleShield = [-0.57, 1.16, -0.43];

  function clipPose(weapon, side, progress) {
    const frames = weapon.motion[side > 0 ? 0 : 1];
    const end = frames.findIndex(frame => progress <= frame.at);
    const to = frames[Math.max(1, end)];
    const from = frames[Math.max(0, end - 1)];
    const weight = smooth(clamp((progress - from.at) / (to.at - from.at), 0, 1));
    return {
      hand: V.lerp(from.hand, to.hand, weight),
      blade: V.unit(V.lerp(from.blade, to.blade, weight)),
    };
  }

  function pose(fighter) {
    const { state, elapsed, weapon, side } = fighter;
    let hand = idleHand, blade = idleBlade, shield = idleShield, shieldTurn = -0.38;
    let guard = 0;
    if (state === 'charging' || state === 'windup') {
      const held = state === 'charging' ? elapsed : fighter.releaseHold;
      const start = 0.16 * smooth(clamp(held / 0.24, 0, 1));
      const progress = state === 'charging' ? start : mix(start, 0.40, elapsed / weapon.windup);
      ({ hand, blade } = clipPose(weapon, side, clamp(progress, 0, 0.40)));
    } else if (state === 'active' || state === 'recovery') {
      const progress = state === 'active'
        ? mix(0.40, 0.75, elapsed / weapon.active)
        : mix(0.75, 1, elapsed / weapon.recovery);
      ({ hand, blade } = clipPose(weapon, side, clamp(progress, 0, 1)));
      if (side < 0) shield = V.lerp(idleShield, [-0.70, 0.87, -0.07], Math.sin(progress * Math.PI));
    } else if (state === 'guardSetup' || state === 'guard' || state === 'guardRecovery' || state === 'push') {
      if (state === 'guardSetup') guard = smooth(clamp(elapsed / weapon.guardSetup, 0, 1));
      if (state === 'guard') guard = 1;
      if (state === 'guardRecovery') guard = 1 - smooth(clamp(elapsed / fighter.duration, 0, 1));
      if (state === 'push') guard = 1 - smooth(clamp(elapsed / weapon.push, 0, 1));
      const shove = state === 'push' ? Math.sin(Math.PI * clamp(elapsed / weapon.push, 0, 1)) : 0;
      shield = V.lerp(idleShield, [-0.13, 1.36, -0.63 - shove * 0.36], guard);
      shieldTurn = mix(shieldTurn, 0, guard);
      const guardHand = fighter.shield ? [0.51, 1.43, -0.41] : [-0.43, 1.44, -0.59];
      guardHand[2] -= shove * 0.33;
      hand = V.lerp(idleHand, guardHand, guard);
      blade = V.unit(V.lerp(idleBlade, fighter.shield ? [0.33, 0.93, -0.11] : [0.99, 0.10, 0], guard));
      if (state === 'guardSetup' || state === 'guardRecovery') {
        const previous = fighter.transitionPose;
        const progress = smooth(clamp(elapsed / (fighter.duration || weapon.guardSetup), 0, 1));
        const aim = state === 'guardRecovery' ? { hand: idleHand, blade: idleBlade, shield: idleShield, shieldTurn: -0.38 } :
          { hand: fighter.shield ? [0.51, 1.43, -0.41] : [-0.43, 1.44, -0.59],
            blade: fighter.shield ? [0.33, 0.93, -0.11] : [0.99, 0.10, 0],
            shield: [-0.13, 1.36, -0.63], shieldTurn: 0 };
        hand = V.lerp(previous.hand, aim.hand, progress);
        blade = V.unit(V.lerp(previous.blade, aim.blade, progress));
        shield = V.lerp(previous.shield, aim.shield, progress);
        shieldTurn = mix(previous.shieldTurn, aim.shieldTurn, progress);
      } else if (state === 'push') {
        const previous = fighter.transitionPose;
        hand = V.lerp(idleHand, previous.hand, guard);
        hand[2] -= shove * 0.31;
        blade = V.unit(V.lerp(idleBlade, previous.blade, guard));
        shield = V.lerp(idleShield, previous.shield, guard);
        shield[2] -= shove * 0.35;
        shieldTurn = mix(-0.38, previous.shieldTurn, guard);
      }
    } else if (state === 'hitStagger' || state === 'parryStagger') {
      const flinch = Math.sin(Math.PI * clamp(elapsed / fighter.duration, 0, 1));
      hand = V.lerp(idleHand, [0.79, 0.98, 0.42], flinch);
      shield = V.lerp(idleShield, [-0.78, 0.92, 0.26], flinch);
    }
    return { hand, blade, shield, shieldTurn, guard };
  }

  function bladeSegment(fighter) {
    const { hand, blade } = pose(fighter);
    return [
      place(V.add(hand, V.scale(blade, 0.12)), fighter),
      place(V.add(hand, V.scale(blade, fighter.weapon.bladeLength)), fighter),
    ];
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

  function touches(target, volume, a, b, radius) {
    return segmentBox(localize(a, target), localize(b, target), volume.center, volume.half, radius);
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
      this.side = 1;
      this.nextSide = 1;
      this.feinted = false;
      this.pending = null;
      this.attackHeld = false;
      this.guardHeld = false;
      this.didBlock = false;
      this.enter('idle');
    }

    enter(state, duration = 0) {
      if (state === 'guardSetup' || state === 'guardRecovery' || state === 'push') this.transitionPose = pose(this);
      this.state = state;
      this.elapsed = 0;
      this.duration = duration;
      if (state === 'idle') {
        this.feinted = false;
        this.didBlock = false;
      }
    }

    get chargeLevel() {
      if (this.state !== 'charging') return this.level ?? 0;
      const { attackCost, chargeAt } = this.weapon;
      let level = 0;
      while (level < chargeAt.length - 1 && this.elapsed >= chargeAt[level + 1] &&
             this.stamina >= attackCost[level + 1]) level++;
      return level;
    }

    get guarding() { return this.state === 'guard'; }
    get slow() { return this.state !== 'idle'; }
    get guardVolume() { return this.weapon.guardVolumes[this.shield ? 'shield' : 'sword']; }

    spend(amount) {
      this.stamina = Math.max(0, this.stamina - amount);
    }

    canAfford(amount) {
      if (this.stamina >= amount) return true;
      this.events.notice('スタミナ不足');
      return false;
    }

    beginCharge() {
      this.side = this.nextSide;
      this.level = 0;
      this.enter('charging');
    }

    attackDown() {
      this.attackHeld = true;
      if (this.state === 'idle' && this.canAfford(this.weapon.attackCost[0])) {
        this.beginCharge();
      } else if ((this.guarding || this.state === 'guardSetup') && !this.feinted &&
                 this.canAfford(rules.feintCost + this.weapon.attackCost[0])) {
        this.resolveBlock();
        if (!this.canAfford(rules.feintCost + this.weapon.attackCost[0])) return;
        this.feinted = true;
        this.spend(rules.feintCost);
        this.enter('push');
      }
    }

    attackUp(cancelled = false) {
      this.attackHeld = false;
      if (this.state !== 'charging') return;
      if (cancelled) {
        this.enter('guardRecovery', rules.guardRecovery);
      } else {
        this.releaseCharge();
      }
    }

    releaseCharge() {
      this.level = this.chargeLevel;
      this.releaseHold = this.elapsed;
      this.enter('windup');
    }

    guardDown() {
      this.guardHeld = true;
      if (this.state === 'idle' && this.stamina > 0) {
        this.enter('guardSetup');
      } else if ((this.state === 'charging' || this.state === 'windup') &&
                 !this.feinted && this.canAfford(rules.feintCost)) {
        this.feinted = true;
        this.spend(rules.feintCost);
        this.enter('guardSetup');
      }
    }

    guardUp(cancelled = false) {
      this.guardHeld = false;
      if (!this.guarding && this.state !== 'guardSetup') return;
      if (this.pending && !cancelled) {
        const { source } = this.pending;
        this.pending = null;
        this.stamina = Math.min(rules.maxStamina, this.stamina + rules.parryRefund);
        source.stagger('parryStagger', rules.parryStagger);
        this.events.parry(true);
      } else {
        this.resolveBlock();
      }
      this.endGuard();
    }

    endGuard() {
      this.enter('guardRecovery', this.didBlock ? rules.blockedRecovery : rules.guardRecovery);
    }

    resolveBlock() {
      if (!this.pending) return;
      this.pending = null;
      this.payBlock();
    }

    payBlock() {
      this.didBlock = true;
      this.spend(this.shield ? this.weapon.shieldBlockCost : this.weapon.swordBlockCost);
      this.events.notice(this.stamina ? '防御成功' : '防御解除　スタミナ切れ');
      if (!this.stamina) this.endGuard();
    }

    block(source) {
      if (this.pending) this.payBlock();
      else {
        this.pending = { source, time: this.weapon.parryWindow };
        this.events.parry(false);
      }
    }

    receiveDamage(damage) {
      if (this.state === 'dead') return;
      this.resolveBlock();
      this.hp = Math.max(0, this.hp - damage);
      this.events.hurt(damage);
      if (!this.hp) this.enter('dead');
      else this.stagger('hitStagger', rules.hitStagger);
    }

    stagger(state, duration) {
      if (this.state === 'dead') return;
      this.resolveBlock();
      this.enter(state, duration);
    }

    tick(dt, realDt) {
      if (this.state === 'dead') return;
      this.stamina = Math.min(rules.maxStamina, this.stamina + rules.staminaRegen * dt);
      this.elapsed += dt;
      if (this.pending) {
        this.pending.time -= realDt;
        if (this.pending.time <= 0) this.resolveBlock();
      }
      if (this.state === 'charging' && this.elapsed >= this.weapon.chargeAt.at(-1)) {
        if (this.chargeLevel < this.weapon.chargeAt.length - 1) this.events.notice('現在のスタミナで攻撃');
        this.releaseCharge();
      } else if (this.state === 'windup' && this.elapsed >= this.weapon.windup) {
        const cost = this.weapon.attackCost[this.level];
        if (!this.canAfford(cost)) {
          this.enter('recovery');
          return;
        }
        this.spend(cost);
        this.nextSide = -this.side;
        this.enter('active');
        this.events.swing(this.level);
      } else if (this.state === 'active' && this.elapsed >= this.weapon.active) {
        // Sample the final active pose before switching to recovery.
        this.elapsed = this.weapon.active;
        this.events.strike();
        this.enter('recovery');
      } else if (this.state === 'recovery' && this.elapsed >= this.weapon.recovery) {
        this.enter('idle');
      } else if (this.state === 'guardSetup' && this.elapsed >= this.weapon.guardSetup) {
        this.enter('guard');
      } else if (this.guarding) {
        this.spend(rules.guardDrain * dt);
        if (!this.stamina) {
          this.resolveBlock();
          this.endGuard();
          this.events.notice('防御解除　スタミナ切れ');
        }
      } else if (this.state === 'push' && this.elapsed >= this.weapon.push) {
        this.beginCharge();
        if (!this.attackHeld) this.releaseCharge();
      } else if (['guardRecovery', 'hitStagger', 'parryStagger'].includes(this.state) &&
                 this.elapsed >= this.duration) {
        this.enter('idle');
      }
    }
  }

  // Interpolate consecutive blade segments so fast motion does not tunnel through boxes.
  function sweep(previous, current, radius, intersects) {
    if (!previous) return intersects(...current, radius);
    const distance = Math.max(V.length(V.sub(previous[0], current[0])), V.length(V.sub(previous[1], current[1])));
    const count = Math.max(1, Math.min(28, Math.ceil(distance / (radius * 0.58))));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      if (intersects(V.lerp(previous[0], current[0], t), V.lerp(previous[1], current[1], t), radius)) return true;
    }
    return false;
  }

  Object.assign(Warloop, { Fighter, pose, bladeSegment, segmentBox, sweep, touches });
})();
