(() => {
  'use strict';

  const { clamp, V, rotate, rules, spells, aimOrigin } = Warloop;
  const trainingAI = { limit: 8, reaction: [.22, .46], turnSpeed: 3.6, approach: .69, reach: 13 };
  const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

  class EnemyController {
    constructor(settings = trainingAI, random = Math.random) {
      this.settings = settings;
      this.random = random;
      this.thinkIn = 0;
      this.side = random() < .5 ? -1 : 1;
      this.target = null;
    }

    update(actor, world, dt) {
      const { magic, collision } = world, settings = this.settings;
      if (actor.state === 'dead') return [0, 0];
      this.thinkIn -= dt;
      const choose = this.thinkIn <= 0 || !this.target?.hp;
      if (choose) {
        this.thinkIn = settings.reaction[0] + this.random() * (settings.reaction[1] - settings.reaction[0]);
        this.target = magic.targets(actor).reduce((nearest, candidate) => {
          const distance = V.length(V.sub(candidate.position, actor.position));
          return !nearest || distance < nearest.distance ? { candidate, distance } : nearest;
        }, null)?.candidate;
      }
      const target = this.target;
      if (!target || actor.staggered) return [0, 0];
      const [x, y, z] = actor.position;
      const [dx, dy, dz] = V.sub(target.position, actor.position);
      const distance = Math.hypot(dx, dz);
      const facing = angleDelta(actor.yaw, Math.atan2(dx, -dz));
      actor.yaw += clamp(facing, -settings.turnSpeed * dt, settings.turnSpeed * dt);
      const pitch = clamp(Math.atan2(dy - .22, Math.max(.3, distance)), -.6, .6);
      actor.pitch += clamp(pitch - actor.pitch, -dt * 2, dt * 2);
      if (actor.slow) return [0, 0];

      if (choose && distance <= settings.reach && Math.abs(facing) < .37) {
        const spellsInRange = Object.keys(spells).filter(id =>
          distance <= (id === 'burst' ? spells.burst.radius : spells[id].range) && actor.cooldowns[id] <= 0);
        if (spellsInRange.length) {
          const first = Math.floor(this.random() * spellsInRange.length);
          for (let i = 0; i < spellsInRange.length; i++) {
            const id = spellsInRange[(i + first) % spellsInRange.length];
            const eye = aimOrigin(actor);
            const forward = V.unit(V.sub(target.position, eye));
            const view = id === 'ice' ? { eye, forward } : undefined;
            if (id === 'fire' && magic.solid(eye, V.add(target.position, [0, 1.15, 0]))) continue;
            if (magic.cast(actor, id, view)) return [0, 0];
          }
        }
      }

      const local = rotate(V.unit([dx, 0, dz]), -actor.yaw);
      const wall = collision.cast([x, z], [dx / (distance || 1), dz / (distance || 1)], y);
      if (wall && wall.part.top - y > rules.jumpMaxRise) return [this.side * .68, .15];
      if (distance < 3.7) return [this.side * .5, distance < 1.8 ? -.38 : .12];
      return [local[0] * settings.approach, -local[2] * settings.approach];
    }
  }

  Object.assign(Warloop, { EnemyController, trainingAI });
})();
