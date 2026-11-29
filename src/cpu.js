(() => {
  'use strict';

  const { clamp, V, rotate, rules } = Warloop;
  const trainingAI = {
    limit: 8,
    reaction: [0.16, 0.31], turnSpeed: 3.6, aimError: 0.10,
    approach: 0.69, attackRange: 1.44, guardRange: 1.95, cancelChance: 0.30,
    guardChance: 0.64, chargeChance: 0.45, waitChance: 0.15, thrustChance: 0.20, dodgeChance: 0.18,
    briefHold: [0.04, 0.15], chargeHold: [0.38, 1.02], guardHold: [0.36, 0.91],
  };
  const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

  class EnemyController {
    constructor(settings = trainingAI, random = Math.random) {
      this.settings = settings;
      this.random = random;
      this.intent = 'wait';
      this.thinkIn = this.between(settings.reaction);
      this.hold = 0;
      this.error = 0;
      this.side = random() < 0.5 ? -1 : 1;
    }

    between([min, max]) { return min + (max - min) * this.random(); }

    update(actor, target, collision, dt, nearby) {
      const settings = this.settings;
      const [x, y, z] = actor.position;
      const [dx, dy, dz] = V.sub(target.position, actor.position);
      const distance = Math.hypot(dx, dz);
      const facing = angleDelta(actor.yaw, Math.atan2(dx, -dz) + this.error);
      actor.yaw += clamp(facing, -settings.turnSpeed * dt, settings.turnSpeed * dt);
      const pitch = clamp(Math.atan2(dy, Math.max(0.3, distance)), -0.50, 0.50);
      actor.pitch += clamp(pitch - actor.pitch, -dt * 2, dt * 2);
      if (actor.staggered) {
        this.intent = 'wait';
        this.hold = 0;
        this.thinkIn = this.between(settings.reaction);
        return [0, 0];
      }

      if (actor.state === 'dead' || target.state === 'dead') return [0, 0];
      this.hold -= dt;
      if (this.hold <= 0 || (this.intent === 'attack' && actor.chargeTime >= actor.weapon.chargeAt.at(-1))) {
        if (this.intent === 'attack') {
          const roll = this.random();
          const sweepChance = 1 - settings.thrustChance;
          actor.attackFlick(roll >= sweepChance ? 'up' : roll < sweepChance / 2 ? 'left' : 'right');
        }
        if (this.intent === 'guard') actor.guardUp();
        if (this.intent === 'attack' || this.intent === 'guard') this.intent = 'wait';
      }

      this.thinkIn -= dt;
      if (this.thinkIn <= 0) {
        this.thinkIn = this.between(settings.reaction);
        this.error = this.between([-settings.aimError, settings.aimError]);
        this.choose(actor, target, distance, Math.abs(facing));
      }

      if (actor.slow || this.intent !== 'approach') return [0, 0];
      const local = rotate(V.unit([dx, 0, dz]), -actor.yaw);
      const path = rotate([local[0], 0, local[2]], actor.yaw);
      const wall = collision.cast([x, z], [path[0] * 0.85, path[2] * 0.85], y);
      const friend = nearby.some(other => {
        if (other === actor || other.state === 'dead') return false;
        const [fx, , fz] = V.sub(other.position, actor.position);
        return Math.hypot(fx, fz) < 1.12 && fx * path[0] + fz * path[2] > 0.2;
      });
      if (friend || wall?.part.top - y > rules.jumpMaxRise) return [this.side * 0.68, 0.20];
      return [local[0] * settings.approach, -local[2] * settings.approach];
    }

    choose(actor, target, distance, facing) {
      const s = this.settings;
      const attacking = target.state === 'windup' || target.state === 'active';
      const guard = () => {
        if (actor.guardDown()) {
          this.intent = 'guard';
          this.hold = this.between(s.guardHold);
        }
      };
      const strike = () => {
        if (actor.attackDown()) {
          this.intent = 'attack';
          this.hold = this.between(this.random() < s.chargeChance ? s.chargeHold : s.briefHold);
        }
      };

      if (actor.guarding && this.intent === 'guard' && !actor.cancelUsed && !attacking &&
          distance < s.attackRange && facing < 0.45 && this.random() < s.cancelChance) {
        strike();
      } else if ((actor.state === 'charging' || actor.state === 'windup') && !actor.cancelUsed &&
                 attacking && distance < s.guardRange && this.random() < s.cancelChance) {
        guard();
      } else if (actor.state === 'idle' && this.hold <= 0) {
        const threatened = attacking && distance < s.guardRange;
        if (threatened && this.random() < s.dodgeChance && actor.dodge([this.side, -0.35])) {
          this.intent = 'wait';
          this.side *= -1;
        } else if (threatened && this.random() < s.guardChance) guard();
        else if (this.random() < s.waitChance || actor.stamina < actor.weapon.attackCost[0]) {
          this.intent = 'wait';
          this.hold = this.between(s.reaction);
        } else if (distance > s.attackRange || facing >= 0.45) this.intent = 'approach';
        else strike();
      } else if (actor.state === 'hitStagger' || actor.state === 'dead') {
        this.intent = 'wait';
        this.hold = 0;
      }
    }
  }

  Object.assign(Warloop, { EnemyController, trainingAI });
})();
