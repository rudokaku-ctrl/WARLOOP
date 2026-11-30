(() => {
  'use strict';

  const { V, spells, body, dummyBody, hitBox, firstContact, spellHands, aimOrigin, aimDirection, rules, clamp } = Warloop;
  const chest = target => V.add(target.position, [0, 1.18, 0]);

  function pointSweep(from, to, radius, spacing = Math.max(.08, radius * .8)) {
    const count = Math.max(1, Math.ceil(V.length(V.sub(to, from)) / spacing));
    return Array.from({ length: count + 1 }, (_, i) => {
      const point = V.lerp(from, to, i / count);
      return { a: point, b: point, radius };
    });
  }

  class Magic {
    constructor(world) {
      this.world = world;
      this.projectiles = [];
      this.fields = [];
      this.effects = [];
      this.lastImpact = null;
    }

    stats(actor, id) {
      return actor === this.world.player ? this.world.progression.spellStats(id) : spells[id];
    }

    targets(actor, dummies = false) {
      const { player, enemies, test } = this.world;
      const targets = [player, ...enemies];
      if (test) targets.push(test);
      if (dummies && actor === player) targets.push(...this.world.dummies);
      return targets.filter(target => target !== actor && target.hp > 0);
    }

    solid(from, to, radius = .015) {
      const samples = pointSweep(from, to, radius, .10);
      const contact = this.world.spellCollision.firstContact(samples);
      const ground = this.groundContact(samples);
      return ground && (!contact || ground.order < contact.order) ? ground : contact;
    }

    groundContact(samples) {
      const heightAt = this.world.heightAt;
      const gap = ({ a, radius }) => a[1] - radius - heightAt(a[0], a[2]);
      for (let i = 0; i < samples.length; i++) {
        const end = samples[i];
        if (gap(end) > 0) continue;
        const start = samples[Math.max(0, i - 1)];
        let low = 0, high = 1;
        for (let j = 0; j < 6; j++) {
          const t = (low + high) / 2;
          if (gap({ a: V.lerp(start.a, end.a, t), radius: end.radius }) > 0) low = t;
          else high = t;
        }
        const center = V.lerp(start.a, end.a, high);
        const [x,,z] = center;
        return { order: i ? i - 1 + high : 0, point: [x, heightAt(x,z), z], normal: [0,1,0], capsule: { a: center } };
      }
      return null;
    }

    closestVisible(actor, view) {
      const origin = view?.eye ?? aimOrigin(actor);
      const forward = view?.forward ?? aimDirection(actor);
      const right = V.unit(V.cross(forward, [0, 1, 0]));
      const up = V.cross(right, forward);
      const vertical = Math.tan(29 * Math.PI / 180);
      const horizontal = vertical * (view?.aspect ?? 1.6);
      const range = this.stats(actor, 'thunder').range;
      const candidates = this.targets(actor).map(target => ({ target, distance: V.length(V.sub(target.position, actor.position)) }))
        .filter(({ distance }) => distance <= range).sort((a, b) => a.distance - b.distance);
      for (const { target } of candidates) {
        const point = chest(target);
        const offset = V.sub(point, origin);
        const depth = V.dot(offset, forward);
        if (depth <= .06 || Math.abs(V.dot(offset, right)) > depth * horizontal ||
            Math.abs(V.dot(offset, up)) > depth * vertical) continue;
        if (!this.solid(origin, point) && (!view || !this.solid(aimOrigin(actor), point))) return target;
      }
      return null;
    }

    groundTarget(actor, range, view) {
      const from = view?.eye ?? aimOrigin(actor), forward = view?.forward ?? aimDirection(actor);
      const distance = range + V.length(V.sub(from, actor.position));
      const projected = V.add(from, V.scale(forward, distance));
      const [x, , z] = actor.position;
      const reach = V.sub(projected, [x, projected[1], z]);
      const limit = Math.min(1, range / Math.max(.01, V.length(reach)));
      const end = [clamp(x + reach[0] * limit, -rules.fieldLimit, rules.fieldLimit),
        from[1] + (projected[1] - from[1]) * limit, clamp(z + reach[2] * limit, -rules.fieldLimit, rules.fieldLimit)];
      const contact = this.solid(from, end);
      if (contact?.normal[1] > .55) return contact.point;
      const [gx, , gz] = contact?.capsule.a ?? end;
      const floor = this.solid([gx, end[1] + .18, gz], [gx, 0, gz]);
      return floor?.normal[1] > .55 ? floor.point : [gx, this.world.heightAt(gx,gz), gz];
    }

    cast(actor, id, view) {
      if (actor === this.world.player && !this.world.progression.slots.includes(id)) return false;
      const spell = spells[id] && this.stats(actor, id);
      if (!spell || actor.state !== 'idle' || actor.cooldowns[id] > 0) return false;
      const sight = id === 'thunder' || id === 'ice' ? (typeof view === 'function' ? view() : view) : null;
      const target = id === 'thunder' ? this.closestVisible(actor, sight) : null;
      if (id === 'thunder' && !target) {
        if (!actor.id) this.world.events.notice('視界内に雷の対象がいません');
        return false;
      }
      actor.spell = id;
      actor.target = target;
      actor.castPoint = id === 'ice' ? this.groundTarget(actor, spell.range, sight) : null;
      actor.castView = id === 'fire' ? view : null;
      actor.enter('casting', spell.windup);
      return true;
    }

    fireAim(actor, range) {
      const view = typeof actor.castView === 'function' ? actor.castView() : actor.castView;
      const from = view?.eye ?? aimOrigin(actor), forward = view?.forward ?? aimDirection(actor);
      const distance = forward[1] < 0 ? Math.min(range, from[1] / -forward[1]) : range;
      const far = V.add(from, V.scale(forward, distance));
      if (!view) return far;
      const { contact } = this.trace(actor, from, far, .018);
      return contact?.point ?? far;
    }

    release(actor) {
      const id = actor.spell, spell = this.stats(actor, id);
      const [source] = spellHands(actor);
      actor.enter('release', spell.recovery);
      if (id === 'thunder' && !actor.target?.hp) return;
      actor.cooldowns[id] = spell.cooldown;
      this.world.events.sound(id);
      switch (id) {
        case 'fire': {
          const aim = this.fireAim(actor, spell.range);
          const vector = V.sub(aim, source);
          const velocity = V.scale(V.length(vector) > .02 ? V.unit(vector) : aimDirection(actor), spell.speed);
          this.projectiles.push({ actor, position: source, velocity, spell, remaining: spell.range / spell.speed });
          break;
        }
        case 'thunder': {
          const point = chest(actor.target);
          this.effect(id, point, source);
          this.damage(actor, actor.target, spell.damage);
          break;
        }
        case 'ice':
          this.fields.push({ actor, position: actor.castPoint, spell, start: this.world.clock, remaining: spell.duration, pulse: 0 });
          break;
        case 'burst':
          this.effect(id, actor.position, null, spell);
          for (const target of this.inArea(actor, actor.position, spell.radius, spell.height)) {
            this.damage(actor, target, spell.damage);
          }
          break;
      }
    }

    inArea(actor, center, radius, height, surface) {
      const contains = (position, padding = 0) => {
        const [x, y, z] = V.sub(position, center);
        const above = surface ? position[1] - surface(position[0], position[2]) : y;
        return Math.abs(above) <= height + padding && x * x + z * z <= (radius + padding) ** 2;
      };
      return this.targets(actor, true).filter(target => {
        if (target.burrowed) return false;
        if (target.stats?.rig !== 'serpent') return contains(target.position);
        return Warloop.serpentPoints(target, this.world.clock, 15).some((point,i) =>
          contains(point, 2.52 * (1 - i / 21)));
      });
    }

    fieldHeight(field, x, z) {
      const [fx, fy, fz] = field.position;
      const ground = this.world.heightAt(x, z);
      return fy - this.world.heightAt(fx, fz) > .10 ? Math.max(fy, ground) : ground;
    }

    effect(id, position, source, spell = spells[id]) {
      const time = this.world.clock;
      if (this.effects.length >= 24) this.effects.shift();
      this.effects.push({ id, position, source, time, spell });
      this.lastImpact = { id, position, time };
    }

    damage(actor, target, amount, stagger = true) {
      if (!target.hp) return;
      const before = target.hp;
      const damage = Math.max(1,Math.round(amount*(1-(target.stats?.armor ?? 0))));
      if (target.receiveDamage) target.receiveDamage(damage, stagger);
      else target.hit(amount);
      const playerHit = target === this.world.player;
      if (target.hp < before) this.world.events.damage(target.position, before-target.hp, playerHit ? 'hurt' : 'hit');
      if (!playerHit && stagger) this.world.events.sound('hit');
      if (!target.hp) this.world.defeated(actor, target);
    }

    trace(actor, from, to, radius) {
      const { spellCollision, dummies } = this.world;
      const samples = pointSweep(from, to, radius, radius < .08 ? .10 : undefined);
      let contact = spellCollision.firstContact(samples), victim = null;
      const ground = this.groundContact(samples);
      if (ground && (!contact || ground.order < contact.order)) contact = ground;
      for (const target of this.targets(actor, true)) {
        const boxes = target.stats ? Warloop.enemyBoxes(target) : [hitBox(target,dummies.includes(target) ? dummyBody : body)];
        for (const box of boxes) {
          const hit = firstContact(samples, box);
          if (hit && (!contact || hit.order < contact.order)) {
            contact = hit;
            victim = target;
          }
        }
      }
      return { contact, victim };
    }

    tick(dt) {
      const { clock } = this.world;
      this.effects = this.effects.filter(effect => clock - effect.time < effect.spell.effectTime);
      this.projectiles = this.projectiles.filter(shot => {
        const fire = shot.spell;
        const end = V.add(shot.position, V.scale(shot.velocity, Math.min(dt, shot.remaining)));
        const { contact, victim } = this.trace(shot.actor, shot.position, end, fire.radius);
        if (contact) {
          this.effect('fire', contact.point);
          if (victim) this.damage(shot.actor, victim, fire.damage);
          return false;
        }
        shot.position = end;
        shot.remaining -= dt;
        return shot.remaining > 0;
      });
      this.fields = this.fields.filter(field => {
        const ice = field.spell;
        field.remaining -= dt;
        if (field.remaining <= 0) return false;
        field.pulse -= dt;
        const pulse = field.pulse <= 0;
        if (pulse) field.pulse += ice.tickInterval;
        const surface = (x, z) => this.fieldHeight(field, x, z);
        for (const target of this.inArea(field.actor, field.position, ice.radius, ice.height, surface)) {
          if (target.receiveDamage) target.chilledUntil = clock + dt * 1.5;
          if (pulse) this.damage(field.actor, target, ice.damage, false);
        }
        return true;
      });
    }
  }

  Warloop.Magic = Magic;
})();
