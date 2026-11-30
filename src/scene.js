(() => {
  'use strict';

  const { V, rotate, place, Mesh, hex, combatAim, drawMage, spells, body, dummyBody,
    hitBox, clamp, mix, smooth, fenceParts, castleParts, rules, feedback } = Warloop;
  const paint = Object.fromEntries(Object.entries({
    dirt: 'a49a71', path: 'b4a27a', grass: '6e7950', shadow: '56613f', stone: '858a80',
    limestone: 'aeb1a0', timber: '6d4d37', wood: '946d47', cloth: 'aa5439', gold: 'efba65',
    straw: 'bca268', strawLight: 'dbc281', rope: '8c744c', pine: '405943', pineLight: '526846',
    leather: '503e31', boot: '362f2b', steel: '8c9c9f', edge: 'ced6cb', iron: '505f65',
    tabard: '2f5860', trim: 'd5ae61', dark: '20292b', cream: 'e1d4ac', mint: '99d0bb',
    attackDebug: 'ffad55', bodyDebug: 'b9ef7d',
    obstacleDebug: 'af92ed', movementDebug: 'f7d680', jumpDebug: 'f2e677',
    eyeDebug: '83e4ff', hitDebug: 'fff8b6',
  }).map(([name, color]) => [name, hex(color)]));

  function disk(mesh, x, y, z, rx, rz, color, sides = 28) {
    ring(mesh, [x, y, z], rx, rz, 0, color, sides);
  }

  function ring(mesh, center, rx, rz, inner, color, sides = 34) {
    const point = (a, scale) => V.add(center, [Math.cos(a) * rx * scale, 0, Math.sin(a) * rz * scale]);
    for (let i = 0; i < sides; i++) {
      const a = i / sides * Math.PI * 2, b = (i + 1) / sides * Math.PI * 2;
      if (inner) mesh.quad(point(a, 1), point(a, inner), point(b, inner), point(b, 1), color);
      else mesh.triangle(center, point(b, 1), point(a, 1), color);
    }
  }

  function pennant(mesh, x, z, color) {
    mesh.beam([x, 0, z], [x, 3.35, z], 0.06, paint.timber);
    mesh.beam([x - 0.53, 3.11, z], [x + 0.53, 3.11, z], 0.037, paint.wood);
    mesh.quad([x - 0.46, 3.10, z], [x - 0.46, 2.16, z - 0.15],
      [x + 0.46, 2.16, z - 0.15], [x + 0.46, 3.10, z], color);
    mesh.triangle([x - 0.46, 2.16, z - 0.15], [x, 1.86, z - 0.19], [x + 0.46, 2.16, z - 0.15], color);
    mesh.quad([x, 2.93, z - 0.04], [x - 0.16, 2.65, z - 0.078], [x, 2.41, z - 0.12],
      [x + 0.16, 2.65, z - 0.078], paint.trim);
    mesh.beam([x, 3.31, z], [x, 3.49, z], 0.09, paint.gold, 5, 0);
  }

  function tent(mesh, x, z, color) {
    const front = z + 1.8, back = z - 1.8;
    const a = [x, 2.62, front], b = [x, 2.62, back];
    mesh.quad([x - 1.8, 0.04, front], a, b, [x - 1.8, 0.04, back], color);
    mesh.quad([x + 1.8, 0.04, front], [x + 1.8, 0.04, back], b, a, color);
    mesh.triangle([x - 1.8, 0.04, front], a, [x + 1.8, 0.04, front], paint.cream);
    mesh.triangle([x - 0.69, 0.05, front + 0.01], [x + 0.69, 0.05, front + 0.01],
      [x, 1.76, front + 0.01], paint.dark);
    mesh.triangle([x - 1.8, 0.04, back], [x + 1.8, 0.04, back], b, color);
    mesh.beam(a, b, 0.045, paint.cream, 5);
  }

  function fieldMesh(world) {
    const mesh = new Mesh();
    let seed = 604;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const { cell, extent, routeX } = world.field;
    const point = (x,z) => [x,world.heightAt(x,z),z];
    for (let z = -extent; z < extent; z += cell) for (let x = -extent; x < extent; x += cell) {
      const route = Math.abs(x + cell / 2 - routeX(z)) < 2.45;
      const branch = Math.abs(z - 21 - Math.sin(x * .12) * 2) < 1.75 && x > -37 && x < 3;
      const clearing = (x - 4.85) ** 2 + (z + 3.6) ** 2 < 14;
      const test = world.mode === 'test';
      const grid = (x % 10 === 0 || z % 10 === 0);
      const color = test ? (grid ? paint.pineLight : paint.grass) : route || branch || clearing ? paint.dirt : paint.grass;
      const tint = V.scale(color, .955 + random() * .075 + .057 * Math.sin(x * .38 + z * .21));
      mesh.quad(point(x,z), point(x,z+cell), point(x+cell,z+cell), point(x+cell,z), tint);
    }
    if (world.mode === 'test') {
      for (const [x,,z] of world.dummies.map(dummy => dummy.position)) {
        ring(mesh,[x,.025,z],.72,.72,.91,paint.cream);
      }
      ring(mesh,[0,.027,3.5],3.1,3.1,.974,paint.mint);
      for (let i=1;i<=4;i++) ring(mesh,[0,.024,3.5],i*10,i*10,.991,paint.pineLight,48);
      return mesh;
    }
    for (let i = 0; i < 20; i++) {
      const angle = i / 20 * Math.PI * 2;
      mesh.stone([101 * Math.sin(angle), -1, 101 * Math.cos(angle)], [29 + random() * 24, 8 + random() * 8, 25 + random() * 24],
        V.scale(paint.pineLight, 1.04 + random() * .26), i);
    }
    for (let i = 0; i < 156; i++) {
      const angle = i * .618 * Math.PI * 2;
      const distance = 19 + random() * 91;
      const x = Math.sin(angle) * distance, z = Math.cos(angle) * distance;
      if (Math.abs(x - routeX(z)) < 4) continue;
      const y = world.heightAt(x,z), h = 2.9 + random() * 4.7;
      mesh.beam([x,y,z],[x,y+h*.58,z],h*.035,paint.timber,5);
      for (let tier = 0; tier < 3; tier++) mesh.beam([x,y+h*(.25+tier*.21),z],[x,y+h*(.70+tier*.15),z],
        h*(.26-tier*.06),tier === 2 ? paint.pineLight : paint.pine,6,0);
    }
    for (let i = 0; i < 2250; i++) {
      const x = (random() - .5) * 175, z = (random() - .5) * 175;
      if (Math.abs(x - routeX(z)) < 2.9 || (x - 5) ** 2 + (z + 3) ** 2 < 19) continue;
      const y = world.heightAt(x,z), h = .06 + random() * .19, t = random() * .08;
      const color = V.lerp(paint.pineLight,paint.straw,random()*.47);
      mesh.triangle([x-.035,y+.005,z],[x+t,y+h,z+t],[x+.032,y+.005,z],color);
    }
    for (const block of world.terrain) {
      const { x, z, width: w, depth: d, height: h, kind, base = 0 } = block;
      disk(mesh, x, base + .014, z, w * 0.66, d * 0.68, paint.shadow);
      if (kind === 'rock' || kind === 'boulder') {
        mesh.stone([x, base, z], [w * 1.04, h, d * 1.04], paint.stone, x);
      } else if (kind === 'step') {
        mesh.box([x, base + h / 2, z], [w, h, d], paint.stone);
        mesh.box([x, base + h - 0.032, z], [w, 0.064, d], paint.limestone);
        for (let seam = x - w / 2 + 0.55; seam < x + w / 2 - 0.12; seam += 0.58) {
          mesh.box([seam, base + h * .44, z + d / 2], [0.022, h * 0.77, 0.013], paint.iron);
        }
      } else {
        for (const part of fenceParts(block)) {
          mesh.box([part.x, (part.bottom + part.top) / 2, part.z],
            [part.width, part.top - part.bottom, part.depth], part.bottom === 0 ? paint.timber : paint.wood);
        }
      }
    }
    for (const [x, , z] of world.dummies.map(dummy => dummy.position)) {
      disk(mesh, x, 0.016, z, 0.57, 0.57, paint.path);
      ring(mesh, [x, 0.021, z], 0.60, 0.60, 0.93, paint.cream);
    }
    for (const { position: [x, y, z] } of world.items) {
      ring(mesh, [x, y + .024, z], 0.43, 0.43, 0.88, paint.mint);
    }
    pennant(mesh, -2.9, -3.7, paint.tabard);
    pennant(mesh, 2.9, -5.65, paint.cloth);
    pennant(mesh, 7.14, -5.57, paint.cloth);
    tent(mesh, 12.7, -17.7, paint.cream);
    tent(mesh, 16.8, -18.7, paint.cloth);
    tent(mesh, -13.5, -16.5, paint.tabard);
    for (const part of castleParts()) {
      if (part.shape === 'box') mesh.box(part.center, part.size, paint[part.paint], part.yaw);
      else mesh.beam(part.a, part.b, part.radius, paint[part.paint], part.sides, part.topRadius);
    }
    return mesh;
  }

  const dummyModel = new Mesh();
  dummyModel.beam([0,0,0], [0,1.68,0], 0.085, paint.timber, 6);
  dummyModel.beam([-0.62,1.31,0], [0.62,1.31,0], 0.095, paint.straw, 7);
  dummyModel.beam([0,0.70,0], [0,1.41,0], 0.30, paint.straw, 8, 0.39, 0.73);
  dummyModel.beam([0,1.41,0], [0,1.55,0], 0.39, paint.strawLight, 8, 0.17, 0.73);
  dummyModel.beam([0,1.53,0], [0,1.85,0], 0.19, paint.strawLight, 8, 0.16, 0.91);
  dummyModel.beam([0,1.83,0], [0,1.99,0], 0.27, paint.timber, 9, 0.13);
  dummyModel.beam([0,0.93,0], [0,0.98,0], 0.329, paint.rope, 8, 0.336, 0.75);
  dummyModel.beam([0,1.17,0], [0,1.17,0.285], 0.205, paint.wood, 12, 0.198);
  dummyModel.beam([0,1.17,0.282], [0,1.17,0.294], 0.124, paint.cloth, 12);
  dummyModel.beam([0,1.17,0.293], [0,1.17,0.301], 0.049, paint.cream, 10);

  const pack = new Mesh();
  pack.box([0, 0.20, 0], [0.36, 0.28, 0.28], paint.cream);
  pack.box([0, 0.342, 0], [0.38, 0.047, 0.30], paint.mint);
  pack.box([0, 0.23, 0.144], [0.15, 0.044, 0.009], paint.tabard);
  pack.box([0, 0.23, 0.147], [0.044, 0.15, 0.009], paint.tabard);
  pack.beam([0,0.337,0], [0,0.43,0], 0.075, paint.mint, 7, 0.043);

  function shadow(mesh, position, width, depth) {
    disk(mesh, position[0], position[1] + .028, position[2], width, depth, paint.shadow, 16);
  }

  function actorMesh(mesh, actor, clock, first, detailed = true, heightAt) {
    if (!first && !actor.burrowed) {
      const size=actor.stats?.radius ?? .43;
      const [x,y,z]=actor.position;
      shadow(mesh,[x,actor.stats?.flight ? heightAt(x,z) : y,z],size*(actor.state === 'dead' ? 1.3 : 1),size*.87);
    }
    if (actor.stats) Warloop.drawEnemy(mesh,actor,clock,detailed);
    else drawMage(mesh, actor, first, clock, detailed);
  }

  function fighterOutline(lines, actor) {
    if (!actor.hp) return;
    for (const box of actor.stats ? Warloop.enemyBoxes(actor) : [hitBox(actor,body)]) outline(lines,box,paint.bodyDebug);
  }

  function line(result, a, b, color) {
    result.push(...a, 0, 1, 0, ...color, ...b, 0, 1, 0, ...color);
  }

  function cross(lines, point, size, color) {
    for (let i = 0; i < 3; i++) {
      const offset = [0, 0, 0];
      offset[i] = size;
      line(lines, V.sub(point, offset), V.add(point, offset), color);
    }
  }

  function outline(result, volume, color) {
    const points = Array.from({ length: 8 }, (_, i) => volume.toWorld(volume.center.map((center, axis) =>
      center + volume.half[axis] * (i & (1 << axis) ? 1 : -1))));
    for (let i = 0; i < points.length; i++) {
      for (const bit of [1, 2, 4]) {
        if ((i & bit) === 0) line(result, points[i], points[i | bit], color);
      }
    }
  }

  function movementOutline(lines, world) {
    const [x, y, z] = world.player.position;
    const ring = Array.from({ length: 16 }, (_, i) => {
      const angle = i * Math.PI / 8;
      return [x + Math.cos(angle) * rules.radius, y + 0.01, z + Math.sin(angle) * rules.radius];
    });
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const top = point => V.add(point, [0, rules.height, 0]);
      line(lines, a, b, paint.movementDebug);
      line(lines, top(a), top(b), paint.movementDebug);
      if (i % 4 === 0) line(lines, a, top(a), paint.movementDebug);
    }
    for (const part of world.collision.parts) {
      if (Math.hypot(part.block.x - x, part.block.z - z) > 9) continue;
      const { top, bottom, profiles } = part;
      if (profiles.length === 1) {
        const { points } = profiles[0];
        for (let i = 0; i < points.length; i++) {
          const [ax, az] = points[i], [bx, bz] = points[(i + 1) % points.length];
          line(lines, [ax, bottom, az], [bx, bottom, bz], paint.obstacleDebug);
          line(lines, [ax, top, az], [bx, top, bz], paint.obstacleDebug);
          line(lines, [ax, bottom, az], [ax, top, az], paint.obstacleDebug);
        }
      } else {
        // These rings are sections of the actual collision hull at the player's foot height.
        const points = world.collision.shape(part, y).points;
        const foot = clamp(y, bottom, top) + 0.015;
        for (let i = 0; i < points.length; i++) {
          const [ax, az] = points[i], [bx, bz] = points[(i + 1) % points.length];
          line(lines, [ax, foot, az], [bx, foot, bz], paint.obstacleDebug);
        }
      }
    }
    if (world.jumpProbe) {
      const { start, end, hit } = world.jumpProbe;
      const from = V.add(start, [0, rules.jumpMinRise, 0]);
      const to = V.add(end, [0, rules.jumpMinRise, 0]);
      const forward = V.unit(V.sub(to, from));
      const side = [forward[2], 0, -forward[0]];
      const color = hit ? paint.jumpDebug : paint.movementDebug;
      line(lines, from, to, color);
      for (const sign of [-1, 1]) {
        const offset = V.scale(side, sign * rules.radius);
        line(lines, V.add(from, offset), V.add(to, offset), color);
      }
      let last = V.add(to, V.scale(side, rules.radius));
      for (let step = 1; step <= 8; step++) {
        const angle = step * Math.PI / 8;
        const next = V.add(to, V.scale(V.add(V.scale(side, Math.cos(angle)), V.scale(forward, Math.sin(angle))), rules.radius));
        line(lines, last, next, color);
        last = next;
      }
    }
    if (world.jumpPath) {
      for (let i = 1; i < world.jumpPath.length; i++) {
        line(lines, world.jumpPath[i - 1], world.jumpPath[i], paint.jumpDebug);
      }
    }
  }

  function capsuleOutline(lines, { a, b, radius }, color) {
    const direction = V.unit(V.sub(b, a));
    const tangent = V.unit(V.cross(direction, Math.abs(direction[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]));
    const bitangent = V.cross(tangent, direction);
    const sides = 12;
    const points = Array.from({ length: sides }, (_, i) => {
      const theta = i * 2 * Math.PI / sides;
      return V.add(V.scale(tangent, Math.cos(theta) * radius), V.scale(bitangent, Math.sin(theta) * radius));
    });
    for (let i = 0; i < points.length; i++) {
      const p = points[i], q = points[(i + 1) % points.length];
      line(lines, V.add(a, p), V.add(a, q), color);
      line(lines, V.add(b, p), V.add(b, q), color);
      if (i % 3 !== 0) continue;
      line(lines, V.add(a, p), V.add(b, p), color);
      for (const [center, sign] of [[a, -1], [b, 1]]) {
        let previous = V.add(center, p);
        for (let step = 1; step <= 4; step++) {
          const angle = step * Math.PI / 8;
          const next = V.add(center, V.add(V.scale(p, Math.cos(angle)), V.scale(direction, sign * radius * Math.sin(angle))));
          line(lines, previous, next, color);
          previous = next;
        }
      }
    }
  }

  function sceneMesh(mesh, world, first, debug) {
    const lines = [];
    mesh.data.length = 0;
    for (const dummy of world.dummies) {
      if (!dummy.hp && dummy.respawn < Warloop.rules.dummyRespawn - 0.42) continue;
      const time = dummy.staggerTime / rules.dummyStagger;
      const wobble = Math.sin(time * Math.PI * 3) * time * 0.28;
      const sinking = dummy.hp ? 0 : clamp((Warloop.rules.dummyRespawn - dummy.respawn) / 0.42, 0, 1) * 1.80;
      const ground = V.add(dummy.position, [wobble, -sinking, 0]);
      mesh.append(dummyModel, ground, wobble * 0.65);
      if (debug && dummy.hp) outline(lines, hitBox(dummy, dummyBody), paint.bodyDebug);
      if (dummy.hp && dummy.hp < Warloop.rules.dummyHp) {
        const ratio = dummy.hp / Warloop.rules.dummyHp;
        mesh.box(V.add(ground, [0, 2.19, 0]), [0.66, 0.077, 0.05], paint.dark, world.player.yaw);
        mesh.box(V.add(ground, rotate([-0.30 * (1 - ratio), 2.19, 0.027], world.player.yaw)),
          [0.60 * ratio, 0.036, 0.016], paint.gold, world.player.yaw);
      }
    }
    for (const item of world.items) {
      if (!item.cooldown) mesh.append(pack, V.add(item.position, [0, 0.10 + 0.10 * Math.sin(world.clock * 2.3), 0]), world.clock * 0.64);
    }
    if (world.test) {
      actorMesh(mesh, world.test, world.clock, false);
      if (debug) fighterOutline(lines, world.test);
    }
    const distant = enemy => Math.hypot(enemy.position[0] - world.player.position[0], enemy.position[2] - world.player.position[2]);
    const sorted = world.enemies.map(enemy => [enemy, distant(enemy)]).filter(([enemy, distance]) =>
      distance < Math.min(112,enemy.stats.drawRange + enemy.stats.footprint)).sort((a, b) => a[1] - b[1]);
    for (const [i, [enemy, distance]] of sorted.entries()) {
      actorMesh(mesh, enemy, world.clock, false, i < 5 && distance < 28,world.heightAt);
      if (enemy.hp && enemy.hp < enemy.maxHp && distance < Math.max(21,enemy.stats.footprint+14)) {
        const ratio = enemy.hp / enemy.maxHp;
        const y=enemy.stats.height+.34, width=Math.min(2.8,.56*enemy.stats.size);
        mesh.box(V.add(enemy.position,[0,y,0]),[width+.06,.075*enemy.stats.size,.04],paint.dark,world.player.yaw);
        mesh.box(V.add(enemy.position,rotate([-width*.5*(1-ratio),y,.026],world.player.yaw)),
          [width*ratio,.034*enemy.stats.size,.015],paint.cloth,world.player.yaw);
      }
      if (debug) fighterOutline(lines, enemy);
    }
    const player = world.player;
    actorMesh(mesh, player, world.clock, first);
    if (debug) {
      movementOutline(lines, world);
      fighterOutline(lines, player);
      if (!first && player.hp) cross(lines, firstEye(world), 0.085, paint.eyeDebug);
      for (const shot of world.magic.projectiles) {
        const point = shot.position;
        capsuleOutline(lines, { a: point, b: V.add(point, [.001, 0, 0]), radius: shot.spell.radius }, spells.fire.color);
      }
      for (const field of world.magic.fields) {
        const { radius, height: top } = field.spell;
        for (const height of [.04, top]) {
          const point = i => {
            const [x,,z] = V.add(field.position, [Math.cos(i * Math.PI / 12) * radius, 0, Math.sin(i * Math.PI / 12) * radius]);
            return [x, world.magic.fieldHeight(field, x, z) + height, z];
          };
          for (let i = 0; i < 24; i++) line(lines, point(i), point(i + 1), spells.ice.color);
        }
      }
      const impact = world.magic.lastImpact;
      if (impact && world.clock - impact.time < .8) cross(lines, impact.position, .10, spells[impact.id].color);
    }
    return lines;
  }

  function dodgeDustMesh(vertices, world) {
    const { dustTime, dustReach, dustOpacity } = feedback.dodge;
    const color = [0.76, 0.69, 0.53];
    for (const { position, direction, time, size = 1 } of world.dodgeDust) {
      const age = (world.clock - time) / dustTime;
      if (age >= 1) continue;
      const opacity = dustOpacity * (1 - age) ** 2;
      const side = [-direction[2], 0, direction[0]];
      for (let i = -1; i <= 1; i++) {
        const center = V.add(position, V.add(V.scale(direction, -dustReach * (0.15 + age) * (1 - 0.2 * i)),
          V.scale(side, i * (0.10 + 0.11 * age))));
        const spread = V.scale(side, (0.05 + 0.065 * age) * size);
        const base = V.add(center, [0, 0.029 + age * 0.075, 0]);
        const top = V.add(center, [0, (0.12 + age * 0.15) * size, 0]);
        const tail = V.sub(base, V.scale(direction, 0.10 + age * 0.06));
        const left = V.sub(base, spread), right = V.add(base, spread);
        vertices.push(...left, ...color, 0, ...base, ...color, opacity, ...top, ...color, 0,
          ...base, ...color, opacity, ...right, ...color, 0, ...top, ...color, 0,
          ...left, ...color, 0, ...tail, ...color, 0, ...base, ...color, opacity,
          ...base, ...color, opacity, ...tail, ...color, 0, ...right, ...color, 0);
      }
    }
  }

  function firstEye(world) {
    const bob = feedback.eyeBob * Math.sin(world.gait * 4 * Math.PI) * world.walkBlend;
    const eye = place(V.add(feedback.eye, [0, bob, 0]), world.player);
    const amount = V.length(world.dodgeView);
    if (amount < 0.001) return eye;
    const [dx, , dz] = V.scale(world.dodgeView, feedback.dodge.eyeShift);
    const height = eye[1] - feedback.dodge.eyeDip * amount;
    const x = eye[0] + dx, z = eye[2] + dz;
    return world.collision.clear([x, z], height - 0.06, 0.07, 0.12) ? [x, height, z] : [eye[0], height, eye[2]];
  }

  function cameraFor(world, first, shake = [0, 0, 0]) {
    const player = world.player;
    const dead = player.state === 'dead';
    const pitch = dead ? -0.26 : player.pitch - (first ? 0 : 0.12);
    const aim = combatAim(player);
    const view = (position, roll) => {
      const eye = V.add(position, shake);
      if (dead) return { eye, yaw: player.yaw, pitch, roll };
      const [x, y, z] = V.sub(aim, eye);
      return { eye, yaw: Math.atan2(x, -z), pitch: Math.atan2(y, Math.hypot(x, z)), roll };
    };
    if (first && !dead) {
      const [x] = rotate(world.dodgeView, -player.yaw);
      return view(firstEye(world), x * feedback.dodge.roll);
    }
    const pivot = place([0, 1.43 - feedback.dodge.followDip * V.length(world.dodgeView), 0], player);
    const offset = rotate([0.84, 0.32 - Math.sin(pitch) * 3.38, Math.cos(pitch) * 3.45], player.yaw);
    const radius = 0.13, padding = 0.52;
    const steps = 32;
    let distance = offset[1] < 0 ? clamp((pivot[1] - 0.22) / -offset[1], 0, 1) : 1;
    for (let i = 1; i <= steps; i++) {
      const progress = i / steps;
      const point = V.add(pivot, V.scale(offset, progress));
      const clearance = Math.min(point[1] - world.heightAt(point[0],point[2]), world.collision.cameraClearance(point, radius + padding, radius));
      // Start shortening the camera arm before a corner blocks the line to the player.
      const room = smooth(clamp((clearance - radius) / padding, 0, 1));
      distance = Math.min(distance, mix((i - 1) / steps, 1, room));
      if (room === 0) break;
    }
    return view(V.add(pivot, V.scale(offset, distance)), 0);
  }

  Object.assign(Warloop, { fieldMesh, sceneMesh, dodgeDustMesh, firstEye, cameraFor });
})();
