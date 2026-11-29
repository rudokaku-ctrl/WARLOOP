(() => {
  'use strict';

  const { rules, feedback, controls, weapon, Fighter, EnemyController, trainingAI,
    TerrainCollision, TerrainStrikeCollision, clamp, rotate, V, attackCapsule, hitBox, sweep, firstContact, reboundPose } = Warloop;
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

  const motionState = () => ({
    grounded: true, verticalSpeed: 0, jumpSource: null, jumpProbe: null, jumpPath: null,
    speed: 0, dashing: false, gait: 0, velocity: [0, 0], stride: 1.19,
    runBlend: 0, walkBlend: 0, landing: 0, airborne: 0, jumpAge: 0,
    dustDistance: 0,
  });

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
      this.stagger('hitStagger', rules.dummyStagger);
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
    constructor(shield, events, obstacles = terrain) {
      this.events = events;
      Object.assign(this, motionState());
      this.player = this.createFighter(shield, 0, this);
      this.enemies = [];
      this.nextEnemy = 1;
      this.terrain = obstacles;
      this.collision = new TerrainCollision(obstacles);
      this.strikeCollision = new TerrainStrikeCollision(obstacles, obstacles === terrain);
      this.dummies = dummySpawns.map(position => new Dummy(position));
      this.items = [[-2.5, 0, 2.55], [7.4, 0, -6.5], [-7.5, 0, -8.5]].map(position => ({ position, cooldown: 0 }));
      this.impacts = [];
      this.dodgeDust = [];
      this.dodgeView = [0, 0, 0];
      this.test = null;
      this.kills = 0;
      this.clock = 0;
    }

    createFighter(shield, id, motion = motionState()) {
      const fighter = new Fighter({ weapon, shield }, {
        notice: message => { if (!id) this.events.notice(message); },
        swing: () => {
          fighter.struck.clear();
          fighter.lastBlade = null;
          fighter.attackTrace.length = 0;
          fighter.slash.samples.length = 0;
          this.events.sound('swing');
        },
        strike: () => this.fighterStrike(fighter),
        hurt: damage => this.events.damage(fighter.position, damage, id ? 'hit' : 'hurt'),
      });
      Object.assign(fighter, {
        id, motion, struck: new Set(), lastBlade: null, attackTrace: [], slash: { samples: [], time: 0 },
      });
      return fighter;
    }

    get lastBlade() { return this.player.lastBlade; }
    get playerSlash() { return this.player.slash; }

    spawnEnemy() {
      if (!this.player.hp) return null;
      if (this.enemies.length >= trainingAI.limit) {
        this.events.notice(`敵は${trainingAI.limit}体まで配置できます`);
        return null;
      }
      const player = this.player;
      const occupants = [player, ...this.enemies, ...this.dummies, ...(this.test ? [this.test] : [])];
      for (const distance of [2.7, 3.5, 4.3, 5.2]) {
        for (const angle of [0, 0.36, -0.36, 0.75, -0.75, 1.2, -1.2, 1.6, -1.6]) {
          const [x, , z] = V.add(player.position, rotate([0, 0, -distance], player.yaw + angle));
          const point = [x, z];
          if (Math.max(Math.abs(x), Math.abs(z)) > rules.fieldLimit - rules.radius ||
              !this.collision.clear(point, 0, rules.radius + 0.12) ||
              occupants.some(other => Math.hypot(other.position[0] - x, other.position[2] - z) < 0.91)) continue;
          const fighter = this.createFighter(true, this.nextEnemy++);
          fighter.position = [x, 0, z];
          fighter.yaw = Math.atan2(player.position[0] - x, z - player.position[2]);
          fighter.controller = new EnemyController();
          this.enemies.push(fighter);
          return fighter;
        }
      }
      this.events.notice('敵を配置できる空き地がありません');
      return null;
    }

    clearEnemies() { this.enemies.length = 0; }

    stepMovement([x, y, z], velocity, delta, dt) {
      const nextVelocity = velocity - rules.gravity * dt;
      const nextY = y + (velocity + nextVelocity) * 0.5 * dt;
      const [nx, nz] = this.collision.slide([x, z], delta, Math.max(y, nextY));
      const floor = this.collision.support([nx, nz], y);
      const landed = nextVelocity <= 0 && nextY <= floor.height;
      return {
        position: [nx, landed ? floor.height : nextY, nz],
        velocity: landed ? 0 : nextVelocity,
        grounded: landed,
        support: landed ? floor.part : null,
      };
    }

    predictJump([x, y, z], direction, speed, actor) {
      const motion = actor.motion;
      motion.jumpProbe = null;
      if (!motion.grounded) return false;
      motion.jumpPath = null;
      if (speed < 0.5 || actor.slow) return false;
      const start = [x, z];
      const distance = Math.min(rules.jumpProbe, speed * 0.23 + 0.09);
      const reach = [direction[0] * distance, direction[2] * distance];
      const hit = this.collision.cast(start, reach, y + rules.jumpMinRise);
      motion.jumpProbe = { start: [x, y, z], end: [x + reach[0], y, z + reach[1]], hit: Boolean(hit) };
      if (!hit || hit.part.block === motion.jumpSource || hit.part.top - y > rules.jumpMaxRise ||
          direction[0] * hit.normal[0] + direction[2] * hit.normal[1] > -0.24) return false;

      const dt = 1 / 120;
      // Run the same motion as the player through touchdown, including wall contacts.
      const delta = [direction[0] * speed * dt, direction[2] * speed * dt];
      let flight = { position: [x, y, z], velocity: rules.jumpSpeed };
      const path = [flight.position];
      const steps = Math.ceil((rules.jumpSpeed + Math.sqrt(rules.jumpSpeed ** 2 + 2 * rules.gravity * y)) / (rules.gravity * dt)) + 1;
      let crossed = false;
      for (let i = 0; i < steps; i++) {
        flight = this.stepMovement(flight.position, flight.velocity, delta, dt);
        const [nx, ny, nz] = flight.position;
        const progress = (nx - x) * direction[0] + (nz - z) * direction[2];
        if (progress > hit.time * distance + rules.radius * 0.45 && ny > y + rules.jumpMinRise &&
            this.collision.nearObstacle(hit.part.block, [nx, nz], rules.radius)) crossed = true;
        if (i % 5 === 0 || flight.grounded) path.push(flight.position);
        if (!flight.grounded) continue;
        if (!crossed || progress < hit.time * distance + rules.radius ||
            flight.support?.block.kind === 'fence') return false;
        motion.jumpSource = hit.part.block;
        motion.jumpPath = path;
        return true;
      }
      return false;
    }

    move(dt, axes, actor = this.player, forced = null) {
      const motion = actor.motion;
      if (actor.staggered || actor.dodging || forced) axes = [0, 0];
      const magnitude = Math.min(1, Math.hypot(...axes));
      const direction = rotate(V.unit([axes[0], 0, -axes[1]]), actor.yaw);
      const dash = controls.dash;
      const angle = Math.atan2(Math.abs(axes[0]), axes[1]) * 180 / Math.PI;
      const distanceLimit = motion.dashing ? dash.exitDistance : dash.enterDistance;
      const angleLimit = motion.dashing ? dash.exitAngle : dash.enterAngle;
      motion.dashing = !actor.slow && magnitude >= distanceLimit && angle <= angleLimit;
      const speed = (motion.dashing ? rules.sprintSpeed : rules.walkSpeed) * magnitude *
        (actor.slow ? rules.combatSpeed : 1) * actor.weapon.moveScale;
      const [x, y, z] = actor.position;
      const start = this.collision.resolve([x, z], y);
      if (motion.grounded && motion.jumpSource &&
          !this.collision.nearObstacle(motion.jumpSource, start, rules.radius + rules.jumpProbe)) motion.jumpSource = null;
      const position = [start[0], y, start[1]];
      const jump = !forced && this.predictJump(position, direction, speed, actor);
      if (forced) {
        motion.jumpProbe = null;
        motion.jumpPath = null;
      }
      const move = this.stepMovement(position, jump ? rules.jumpSpeed : motion.verticalSpeed,
        forced ?? [direction[0] * speed * dt, direction[2] * speed * dt], dt);
      const dx = move.position[0] - start[0], dz = move.position[2] - start[1];
      const covered = Math.hypot(dx, dz);
      motion.speed = covered / dt;
      motion.velocity = [dx / dt, dz / dt];
      motion.runBlend += ((motion.dashing && motion.speed > 0.15 ? 1 : 0) - motion.runBlend) * Math.min(1, dt * 10);
      const walk = forced ? 0 : Math.min(1, motion.speed / 0.9);
      motion.walkBlend += (walk - motion.walkBlend) * Math.min(1, dt * 13);
      motion.stride = 1.19 + motion.runBlend * 0.52;
      if (!forced && motion.grounded && move.grounded) motion.gait = (motion.gait + covered / motion.stride) % 1;
      if (actor.dodging && motion.grounded && move.grounded && covered > 0) {
        motion.dustDistance += covered;
        if (motion.dustDistance >= feedback.dodge.dustSpacing) {
          motion.dustDistance -= feedback.dodge.dustSpacing;
          if (this.dodgeDust.length >= feedback.dodge.dustLimit) this.dodgeDust.shift();
          this.dodgeDust.push({ position, direction: [dx / covered, 0, dz / covered], time: this.clock });
        }
      } else if (!actor.dodging) motion.dustDistance = 0;
      motion.jumpAge = move.grounded ? 0 : jump ? dt : motion.jumpAge + dt;
      motion.airborne += ((move.grounded ? 0 : 1) - motion.airborne) * Math.min(1, dt * 14);
      motion.landing = !motion.grounded && move.grounded ? 1 : Math.max(0, motion.landing - dt * 5);
      motion.verticalSpeed = move.velocity;
      motion.grounded = move.grounded;
      actor.position = move.position;
    }

    tickFighter(actor, dt, axes) {
      const forced = actor.retreatStep(dt) ?? actor.dodgeStep(dt);
      const windingUp = actor.state === 'windup';
      actor.tick(dt);
      if (actor.hp) this.move(dt, axes, actor, forced);
      if (actor === this.player && (actor.dodging || V.length(this.dodgeView))) {
        const target = actor.dodging ? V.scale(actor.dodgeDirection, actor.dodgeWeight) : [0, 0, 0];
        this.dodgeView = V.lerp(this.dodgeView, target, 1 - Math.exp(-feedback.dodge.response * dt));
        if (!actor.dodging && V.length(this.dodgeView) < 0.001) this.dodgeView = target;
      }
      if (actor.state === 'windup' || (windingUp && actor.state === 'active')) this.checkWindup(actor);
      else actor.windupBlade = null;
    }

    playerStrike() {
      this.fighterStrike(this.player);
    }

    fighterStrike(actor) {
      const { weapon, level } = actor;
      const amount = Math.round(weapon.damage * weapon.chargeDamage[level]);
      const targets = actor.id ? [this.player] : [...this.dummies, ...this.enemies];
      const nearby = targets.filter(target => target.hp && !actor.struck.has(target) &&
        V.length(V.sub(target.position, actor.position)) <= 3);
      const blocked = this.resolveStrike(actor, nearby, amount);
      const last = actor.attackTrace.at(-1);
      if (blocked || !last || this.clock - last.time >= 0.045 || actor.elapsed === actor.weapon.active) {
        actor.attackTrace.push({ time: this.clock, capsule: actor.lastBlade });
      }
    }

    resolveStrike(actor, targets, damage) {
      const current = attackCapsule(actor);
      const samples = sweep(actor.lastBlade, current);
      const obstacle = this.terrainContact(actor, samples);
      const meets = obstacle ? [{ contact: obstacle, stop: obstacle.material }] : [];
      for (const target of targets) {
        const dummy = target instanceof Dummy;
        const hit = firstContact(samples, hitBox(target, dummy ? dummyBody : body));
        const guard = target.guarding ? firstContact(samples, target.guardVolume) : null;
        if (guard && (!hit || guard.order <= hit.order)) meets.push({ target, contact: guard, stop: 'block' });
        else if (hit) meets.push({ target, contact: hit, dummy });
      }
      meets.sort((a, b) => a.contact.order - b.contact.order || Number(Boolean(b.stop)) - Number(Boolean(a.stop)));
      for (const { target, contact, stop, dummy } of meets) {
        if (target) actor.struck.add(target);
        if (stop) {
          if (target) target.block();
          this.stopStrike(actor, contact, stop, samples);
          return true;
        }
        this.recordImpact('hit', contact);
        if (dummy) {
          target.hit(damage);
          this.events.damage(target.position, damage, 'hit');
        } else target.receiveDamage(damage);
        if (target !== this.player) this.events.sound('hit');
        if (actor === this.player && !target.hp) this.kills++;
      }
      this.recordSlash(actor.slash, samples);
      actor.lastBlade = current;
      return false;
    }

    terrainContact(actor, samples) {
      // World surfaces use the blade's physical thickness. Character hit tolerance stays unchanged.
      const radius = actor.weapon.terrainBladeRadius ?? actor.weapon.bladeRadius;
      return this.strikeCollision.firstContact(samples.map(sample => ({ ...sample, radius })));
    }

    checkWindup(actor) {
      const blade = attackCapsule(actor);
      const samples = sweep(actor.windupBlade, blade);
      actor.windupBlade = blade;
      const contact = this.terrainContact(actor, samples);
      if (!contact) return false;
      this.stopStrike(actor, contact, contact.material);
      return true;
    }

    stopStrike(actor, contact, kind, samples) {
      this.recordImpact(kind, contact);
      this.events.sound(kind);
      if (samples) {
        const traced = samples.slice(0, Math.ceil(contact.order));
        // Keep the exact contact as the final trail sample, even when it is the first sample.
        traced.push(contact.capsule);
        this.recordSlash(actor.slash, traced);
      }
      actor.lastBlade = contact.capsule;
      if (actor instanceof Fighter) actor.reboundAt(contact);
      else {
        actor.rebound = reboundPose(actor, contact);
        actor.state = 'blockStagger';
        actor.elapsed = 0;
        actor.duration = rules.blockStagger;
      }
    }

    recordImpact(kind, contact) {
      if (this.impacts.length >= feedback.impactLimit) this.impacts.shift();
      this.impacts.push({ kind, obstacle: contact.obstacle, position: contact.point, normal: contact.normal, time: this.clock });
    }

    recentStrikes(actor) { return actor.attackTrace.filter(sample => this.clock - sample.time <= 0.55); }
    get recentAttack() { return this.recentStrikes(this.player); }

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
      if (!this.collision.clear([position[0], position[2]], position[1]) ||
          Math.abs(position[0]) > rules.fieldLimit || Math.abs(position[2]) > rules.fieldLimit) {
        this.events.notice('正面の空いた場所で試験できます');
        return;
      }
      this.test = {
        position, yaw: player.yaw + Math.PI, state: 'windup', weapon, attackDirection: 'left',
        releaseHold: 0, elapsed: 0, timer: 0, shield: false,
        lastBlade: null, struck: new Set(), slash: { samples: [], time: 0 },
      };
      this.events.notice('正面から試験攻撃');
      this.events.sound('armed');
    }

    testStrike() {
      const test = this.test, player = this.player;
      this.resolveStrike(test, test.struck.has(player) ? [] : [player], rules.testDamage);
    }

    tickTest(dt) {
      const test = this.test;
      if (!test) return;
      test.timer += dt;
      if (test.state === 'windup') {
        test.elapsed = clamp(test.timer / rules.testDelay, 0, 1) * weapon.windup;
        if (this.checkWindup(test)) return;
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
          if (test.state === 'active' && test.elapsed >= weapon.active) {
            test.state = 'recovery';
            test.elapsed = 0;
          }
        } else if (test.elapsed >= (test.state === 'blockStagger' ? test.duration : weapon.recovery)) {
          this.test = null;
        }
      }
    }

    tick(dt, axes) {
      this.clock += dt;
      for (const dummy of this.dummies) dummy.tick(dt);
      if (this.player.state === 'dead') return;
      this.tickFighter(this.player, dt, axes);
      for (const enemy of this.enemies) {
        if (enemy.state === 'dead') {
          this.advanceDefeat(enemy, dt);
          continue;
        }
        const input = enemy.controller.update(enemy, this.player, this.collision, dt, this.enemies);
        this.tickFighter(enemy, dt, input);
        if (this.player.state === 'dead') break;
      }
      this.separateFighters();
      if (this.player.state === 'active') this.playerStrike();
      for (const enemy of this.enemies) {
        if (this.player.hp && enemy.state === 'active') this.fighterStrike(enemy);
      }
      if (this.player.state === 'dead') return;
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

    advanceDefeat(actor, dt) {
      actor.elapsed = Math.min(1, actor.elapsed + dt);
      if (!actor.motion.grounded) this.move(dt, [0, 0], actor);
    }

    separateFighters() {
      if (!this.enemies.length) return;
      const living = [this.player, ...this.enemies].filter(actor => actor.hp > 0);
      for (let i = 0; i < living.length; i++) {
        const a = living[i];
        for (let j = i + 1; j < living.length; j++) {
          const b = living[j];
          const [dx, dy, dz] = V.sub(b.position, a.position);
          const min = rules.radius * 2;
          const distance = Math.hypot(dx, dz);
          if (Math.abs(dy) > 0.9 || distance >= min) continue;
          const outward = distance > 0.001 ? [dx / distance, dz / distance] : [1, 0];
          for (const [actor, other, sign] of [[a, b, -1], [b, a, 1]]) {
            if (actor.staggered) continue;
            const [x, y, z] = actor.position;
            const shift = (min - distance) * sign * (other.staggered ? 1 : 0.5);
            const point = this.collision.slide([x, z], outward.map(value => value * shift), y);
            actor.position = [point[0], y, point[1]];
          }
        }
      }
    }
  }

  Object.assign(Warloop, { World, body, dummyBody });
})();
