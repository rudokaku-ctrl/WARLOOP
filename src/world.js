(() => {
  'use strict';

  const { rules, spells, feedback, controls, Fighter, EnemyController, enemyTypes, encounter, Progression, createField,
    TerrainCollision, TerrainSpellCollision, clamp, rotate, V } = Warloop;
  const body = { center: [0, 0.98, 0], half: [0.32, 0.91, 0.25] };
  const dummyBody = { center: [0, 1.13, 0], half: [0.39, 0.65, 0.25] };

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
    constructor(events, obstacles) {
      this.events = events;
      Object.assign(this, motionState());
      this.player = new Fighter(0, this);
      this.progression = new Progression();
      this.enemies = [];
      this.nextEnemy = 1;
      this.field = createField();
      this.heightAt = obstacles ? () => 0 : this.field.heightAt;
      this.terrain = obstacles ?? this.field.blocks;
      this.collision = new TerrainCollision(this.terrain, !obstacles);
      this.spellCollision = new TerrainSpellCollision(this.terrain, !obstacles);
      this.dummies = dummySpawns.map(position => new Dummy(position));
      this.items = obstacles ? [] : this.field.items;
      this.magic = new Warloop.Magic(this);
      this.dodgeDust = [];
      this.dodgeView = [0, 0, 0];
      this.test = null;
      this.kills = 0;
      this.clock = 0;
      this.levelFlash = -Infinity;
      this.encounters = !obstacles;
      this.respawnAt = 0;
      this.spawnVisible = () => null;
      if (this.encounters) this.populate();
    }

    createEnemy(kind, position, natural) {
      const fighter = new Fighter(this.nextEnemy++, motionState(), kind, enemyTypes[kind]);
      fighter.position = position;
      fighter.yaw = Math.atan2(this.player.position[0] - position[0], position[2] - this.player.position[2]);
      fighter.natural = natural;
      fighter.controller = new EnemyController();
      this.enemies.push(fighter);
      return fighter;
    }

    spawnPoint(x, z) {
      const y = this.heightAt(x, z);
      if (Math.max(Math.abs(x), Math.abs(z)) >= rules.fieldLimit - 1 ||
          !this.collision.clear([x, z], y, rules.radius + .18)) return null;
      const occupied = [this.player, ...this.enemies, ...this.dummies, this.test].some(actor => actor?.hp &&
        Math.hypot(actor.position[0] - x, actor.position[2] - z) < 1.6);
      return occupied ? null : [x, y, z];
    }

    populate() {
      const starts = [[2,-12],[-22,8],[23,2],[-20,-19],[21,-18],[-32,22],[12,33],[-10,-34],[37,12],[32,-38]];
      for (const [x,z] of starts.slice(0, encounter.count)) {
        const point = this.spawnPoint(x,z);
        if (point) this.createEnemy('soldier', point, true);
      }
    }

    spawnEnemy() {
      if (!this.player.hp) return null;
      if (this.enemies.filter(enemy => !enemy.natural && enemy.hp).length >= encounter.debugLimit) {
        this.events.notice('検証用の兵士を追加できる上限です');
        return null;
      }
      for (const distance of [3.4, 4.7, 6]) for (const angle of [0,.36,-.36,.75,-.75,1.2,-1.2]) {
        const [x,,z] = V.add(this.player.position, rotate([0,0,-distance],this.player.yaw + angle));
        const position = this.spawnPoint(x,z);
        if (position) return this.createEnemy('soldier', position, false);
      }
      this.events.notice('兵士を配置できる空き地がありません');
      return null;
    }

    refill() {
      if (!this.encounters || this.clock < this.respawnAt ||
          this.enemies.filter(enemy => enemy.natural && enemy.hp).length >= encounter.count) return;
      this.respawnAt = this.clock + encounter.respawn;
      const [x,,z] = this.player.position;
      const view = this.spawnVisible();
      const direction = view?.yaw ?? this.player.yaw;
      const hiddenAngle = Math.max(1.27, Math.atan(Math.tan(29 * Math.PI / 180) * (view?.aspect ?? 2.2)) + .23);
      for (let attempt = 0; attempt < 48; attempt++) {
        const angle = direction + hiddenAngle + Math.random() * (Math.PI * 2 - hiddenAngle * 2);
        const distance = encounter.minDistance + Math.random() * (encounter.maxDistance - encounter.minDistance);
        const point = this.spawnPoint(x + Math.sin(angle) * distance, z - Math.cos(angle) * distance);
        if (!point) continue;
        if (view?.eye) {
          const dx = point[0] - view.eye[0], dz = point[2] - view.eye[2];
          const delta = Math.atan2(dx,-dz) - direction;
          if (Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta))) < hiddenAngle) continue;
        }
        this.createEnemy('soldier', point, true);
        return;
      }
    }

    clearEnemies() {
      this.enemies.length = 0;
      this.respawnAt = this.clock + encounter.respawn;
      this.player.target = null;
    }

    defeated(actor, target) {
      if (actor !== this.player || !target.kind || !this.player.hp) return;
      this.kills++;
      if (this.progression.gain(target.stats.xp)) {
        this.levelFlash = this.clock;
        this.events.sound('level');
      }
      if (target.natural) this.respawnAt = Math.max(this.respawnAt, this.clock + encounter.respawn);
    }

    soldierCanReach(actor) {
      const target = this.player;
      const [dx,dy,dz] = V.sub(target.position,actor.position);
      return Math.hypot(dx,dz) <= actor.stats.reach + .10 && Math.abs(dy) < 1.15 &&
        !this.magic.solid(V.add(actor.position,[0,1.12,0]),V.add(target.position,[0,1.12,0]));
    }

    stepMovement([x, y, z], velocity, delta, dt) {
      const nextVelocity = velocity - rules.gravity * dt;
      const nextY = y + (velocity + nextVelocity) * 0.5 * dt;
      const [nx, nz] = this.collision.slide([x, z], delta, Math.max(y, nextY));
      const floor = this.collision.support([nx, nz], Math.max(y, nextY));
      floor.height = Math.max(floor.height, this.heightAt(nx,nz));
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
      motion.dashing = !actor.kind && !actor.slow && magnitude >= distanceLimit && angle <= angleLimit;
      const speed = (motion.dashing ? rules.sprintSpeed : rules.walkSpeed) * magnitude *
        (actor.stats?.speed ?? this.progression.bonuses.speed) * (actor.slow ? rules.combatSpeed : 1) * (actor.chilledUntil > this.clock ? spells.ice.slow : 1);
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
      actor.tick(dt);
      if (actor.hp) this.move(dt, axes, actor, forced);
      if (actor === this.player && (actor.dodging || V.length(this.dodgeView))) {
        const target = actor.dodging ? V.scale(actor.dodgeDirection, actor.dodgeWeight) : [0, 0, 0];
        this.dodgeView = V.lerp(this.dodgeView, target, 1 - Math.exp(-feedback.dodge.response * dt));
        if (!actor.dodging && V.length(this.dodgeView) < 0.001) this.dodgeView = target;
      }
      if (actor.elapsed < actor.duration) return;
      if (actor.state === 'casting') this.magic.release(actor);
      if (actor.state === 'swing') {
        if (this.player.hp && this.soldierCanReach(actor)) this.magic.damage(actor, this.player, actor.stats.damage);
        actor.enter('recover', actor.stats.recovery);
      }
      if (actor.state === 'recover' && actor.elapsed >= actor.duration) actor.enter('idle');
    }

    armTest() {
      if (this.test || !this.player.hp) return;
      const player = this.player;
      const position = V.add(player.position, rotate([0, 0, -3.65], player.yaw));
      position[1] = this.heightAt(position[0], position[2]);
      if (!this.collision.clear([position[0], position[2]], position[1]) ||
          Math.max(Math.abs(position[0]), Math.abs(position[2])) > rules.fieldLimit) {
        this.events.notice('正面に試験用の空きがありません');
        return;
      }
      const actor = new Fighter(-1, motionState());
      actor.position = position;
      actor.yaw = player.yaw + Math.PI;
      actor.pitch = -.06;
      this.test = actor;
      this.magic.cast(actor, 'fire');
      this.events.notice('正面から試験魔法');
    }

    tick(dt, axes) {
      if (this.progression.choice || !this.player.hp) return;
      this.clock += dt;
      for (const dummy of this.dummies) dummy.tick(dt);
      if (this.player.state === 'dead') return;
      this.tickFighter(this.player, dt, axes);
      for (const enemy of this.enemies) {
        if (enemy.state === 'dead') {
          this.advanceDefeat(enemy, dt);
          continue;
        }
        const input = enemy.controller.update(enemy, this, dt);
        this.tickFighter(enemy, dt, input);
        if (this.player.state === 'dead') break;
      }
      if (this.test) {
        const test = this.test;
        if (test.hp) this.tickFighter(test, dt, [0, 0]);
        else this.advanceDefeat(test, dt);
        if (test.state === 'idle' || (test.state === 'dead' && test.elapsed >= .72)) this.test = null;
      }
      this.enemies = this.enemies.filter(enemy => enemy.hp || enemy.elapsed < .84);
      this.refill();
      this.separateFighters();
      this.magic.tick(dt);
      if (!this.player.hp) return;
      for (const item of this.items) {
        item.cooldown = Math.max(0, item.cooldown - dt);
        if (item.cooldown || this.player.hp >= this.player.maxHp || V.length(V.sub(item.position, this.player.position)) > 0.69) continue;
        const amount = Math.min(this.player.maxHp - this.player.hp, rules.itemHeal);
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
