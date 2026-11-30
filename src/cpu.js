(() => {
  'use strict';
  const { V, clamp, rotate, rules } = Warloop;
  class EnemyController {
    constructor() { this.side = Math.random() < .5 ? -1 : 1; }

    update(actor, world, dt) {
      if (actor.state !== 'idle') return [0,0];
      const player = world.player, { collision, enemyCombat } = world;
      const [x,y,z] = actor.position, [dx,dy,dz] = V.sub(player.position,actor.position);
      const distance = Math.hypot(dx,dz);
      if (distance > actor.stats.notice) return [0,0];
      const yaw = Math.atan2(dx,-dz), facing = Math.atan2(Math.sin(yaw-actor.yaw),Math.cos(yaw-actor.yaw));
      actor.yaw += clamp(facing,-2.9 * dt / actor.stats.weight,2.9 * dt / actor.stats.weight);
      const abilities = actor.stats.abilities;
      if (world.clock >= actor.abilityReady && Math.abs(facing) < .47) {
        for (let i = 0; i < abilities.length; i++) {
          const ability = abilities[(actor.abilityIndex+i)%abilities.length];
          if (distance > ability.range) continue;
          if (ability.id === 'melee' && !enemyCombat.reach(actor,ability)) continue;
          if (ability.speed && ability.id !== 'charge' && !enemyCombat.visible(actor,ability)) continue;
          enemyCombat.start(actor,ability);
          return [0,0];
        }
      }
      if (actor.kind === 'kraken' || distance < actor.stats.radius + .9) return [0,0];
      const forward = [dx/(distance || 1),0,dz/(distance || 1)];
      const local = rotate(forward,-actor.yaw);
      const next = [forward[0],forward[2]];
      const wall = collision.cast([x,z],next,y,actor.stats.radius,actor.stats.height);
      if (wall && wall.part.top - y > rules.jumpMaxRise) return [this.side * .78,.21];
      const ranged = abilities.some(ability => ability.speed && ability.id !== 'charge');
      if (ranged && distance < Math.min(abilities[0].range * .64,16)) return [this.side * .64,distance < 4 ? -.60 : 0];
      return [local[0],-local[2]];
    }
  }
  Warloop.EnemyController = EnemyController;
})();
