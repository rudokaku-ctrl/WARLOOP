(() => {
  'use strict';

  const { V, rotate, enemyMuzzle } = Warloop;
  const horizontal = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  const meleeHalfAngle = Math.acos(.53);
  const meleeDistance = ability => ability.range + .14;
  const chargeWidth = (actor, ability) => actor.stats.radius + ability.radius;

  class EnemyCombat {
    constructor(world) {
      this.world = world;
      this.shots = [];
      this.zones = [];
      this.effects = [];
      this.shake = 0;
    }

    ground(point) { return [point[0], this.world.heightAt(point[0], point[2]), point[2]]; }

    visible(actor, ability) {
      const to = V.add(this.world.player.position, [0,1.12,0]);
      return !this.world.magic.solid(enemyMuzzle(actor, ability), to);
    }

    start(actor, ability) {
      const { world } = this;
      const target = world.player.position.slice();
      const yaw = Math.atan2(target[0] - actor.position[0], actor.position[2] - target[2]);
      actor.yaw = yaw;
      const center = this.ground(['slam','melee'].includes(ability.id) ? actor.position : target);
      const marks = [center];
      for (let i = 1; i < (ability.zones ?? 1); i++) {
        const angle = yaw + i * 2.4;
        const distance = ability.radius * (ability.id === 'quake' ? .87 + .20 * i : 1.55 + .32 * i);
        marks.push(this.ground(V.add(center, [Math.cos(angle)*distance,0,Math.sin(angle)*distance])));
      }
      actor.action = { ability, target, marks, yaw, hit: false };
      if (actor.kind === 'worm' && actor.burrowed) actor.emergeAt = world.clock;
      actor.enter('swing', ability.windup);
      actor.abilityReady = world.clock + ability.cooldown;
      actor.abilityIndex = (actor.stats.abilities.indexOf(ability) + 1) % actor.stats.abilities.length;
    }

    reach(actor, ability) {
      const target = this.world.player;
      return horizontal(actor.position, target.position) <= ability.range &&
        Math.abs(actor.position[1] - target.position[1]) < 1.15 * actor.stats.size && this.visible(actor, ability);
    }

    emit(actor, position, radius, style, keep = .65) {
      if (this.effects.length >= 30) this.effects.shift();
      this.effects.push({ actor, position, radius, style, ability: actor.action?.ability.id, age: 0, keep });
    }

    hit(actor) {
      this.world.magic.damage(actor, this.world.player, actor.stats.damage, false);
    }

    release(actor) {
      const { ability, target, marks, yaw } = actor.action;
      const { id, radius, effect } = ability;
      const player = this.world.player;
      this.world.events.sound(actor.stats.sound);
      if (ability.shake && horizontal(player.position, marks[0]) < radius + 10) this.shake = Math.max(this.shake, ability.shake);
      if (id === 'charge') {
        actor.enter('rush', ability.length / ability.speed);
        return;
      }
      if (id === 'melee') {
        const direction = V.sub(player.position, actor.position);
        direction[1] = 0;
        if (this.reach(actor, { ...ability, range: meleeDistance(ability) }) &&
            V.dot(rotate([0,0,-1],yaw), V.unit(direction)) > Math.cos(meleeHalfAngle)) this.hit(actor);
        this.emit(actor,this.ground(V.add(actor.position,rotate([0,0,-ability.range*.76],yaw))),radius,effect,.36);
      } else if (ability.speed) {
        const source = enemyMuzzle(actor, ability), count = ability.shots ?? 1;
        const forward = V.unit(V.sub(V.add(target,[0,1.1,0]),source));
        for (let i = 0; i < count && this.shots.length < 48; i++) {
          const angle = ability.spread ? ability.spread * (2*i/(count-1)-1) : 0;
          this.shots.push({ actor, position: source, velocity: V.scale(rotate(forward,angle),ability.speed),
            radius, remaining: ability.range / ability.speed, effect, arrow: id === 'arrow' });
        }
        this.emit(actor,source,radius * 2,effect,.4);
      } else {
        for (const mark of marks) {
          this.emit(actor,mark,radius,effect,actor.stats.tier >= 5 ? 1.30 : .85);
          if (ability.linger && this.zones.length < 12) this.zones.push({ actor, mark, radius, remaining: ability.linger, effect });
        }
        if (marks.some(mark => horizontal(player.position,mark) < radius + .30 &&
            Math.abs(player.position[1]-mark[1]) < (id === 'pillars' ? 9 : 1.6))) this.hit(actor);
        if (id === 'eruption') actor.surfaceUntil = this.world.clock + 2.7;
      }
      actor.enter('recover', actor.stats.recovery);
    }

    tick(dt) {
      this.shake = Math.max(0,this.shake - dt * .24);
      this.effects = this.effects.filter(effect => (effect.age += dt) < effect.keep);
      this.zones = this.zones.filter(zone => {
        zone.remaining -= dt;
        const player = this.world.player;
        if (zone.remaining > 0 && horizontal(zone.mark,player.position) <= zone.radius &&
            Math.abs(zone.mark[1] - player.position[1]) < 1.1) player.chilledUntil = this.world.clock + .12;
        return zone.remaining > 0;
      });
      this.shots = this.shots.filter(shot => {
        const end = V.add(shot.position,V.scale(shot.velocity, Math.min(dt, shot.remaining)));
        const { contact, victim } = this.world.magic.trace(shot.actor,shot.position,end,shot.radius);
        if (contact) {
          this.emit(shot.actor,contact.point,shot.radius * 3,shot.effect,.43);
          if (victim === this.world.player) this.hit(shot.actor);
          return false;
        }
        shot.position = end;
        shot.remaining -= dt;
        return shot.remaining > 0;
      });
    }

    clear() {
      this.shots.length = this.zones.length = this.effects.length = 0;
      this.shake = 0;
    }
  }
  Object.assign(Warloop, { EnemyCombat, meleeHalfAngle, meleeDistance, chargeWidth });
})();
