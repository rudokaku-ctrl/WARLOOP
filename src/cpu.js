(() => {
  'use strict';

  const { clamp, V, rotate, rules } = Warloop;

  class EnemyController {
    constructor() {
      this.side = Math.random() < .5 ? -1 : 1;
    }

    update(actor, world, dt) {
      const target = world.player, { collision } = world;
      const [x, y, z] = actor.position;
      const [dx, dy, dz] = V.sub(target.position, actor.position);
      const distance = Math.hypot(dx, dz);
      if (!target.hp || actor.staggered || distance > actor.stats.notice) return [0, 0];
      const wanted = Math.atan2(dx, -dz);
      const facing = Math.atan2(Math.sin(wanted - actor.yaw), Math.cos(wanted - actor.yaw));
      actor.yaw += clamp(facing, -3.6 * dt, 3.6 * dt);
      if (actor.state !== 'idle') return [0, 0];
      if (distance <= actor.stats.reach && Math.abs(dy) < 1.15 && Math.abs(facing) < .42 &&
          world.soldierCanReach(actor)) {
        actor.enter('swing', actor.stats.windup);
        return [0, 0];
      }
      const local = rotate([dx / (distance || 1), 0, dz / (distance || 1)], -actor.yaw);
      const wall = collision.cast([x, z], [dx / (distance || 1), dz / (distance || 1)], y);
      if (wall && wall.part.top - y > rules.jumpMaxRise) return [this.side * .78, .26];
      return [local[0], -local[2]];
    }
  }

  Warloop.EnemyController = EnemyController;
})();
