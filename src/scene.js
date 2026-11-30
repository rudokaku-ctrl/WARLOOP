(() => {
  'use strict';

  const { V, rotate, place, Mesh, hex, pose, equipmentFrame, combatAim, drawSoldier, body, dummyBody,
    hitBox, clamp, mix, smooth, fenceParts, castleParts, rules, feedback } = Warloop;
  const paint = Object.fromEntries(Object.entries({
    dirt: 'a49a71', path: 'b4a27a', grass: '6e7950', shadow: '56613f', stone: '858a80',
    limestone: 'aeb1a0', timber: '6d4d37', wood: '946d47', cloth: 'aa5439', gold: 'efba65',
    straw: 'bca268', strawLight: 'dbc281', rope: '8c744c', pine: '405943', pineLight: '526846',
    leather: '503e31', boot: '362f2b', steel: '8c9c9f', edge: 'ced6cb', iron: '505f65',
    tabard: '2f5860', trim: 'd5ae61', dark: '20292b', cream: 'e1d4ac', mint: '99d0bb',
    attackDebug: 'ffad55', attackTrace: 'cb7655', guardDebug: '5fe1ee', bodyDebug: 'b9ef7d',
    obstacleDebug: 'af92ed', movementDebug: 'f7d680', jumpDebug: 'f2e677',
    eyeDebug: '83e4ff', hitDebug: 'fff8b6', blockDebug: 'ffbd56',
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
    for (let z = -49; z < 50; z++) {
      for (let x = -49; x < 50; x++) {
        const route = x < 2.2 + Math.sin(z * 0.17) * 0.9 && x > -1.8 + Math.sin(z * 0.17) * 0.9 && z > -16;
        const training = (x - 4.85) ** 2 + (z + 3.6) ** 2 < 14;
        const color = route || training ? paint.dirt : paint.grass;
        const tint = V.scale(color, 0.96 + random() * 0.08 + 0.055 * Math.sin(x * 0.49 + z * 0.24));
        mesh.quad([x,0,z], [x,0,z+1], [x+1,0,z+1], [x+1,0,z], tint);
      }
    }
    for (let i = 0; i < 19; i++) {
      const angle = i / 19 * Math.PI * 2;
      const x = 58 * Math.sin(angle), z = 58 * Math.cos(angle);
      mesh.stone([x, -1, z], [22 + random() * 30, 4 + random() * 6, 19 + random() * 21],
        V.scale(paint.pineLight, 1.03 + random() * 0.28), i);
    }
    for (let i = 0; i < 104; i++) {
      const angle = i * 0.618 * 2 * Math.PI;
      const distance = 24 + random() * 29;
      const x = Math.sin(angle) * distance, z = Math.cos(angle) * distance, h = 2.6 + random() * 4.3;
      mesh.beam([x, 0, z], [x, h * 0.57, z], h * 0.031, paint.timber, 5);
      for (let tier = 0; tier < 3; tier++) {
        mesh.beam([x, h * (0.25 + tier * 0.21), z], [x, h * (0.70 + tier * 0.15), z],
          h * (0.26 - tier * 0.06), tier === 2 ? paint.pineLight : paint.pine, 7, 0);
      }
    }
    for (let i = 0; i < 2450; i++) {
      const x = (random() - 0.5) * 83, z = (random() - 0.5) * 83;
      if (Math.abs(x) < 2 && z > -16 || (x - 5) ** 2 + (z + 3) ** 2 < 19) continue;
      const h = 0.06 + random() * 0.17, t = random() * 0.08;
      const color = V.lerp(paint.pineLight, paint.straw, random() * 0.47);
      mesh.triangle([x - 0.033, 0.005, z], [x + t, h, z + t], [x + 0.026, 0.005, z], color);
      mesh.triangle([x, 0.005, z - 0.026], [x - t * 0.3, h * 0.85, z + t], [x, 0.005, z + 0.025], color);
    }
    for (const block of world.terrain) {
      const { x, z, width: w, depth: d, height: h, kind } = block;
      disk(mesh, x, 0.014, z, w * 0.66, d * 0.68, paint.shadow);
      if (kind === 'rock' || kind === 'boulder') {
        mesh.stone([x, 0, z], [w * 1.04, h, d * 1.04], paint.stone, x);
      } else if (kind === 'step') {
        mesh.box([x, h / 2, z], [w, h, d], paint.stone);
        mesh.box([x, h - 0.032, z], [w, 0.064, d], paint.limestone);
        for (let seam = x - w / 2 + 0.55; seam < x + w / 2 - 0.12; seam += 0.58) {
          mesh.box([seam, h * 0.44, z + d / 2], [0.022, h * 0.77, 0.013], paint.iron);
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
    for (const { position: [x, , z] } of world.items) {
      ring(mesh, [x, 0.024, z], 0.43, 0.43, 0.88, paint.mint);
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
    disk(mesh, position[0], 0.028, position[2], width, depth, paint.shadow, 16);
  }

  function shieldModel(mesh, center, yaw, toWorld, color) {
    const rim = [[-0.37,0.45], [0.37,0.45], [0.37,0.06], [0.25,-0.31], [0,-0.54], [-0.25,-0.31], [-0.37,0.06]];
    const vertex = (point, scale, z) => toWorld(V.add(center, rotate([point[0] * scale, point[1] * scale, z], yaw)));
    for (let i = 0; i < rim.length; i++) {
      const a = rim[i], b = rim[(i + 1) % rim.length];
      mesh.quad(vertex(a, 1, -0.045), vertex(a, 1, 0.045), vertex(b, 1, 0.045), vertex(b, 1, -0.045), paint.iron);
      mesh.triangle(vertex([0,0], 1, -0.16), vertex(a, 1, -0.045), vertex(b, 1, -0.045),
        i % 2 ? color : V.scale(color, 1.13));
      mesh.triangle(vertex([0,0], 1, -0.047), vertex(b, 1, 0.045), vertex(a, 1, 0.045), paint.wood);
      mesh.beam(vertex(a, 0.97, 0.049), vertex(b, 0.97, 0.049), 0.024, paint.iron, 4);
    }
    mesh.beam(vertex([0,0.015], 1, -0.16), vertex([0,0.015], 1, -0.23), 0.107, paint.trim, 8, 0.05);
    mesh.beam(vertex([-0.2,0], 1, 0.065), vertex([0.22,0], 1, 0.065), 0.055, paint.leather, 5);
  }

  function sword(mesh, hand, direction, depthAxis, weapon, test) {
    const { bladeLength: length, bladeStart } = weapon;
    const axis = V.unit(V.cross(direction, depthAxis));
    const normal = V.cross(axis, direction);
    const move = (forward, outward, depth = 0) =>
      V.add(hand, V.add(V.scale(direction, forward), V.add(V.scale(axis, outward), V.scale(normal, depth))));
    mesh.beam(move(-0.15, 0), move(0.12, 0), 0.042, paint.leather, 7);
    mesh.beam(move(-0.16, 0), move(-0.205, 0), 0.063, paint.trim, 7, 0.05);
    mesh.beam(move(0.12, -0.16), move(0.12, 0.16), 0.031, paint.trim, 6);
    const color = test ? paint.gold : paint.edge;
    const tip = move(length, 0);
    for (const sign of [-1, 1]) {
      for (const side of [-1, 1]) {
        const a = move(bladeStart, 0, 0.026 * side), b = move(bladeStart, 0.065 * sign);
        const c = move(length - 0.17, 0.041 * sign), d = move(length - 0.17, 0, 0.019 * side);
        mesh.quad(a, b, c, d, sign > 0 ? color : V.scale(color, 0.76));
        mesh.triangle(d, c, tip, color);
      }
    }
  }

  function actorMesh(mesh, actor, clock, first, detailed = true) {
    if (!first) shadow(mesh, actor.position, actor.state === 'dead' ? 0.58 : 0.43, 0.38);
    drawSoldier(mesh, actor, first, clock, detailed, (gear, arm, shieldArm, toWorld, color) => {
      const grip = arm(gear.hand);
      const direction = V.unit(V.sub(arm(V.add(gear.hand, gear.blade)), grip));
      const depth = V.unit(V.sub(toWorld([0, 1.50, 1]), toWorld([0, 1.50, 0])));
      sword(mesh, grip, direction, depth, actor.weapon, false);
      if (actor.shield) shieldModel(mesh, gear.shield, gear.shieldTurn, shieldArm, color);
    });
  }

  function testMesh(mesh, actor) {
    const gear = pose(actor);
    const { toWorld } = equipmentFrame(actor, gear);
    const limb = (a, b, width, color) => mesh.beam(toWorld(a), toWorld(b), width, color, 6);
    shadow(mesh, actor.position, 0.53, 0.34);
    ring(mesh, V.add(actor.position, [0, 0.024, 0]), 0.72, 0.72, 0.93, paint.attackDebug);
    limb([0,0.05,0], [0,1.48,0], 0.13, paint.wood);
    limb([-0.37,1.45,0], [0.37,1.45,0], 0.09, paint.wood);
    limb([0,1.52,0], [0,1.78,0], 0.16, paint.cloth);
    const shoulder = [0.31,1.50,0.015];
    const elbow = V.add(V.lerp(shoulder, gear.hand, 0.52), [0.13,-0.15,0.03]);
    limb(shoulder, elbow, 0.113, paint.straw);
    limb(elbow, gear.hand, 0.094, paint.wood);
    const grip = toWorld(gear.hand);
    sword(mesh, grip, V.unit(V.sub(toWorld(V.add(gear.hand, gear.blade)), grip)),
      rotate([0, 0, 1], actor.yaw), actor.weapon, true);
  }

  function fighterOutline(lines, world, actor) {
    if (!actor.hp) return;
    outline(lines, hitBox(actor, body), paint.bodyDebug);
    if (actor.guarding) outline(lines, actor.guardVolume, paint.guardDebug);
    const active = actor.state === 'active' ? actor.lastBlade : null;
    for (const { capsule } of world.recentStrikes(actor)) {
      if (capsule !== active) capsuleOutline(lines, capsule, paint.attackTrace);
    }
    if (active) capsuleOutline(lines, active, paint.attackDebug);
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
      testMesh(mesh, world.test);
      if (debug && world.test.state === 'active' && world.test.lastBlade) {
        capsuleOutline(lines, world.test.lastBlade, paint.attackDebug);
      }
    }
    const distant = enemy => Math.hypot(enemy.position[0] - world.player.position[0], enemy.position[2] - world.player.position[2]);
    const sorted = world.enemies.map(enemy => [enemy, distant(enemy)]).sort((a, b) => a[1] - b[1]);
    for (const [i, [enemy, distance]] of sorted.entries()) {
      actorMesh(mesh, enemy, world.clock, false, i < 2 && distance < 6.2);
      if (debug) fighterOutline(lines, world, enemy);
    }
    const player = world.player;
    actorMesh(mesh, player, world.clock, first && player.state !== 'dead');
    if (debug) {
      movementOutline(lines, world);
      fighterOutline(lines, world, player);
      if (!first && player.hp) cross(lines, firstEye(world), 0.085, paint.eyeDebug);
      for (const impact of world.impacts) {
        if (world.clock - impact.time > 0.8) continue;
        cross(lines, impact.position, 0.088, paint[impact.kind + 'Debug'] ?? feedback[impact.kind].color);
      }
    }
    return lines;
  }

  function appendSlash(vertices, samples, effect, fade) {
    const { profile, color, opacity, rimOpacity } = effect;
    // The sheet spans the sampled capsule including the rounded endpoints along the blade.
    const row = (index) => {
      const { a, b, radius } = samples[index];
      const axis = V.unit(V.sub(b, a));
      const near = V.sub(a, V.scale(axis, radius));
      const far = V.add(b, V.scale(axis, radius));
      const points = profile.map(([position]) => V.lerp(near, far, position));
      const motion = V.sub(samples[Math.min(index + 1, samples.length - 1)].b, samples[Math.max(0, index - 1)].b);
      const rim = V.scale(V.unit(V.cross(axis, motion)), radius);
      return { points, rim: [V.sub(b, rim), b, V.add(b, rim)] };
    };
    const add = (point, alpha) => vertices.push(...point, ...color, alpha);
    const strength = index => {
      const head = index / (samples.length - 1);
      const tail = clamp(head * 2.5, 0, 1);
      return opacity * fade * fade * tail * tail * (3 - 2 * tail);
    };
    const bands = (previous, next, weights, from, to) => {
      for (let j = 1; j < weights.length; j++) {
        const inner = weights[j - 1], outer = weights[j];
        add(previous[j - 1], from * inner);
        add(next[j - 1], to * inner);
        add(next[j], to * outer);
        add(previous[j - 1], from * inner);
        add(next[j], to * outer);
        add(previous[j], from * outer);
      }
    };
    const weights = profile.map(([, weight]) => weight);
    const rimWeights = [0, rimOpacity, 0];
    let previous = row(0);
    for (let i = 1; i < samples.length; i++) {
      const next = row(i);
      const from = strength(i - 1), to = strength(i);
      bands(previous.points, next.points, weights, from, to);
      // At grazing angles, the tip's capsule radius still gives the arc a visible edge.
      if (rimOpacity > 0) bands(previous.rim, next.rim, rimWeights, from, to);
      previous = next;
    }
  }

  function appendThrust(vertices, samples, effect, fade) {
    const tips = [samples[0]];
    const distances = [0];
    for (const sample of samples.slice(1)) {
      const distance = V.length(V.sub(sample.b, tips.at(-1).b));
      if (distance < 0.006) continue;
      tips.push(sample);
      distances.push(distances.at(-1) + distance);
    }
    const length = distances.at(-1);
    if (length < 0.015) return;

    const { color } = effect;
    const opacity = effect.opacity * fade * fade;
    const sides = 6;
    let previous = null;
    for (let i = 0; i < tips.length; i++) {
      const { a, b, radius } = tips[i];
      const axis = V.unit(V.sub(b, a));
      const side = V.unit(V.cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      const up = V.cross(side, axis);
      const progress = distances[i] / length;
      const width = radius * 0.88 * Math.sin(Math.PI * progress) ** 0.65;
      const ring = Array.from({ length: sides }, (_, point) => {
        const angle = point * Math.PI * 2 / sides;
        return V.add(b, V.add(V.scale(side, width * Math.cos(angle)), V.scale(up, width * Math.sin(angle))));
      });
      if (previous) {
        const add = (point, strength) => vertices.push(...point, ...color, opacity * strength);
        const near = width / radius, far = previous.width / previous.radius;
        for (let j = 0; j < sides; j++) {
          const next = (j + 1) % sides;
          add(previous.ring[j], far);
          add(ring[j], near);
          add(ring[next], near);
          add(previous.ring[j], far);
          add(ring[next], near);
          add(previous.ring[next], far);
        }
      }
      previous = { ring, width, radius };
    }
  }

  function appendAttackTrail(vertices, actor, clock) {
    const thrust = actor.attackDirection === 'up';
    const effect = thrust ? actor.weapon.thrustEffect : actor.weapon.slashEffect;
    const { samples, time } = actor.slash;
    if (!effect || samples.length < 2) return;
    if (actor.state !== 'active' && actor.state !== 'recovery' && actor.state !== 'blockStagger') return;
    const fade = actor.state === 'active' ? 1 : 1 - clamp((clock - time) / effect.fade, 0, 1);
    if (fade <= 0) return;
    if (thrust) appendThrust(vertices, samples, effect, fade);
    else appendSlash(vertices, samples, effect, fade);
  }

  function slashMesh(vertices, world) {
    vertices.length = 0;
    if (world.test) appendAttackTrail(vertices, world.test, world.clock);
    for (const enemy of world.enemies) appendAttackTrail(vertices, enemy, world.clock);
    appendAttackTrail(vertices, world.player, world.clock);
  }

  function impactMesh(vertices, world, eye) {
    for (const { kind, position, normal, time } of world.impacts) {
      const effect = feedback[kind];
      const age = (world.clock - time) / effect.time;
      if (age >= 1) continue;
      const tangent = V.unit(V.cross(normal, Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      const bitangent = V.cross(normal, tangent);
      const alpha = (1 - age) ** 2;
      const origin = V.add(position, V.scale(normal, 0.018));
      const billboard = (center, vector) => V.unit(V.cross(vector, V.sub(eye, center)));
      const vertex = (point, tint, strength) => vertices.push(...point, ...tint, strength * alpha);
      const white = [1, 1, 0.94];
      for (let i = 0; i < effect.sparks; i++) {
        const angle = time * 9.6 + i * Math.PI * 2 / effect.sparks;
        const spread = V.add(V.scale(tangent, Math.cos(angle)), V.scale(bitangent, Math.sin(angle)));
        const velocity = V.unit(V.add(spread, V.scale(normal, 0.30 + (i % 3) * 0.23)));
        const distance = (0.18 + age * 0.82) * effect.reach * (i % 2 ? 0.72 : 1);
        const head = V.add(origin, V.scale(velocity, distance));
        const drift = V.scale(velocity, (kind === 'block' ? 0.11 : 0.048) * (1 - age * 0.6));
        const side = V.scale(billboard(head, velocity), kind === 'block' ? 0.013 : 0.017);
        vertex(V.sub(head, drift), effect.color, 0.0);
        vertex(V.add(head, side), effect.color, 0.82);
        vertex(V.sub(head, side), white, 0.92);
      }
      const pulse = (kind === 'block' ? 0.094 : 0.055) * (0.7 + 0.48 * age);
      const look = V.unit(V.sub(eye, origin));
      const side = V.scale(V.unit(V.cross([0, 1, 0], look)), pulse);
      const up = V.scale(V.unit(V.cross(look, side)), pulse);
      const corners = [V.add(origin, side), V.add(origin, up), V.sub(origin, side), V.sub(origin, up)];
      for (let i = 0; i < corners.length; i++) {
        vertex(origin, white, 0.94);
        vertex(corners[i], effect.color, 0);
        vertex(corners[(i + 1) % corners.length], effect.color, 0);
      }
    }
  }

  function dodgeDustMesh(vertices, world) {
    const { dustTime, dustReach, dustOpacity } = feedback.dodge;
    const color = [0.76, 0.69, 0.53];
    for (const { position, direction, time } of world.dodgeDust) {
      const age = (world.clock - time) / dustTime;
      if (age >= 1) continue;
      const opacity = dustOpacity * (1 - age) ** 2;
      const side = [-direction[2], 0, direction[0]];
      for (let i = -1; i <= 1; i++) {
        const center = V.add(position, V.add(V.scale(direction, -dustReach * (0.15 + age) * (1 - 0.2 * i)),
          V.scale(side, i * (0.10 + 0.11 * age))));
        const spread = V.scale(side, 0.05 + 0.065 * age);
        const base = V.add(center, [0, 0.029 + age * 0.075, 0]);
        const top = V.add(center, [0, 0.12 + age * 0.15, 0]);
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
      const clearance = world.collision.cameraClearance(V.add(pivot, V.scale(offset, progress)), radius + padding, radius);
      // Start shortening the camera arm before a corner blocks the line to the player.
      const room = smooth(clamp((clearance - radius) / padding, 0, 1));
      distance = Math.min(distance, mix((i - 1) / steps, 1, room));
      if (room === 0) break;
    }
    return view(V.add(pivot, V.scale(offset, distance)), 0);
  }

  Object.assign(Warloop, { fieldMesh, sceneMesh, slashMesh, impactMesh, dodgeDustMesh, firstEye, cameraFor });
})();
