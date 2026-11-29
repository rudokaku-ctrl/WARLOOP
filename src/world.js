(() => {
  'use strict';

  const { rules, controls, weapon, Fighter, clamp, rotate, V, attackCapsule, hitBox, sweep, touches } = Warloop;
  const body = { center: [0, 0.98, 0], half: [0.32, 0.91, 0.25] };
  const dummyBody = { center: [0, 1.13, 0], half: [0.39, 0.65, 0.25] };

  const obstacle = (kind, x, z, width, depth, height) => ({ kind, x, z, width, depth, height });
  const terrain = [
    obstacle('step', -5.5, 0.4, 2.5, 2.0, 0.38),
    obstacle('step', -5.5, -1.38, 2.5, 1.56, 0.65),
    obstacle('fence', -8.1, -5.3, 3.1, 0.32, 0.52),
    obstacle('fence', -4.8, -5.3, 3.1, 0.32, 0.52),
    obstacle('rock', -2.6, -6.7, 1.35, 1.12, 0.53),
    obstacle('rock', 7.6, 0.1, 1.65, 1.47, 0.66),
    obstacle('boulder', 9.8, -3.9, 2.25, 1.9, 1.45),
    obstacle('boulder', -9.2, 4.3, 2.1, 1.75, 1.37),
    obstacle('fence', 2.6, -9, 3.9, 0.32, 0.52),
  ];
  const dummySpawns = [
    [0, 0, 0.05], [3.95, 0, -3.25], [4.92, 0, -3.36], [5.90, 0, -3.15], [-1.5, 0, -9.8],
  ];

  function inside(obstacle, x, z, buffer) {
    return Math.abs(x - obstacle.x) < obstacle.width / 2 + buffer &&
      Math.abs(z - obstacle.z) < obstacle.depth / 2 + buffer;
  }

  class Dummy {
    constructor(position) {
      this.position = position;
      this.yaw = 0;
      this.hp = rules.dummyHp;
      this.respawn = 0;
      this.state = 'idle';
      this.staggerTime = 0;
    }

    stagger(state, time) {
      this.state = state;
      this.staggerTime = time;
    }

    hit(amount) {
      this.hp = Math.max(0, this.hp - amount);
      this.stagger('hitStagger', rules.hitStagger);
      if (!this.hp) this.respawn = rules.dummyRespawn;
    }

    tick(dt) {
      this.staggerTime = Math.max(0, this.staggerTime - dt);
      if (!this.staggerTime) this.state = 'idle';
      if (!this.hp) {
        this.respawn -= dt;
        if (this.respawn <= 0) {
          this.hp = rules.dummyHp;
          this.state = 'idle';
        }
      }
    }
  }

  class World {
    constructor(shield, events) {
      this.events = events;
      this.player = new Fighter({ weapon, shield }, {
        notice: events.notice,
        swing: () => {
          this.struck.clear();
          this.lastBlade = null;
          this.attackTrace = [];
          this.playerSlash.samples.length = 0;
          events.sound('swing');
        },
        strike: () => this.playerStrike(),
        hurt: damage => events.damage(this.player.position, damage, 'hurt'),
      });
      this.terrain = terrain;
      this.dummies = dummySpawns.map(position => new Dummy(position));
      this.items = [[-2.5, 0, 2.55], [7.4, 0, -6.5], [-7.5, 0, -8.5]].map(position => ({ position, cooldown: 0 }));
      this.struck = new Set();
      this.lastBlade = null;
      this.attackTrace = [];
      this.playerSlash = { samples: [], time: 0 };
      this.test = null;
      this.kills = 0;
      this.grounded = true;
      this.verticalSpeed = 0;
      this.speed = 0;
      this.dashing = false;
      this.gait = 0;
      this.clock = 0;
    }

    groundAt(x, z, feet, buffer = 0.08) {
      let top = 0;
      for (const block of this.terrain) {
        if (block.height <= feet && inside(block, x, z, buffer)) top = Math.max(top, block.height);
      }
      return top;
    }

    blockedAt(x, z, feet) {
      return this.terrain.some(block => block.height > feet + 0.025 && inside(block, x, z, rules.radius));
    }

    canJump(direction, speed) {
      if (!this.grounded || speed < 0.5 || this.player.slow) return false;
      const [x, y, z] = this.player.position;
      let first = null;
      const step = 0.09;
      const probe = Math.min(rules.jumpProbe, speed * 0.23 + step);
      for (let dist = step; dist <= probe; dist += step) {
        const aheadX = x + direction[0] * dist, aheadZ = z + direction[2] * dist;
        first = this.terrain.find(block => block.height > y + rules.jumpMinRise &&
          inside(block, aheadX, aheadZ, rules.radius));
        if (first) break;
      }
      if (!first || first.height - y > rules.jumpMaxRise) return false;

      // Sample the reachable arc, including the surface we can land on.
      const duration = 2 * rules.jumpSpeed / rules.gravity;
      for (let time = 0.06; time < duration; time += 0.06) {
        const dist = Math.max(0, time - 0.035) * speed;
        const feet = y + rules.jumpSpeed * time - 0.5 * rules.gravity * time * time;
        for (const block of this.terrain) {
          if (!inside(block, x + direction[0] * dist, z + direction[2] * dist, rules.radius)) continue;
          if (block.height - y > rules.jumpMaxRise) return false;
          if (time > duration / 2 && feet < block.height &&
              inside(block, x + direction[0] * dist, z + direction[2] * dist, 0.08)) return true;
        }
      }
      return this.groundAt(x + direction[0] * speed * duration, z + direction[2] * speed * duration, y + rules.jumpMaxRise)
        <= y + rules.jumpMaxRise;
    }

    move(dt, axes) {
      const player = this.player;
      let [x, y, z] = player.position;
      const magnitude = Math.min(1, Math.hypot(...axes));
      const direction = rotate(V.unit([axes[0], 0, -axes[1]]), player.yaw);
      const dash = controls.dash;
      const angle = Math.atan2(Math.abs(axes[0]), axes[1]) * 180 / Math.PI;
      const distanceLimit = this.dashing ? dash.exitDistance : dash.enterDistance;
      const angleLimit = this.dashing ? dash.exitAngle : dash.enterAngle;
      this.dashing = !player.slow && magnitude >= distanceLimit && angle <= angleLimit;
      const speed = (this.dashing ? rules.sprintSpeed : rules.walkSpeed) * magnitude *
        (player.slow ? rules.combatSpeed : 1) * player.weapon.moveScale;
      if (this.canJump(direction, speed)) {
        this.verticalSpeed = rules.jumpSpeed;
        this.grounded = false;
      }
      const limit = rules.fieldLimit;
      const nx = clamp(x + direction[0] * speed * dt, -limit, limit);
      const nz = clamp(z + direction[2] * speed * dt, -limit, limit);
      if (!this.blockedAt(nx, z, y)) x = nx;
      if (!this.blockedAt(x, nz, y)) z = nz;
      this.speed = Math.hypot(x - player.position[0], z - player.position[2]) / dt;
      this.gait += this.speed * dt * 3.95;

      const floor = this.groundAt(x, z, y + 0.025);
      this.grounded = this.verticalSpeed <= 0 && y <= floor + 0.025;
      if (!this.grounded) {
        const next = y + this.verticalSpeed * dt - 0.5 * rules.gravity * dt * dt;
        this.verticalSpeed -= rules.gravity * dt;
        if (next <= floor && this.verticalSpeed <= 0) {
          this.verticalSpeed = 0;
          this.grounded = true;
          y = floor;
        } else {
          y = next;
        }
      } else {
        this.verticalSpeed = 0;
        y = floor;
      }
      player.position = [x, y, z];
    }

    playerStrike() {
      const player = this.player;
      const current = attackCapsule(player);
      const samples = sweep(this.lastBlade, current);
      this.recordSlash(this.playerSlash, samples);
      const last = this.attackTrace.at(-1);
      if (!last || this.clock - last.time >= 0.045 || player.elapsed === player.weapon.active) {
        this.attackTrace = this.recentAttack;
        this.attackTrace.push({ time: this.clock, capsule: current });
      }
      for (const dummy of this.dummies) {
        if (!dummy.hp || this.struck.has(dummy) || V.length(V.sub(dummy.position, player.position)) > 3) continue;
        const target = hitBox(dummy, dummyBody);
        if (!samples.some(sample => touches(sample, target))) continue;
        this.struck.add(dummy);
        const amount = Math.round(player.weapon.damage * player.weapon.chargeDamage[player.level]);
        dummy.hit(amount);
        this.events.damage(dummy.position, amount, 'hit');
        this.events.sound('hit');
        if (!dummy.hp) this.kills++;
      }
      this.lastBlade = current;
    }

    get recentAttack() {
      return this.attackTrace.filter(sample => this.clock - sample.time <= 0.55);
    }

    recordSlash(trail, samples) {
      // The first sample of each sweep is the last sample already recorded.
      const start = trail.samples.length ? 1 : 0;
      for (let i = start; i < samples.length; i++) trail.samples.push(samples[i]);
      trail.time = this.clock;
    }

    armTest() {
      if (this.test || this.player.state === 'dead') return;
      const player = this.player;
      const forward = rotate([0, 0, -1], player.yaw);
      const position = V.add(player.position, V.scale(forward, 1.63));
      if (this.blockedAt(position[0], position[2], position[1]) ||
          Math.abs(position[0]) > rules.fieldLimit || Math.abs(position[2]) > rules.fieldLimit) {
        this.events.notice('正面の空いた場所で試験できます');
        return;
      }
      this.test = {
        position, yaw: player.yaw + Math.PI, state: 'windup', weapon, side: 1,
        releaseHold: 0, elapsed: 0, timer: 0, hit: false, previous: null, shield: false,
        slash: { samples: [], time: 0 },
      };
      this.events.notice('正面から試験攻撃');
      this.events.sound('armed');
    }

    testStrike() {
      const test = this.test, player = this.player;
      const current = attackCapsule(test);
      const samples = sweep(test.previous, current);
      this.recordSlash(test.slash, samples);
      if (!test.hit) {
        const guard = player.guarding ? player.guardVolume : null;
        const target = hitBox(player, body);
        test.hit = samples.some(sample => {
          if (guard && touches(sample, guard)) {
            player.block();
            return true;
          }
          if (!touches(sample, target)) return false;
          player.receiveDamage(rules.testDamage);
          return true;
        });
      }
      test.previous = current;
    }

    tickTest(dt) {
      const test = this.test;
      if (!test) return;
      test.timer += dt;
      if (test.state === 'windup') {
        test.elapsed = clamp(test.timer / rules.testDelay, 0, 1) * weapon.windup;
        if (test.timer >= rules.testDelay) {
          test.state = 'active';
          test.elapsed = 0;
          test.timer = 0;
          this.events.sound('swing');
        }
      } else {
        test.elapsed += dt;
        if (test.state === 'active') {
          this.testStrike();
          if (test.elapsed >= weapon.active) {
            test.state = 'recovery';
            test.elapsed = 0;
          }
        } else if (test.elapsed >= weapon.recovery) {
          this.test = null;
        }
      }
    }

    tick(dt, axes) {
      this.clock += dt;
      for (const dummy of this.dummies) dummy.tick(dt);
      if (this.player.state === 'dead') return;
      this.player.tick(dt);
      if (this.player.state !== 'dead') this.move(dt, axes);
      if (this.player.state === 'active') this.playerStrike();
      this.tickTest(dt);
      if (this.player.state === 'dead') return;
      for (const item of this.items) {
        item.cooldown = Math.max(0, item.cooldown - dt);
        if (item.cooldown || this.player.hp >= rules.maxHp || V.length(V.sub(item.position, this.player.position)) > 0.69) continue;
        const amount = Math.min(rules.maxHp - this.player.hp, rules.itemHeal);
        this.player.hp += amount;
        item.cooldown = rules.itemRespawn;
        this.events.notice(`HP +${amount}`);
        this.events.sound('heal');
      }
    }
  }

  Object.assign(Warloop, { World, body, dummyBody });
})();
