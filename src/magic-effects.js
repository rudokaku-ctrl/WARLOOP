(() => {
  'use strict';

  const { V, spells, spellHands, clamp, smooth } = Warloop;
  const white = [1, .98, .89];
  const turn = Math.PI * 2;
  const polar = (center, radius, angle, height = 0) =>
    V.add(center, [Math.cos(angle) * radius, height, Math.sin(angle) * radius]);

  function triangle(vertices, a, b, c, color, alpha) {
    vertices.push(...a, ...color, alpha, ...b, ...color, alpha, ...c, ...color, alpha);
  }

  function halo(vertices, center, radius, width, color, alpha, height = .075, surface) {
    const sides = 30;
    const inner = Math.max(0, radius - width);
    const point = (r, angle) => {
      const p = polar(center, r, angle, height);
      if (surface) p[1] = surface(p[0], p[2]) + height;
      return p;
    };
    for (let i = 0; i < sides; i++) {
      const a = i * turn / sides, b = (i + 1) * turn / sides;
      const p = point(radius, a), q = point(radius, b), r = point(inner, b), s = point(inner, a);
      triangle(vertices, p, q, r, color, alpha);
      triangle(vertices, p, r, s, color, alpha);
    }
  }

  function crystal(vertices, center, width, height, color, alpha, angle = .4) {
    const top = V.add(center, [0, height, 0]), bottom = V.add(center, [0, -height * .66, 0]);
    const points = Array.from({ length: 4 }, (_, i) => polar(center, width, angle + i * turn / 4));
    for (let i = 0; i < points.length; i++) {
      const next = (i + 1) % points.length;
      triangle(vertices, top, points[i], points[next], i % 2 ? color : V.lerp(color, white, .34), alpha);
      triangle(vertices, bottom, points[next], points[i], color, alpha);
    }
  }

  function lightning(vertices, position, color, alpha, seed) {
    let last = V.add(position, [.45, 6.8, .15]);
    for (let i = 1; i <= 7; i++) {
      const height = (7 - i) * .85;
      const point = V.add(position, [Math.sin(seed + i * 7.9) * height * .085, height, Math.sin(seed + i * 13.1) * height * .085]);
      const side = [.038 + alpha * .035, 0, .025];
      const a = V.sub(last, side), b = V.add(last, side), c = V.add(point, side), d = V.sub(point, side);
      triangle(vertices, a, b, c, color, alpha);
      triangle(vertices, a, c, d, white, alpha);
      triangle(vertices, last, V.add(point, [0, .09, .09]), point, color, alpha * .65);
      if (i === 3 || i === 5) triangle(vertices, last, point,
        V.add(point, [Math.sin(i + seed) * .8, -.65, Math.cos(i + seed) * .55]), color, alpha * .40);
      last = point;
    }
  }

  function magicEffects(vertices, world) {
    const { magic, clock } = world;
    vertices.length = 0;
    for (const actor of [world.player, ...world.enemies, world.test]) {
      if (!actor?.casting) continue;
      const spell = spells[actor.spell];
      const phase = clamp(actor.elapsed / actor.duration, 0, 1);
      const intensity = actor.state === 'casting' ? smooth(phase) : 1 - smooth(phase);
      if (intensity < .07) continue;
      const hands = spellHands(actor);
      for (const position of actor.spell === 'fire' || actor.spell === 'thunder' ? hands.slice(0, 1) : hands) {
        const radius = (.075 + .14 * intensity) * (1 + .07 * Math.sin(clock * 20));
        crystal(vertices, position, radius, radius * 1.21, spell.color, .71 * intensity, clock * 5);
        crystal(vertices, position, radius * .51, radius * .59, white, .85 * intensity, -clock * 7);
      }
    }
    for (const shot of magic.projectiles) {
      const point = shot.position, color = spells.fire.color;
      crystal(vertices, point, shot.spell.radius, shot.spell.radius * 1.16, color, .94, clock * 9);
      crystal(vertices, point, .095, .117, [1, .82, .31], .98, -clock * 11);
      const direction = V.unit(shot.velocity);
      for (let i = 1; i <= 5; i++) {
        const trail = V.add(V.sub(point, V.scale(direction, i * .12)),
          [Math.sin(clock * 27 + i * 4) * i * .018, Math.cos(clock * 23 + i * 5) * i * .018, 0]);
        crystal(vertices, trail, .095 - i * .012, .10 - i * .011, color, .52 - i * .075, clock * 4 + i);
      }
    }
    for (const field of magic.fields) {
      const { radius, color } = field.spell;
      const fade = clamp(field.remaining / .62, 0, 1);
      const phase = clock - field.start;
      const surface = (x, z) => magic.fieldHeight(field, x, z);
      halo(vertices, field.position, radius, radius, color, .21 * fade, .032, surface);
      halo(vertices, field.position, radius, .065, color, .83 * fade, .057, surface);
      halo(vertices, field.position, radius * .83, .025, white, (.25 + .08 * Math.sin(phase * 5)) * fade, .042, surface);
      for (let i = 0; i < 10; i++) {
        const angle = i * 2.399;
        const point = polar(field.position, radius * (.32 + .062 * i), angle, .095);
        point[1] = surface(point[0], point[2]) + .095;
        crystal(vertices, point, .085 + (i % 3) * .035, .19 + (i % 4) * .055, color, .68 * fade, angle);
        crystal(vertices, polar(point, .10, phase + i, .24 + .12 * Math.sin(phase * 2 + i)),
          .042, .065, color, .31 * fade, angle);
      }
    }
    for (const { id, position, source, time, spell } of magic.effects) {
      const age = clamp((clock - time) / spell.effectTime, 0, 1);
      const fade = (1 - age) ** 1.4, color = spell.color;
      if (id === 'thunder') {
        lightning(vertices, position, color, fade, time * 11 + Math.floor(age * 7));
        crystal(vertices, source, .23, .31, color, .64 * fade, clock * 6);
        crystal(vertices, position, .27, .48, white, fade, clock * 3);
      } else if (id === 'burst') {
        const radius = spell.radius * Math.min(1, .09 + age * 1.55);
        halo(vertices, position, radius, .15, color, .88 * fade);
        halo(vertices, position, radius * .9, .075, white, fade, .19);
        halo(vertices, position, spell.radius, .035, color, .33 * fade, .045);
        for (let i = 0; i < 9; i++) crystal(vertices, polar(position, radius, i * turn / 9, .22 + age * .29),
          .105, .16, color, fade * .65, i + clock);
      } else {
        halo(vertices, position, .19 + age * .78, .06, color, .65 * fade, .018);
        for (let i = 0; i < 9; i++) {
          const point = polar(position, .08 + age * (.53 + i * .03), i * turn / 9, age * (.27 + (i % 3) * .13));
          crystal(vertices, point, .12 * fade, .22 * fade, i % 2 ? color : [1, .64, .13], .87 * fade, i);
        }
      }
    }
    const glow = world.player.hp ? clamp(world.progression.choice ? 1 : 1 - (clock - world.levelFlash) / .85, 0, 1) : 0;
    if (glow > 0) {
      const center = world.player.position;
      const gold = [1,.80,.34];
      halo(vertices,center,1.18-.33*glow,.073,gold,glow*.83);
      halo(vertices,center,.91,.044,white,glow*.52,.36);
      for (let i=0;i<8;i++) crystal(vertices,polar(center,.84,i*turn/8+clock,.30+i*.20),
        .056,.19,gold,glow*.65,clock+i);
    }
  }

  Warloop.magicEffects = magicEffects;
})();
