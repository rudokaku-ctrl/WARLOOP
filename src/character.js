(() => {
  'use strict';

  const { V, clamp, mix, smooth, rotate, place, pose, equipmentFrame, hex, rules } = Warloop;
  const shades = Object.fromEntries(Object.entries({
    teal: '2e526f', blue: '202f4d', blueHem: '86bcdb', red: '87476c', redShadow: '402940',
    redHem: 'ce8053', cloth: '6b7169', stripe: 'a29b81', boot: '42342e', leather: '664931',
    steel: '919e9e', bright: 'c0c9c0', darkSteel: '596d71', mail: '474f4e',
    dark: '242b29', gold: 'bf9859', skin: 'c69c77',
  }).map(([key, color]) => [key, hex(color)]));

  // The rings follow the contours of an elliptical section, with a flat front and back at eight sides.
  function loft(mesh, rows, map, color, sides = 8) {
    const rings = rows.map(([x, y, z, width, depth]) => Array.from({ length: sides }, (_, i) => {
      const theta = (i + 0.5) * Math.PI * 2 / sides;
      return map([x + Math.cos(theta) * width, y, z + Math.sin(theta) * depth]);
    }));
    for (let r = 1; r < rings.length; r++) {
      const lower = rings[r - 1], upper = rings[r];
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        mesh.quad(lower[i], upper[i], upper[j], lower[j], color);
      }
    }
    const bottom = rings[0];
    const top = rings.at(-1);
    for (let i = 1; i + 1 < sides; i++) {
      mesh.triangle(bottom[0], bottom[i], bottom[i + 1], color);
      mesh.triangle(top[0], top[i + 1], top[i], color);
    }
  }

  function bone(mesh, a, b, contour, color, sides) {
    const up = V.unit(V.sub(b, a));
    const side = V.unit(V.cross(up, Math.abs(up[2]) > 0.93 ? [0, 1, 0] : [0, 0, 1]));
    const back = V.cross(side, up);
    const length = V.length(V.sub(b, a));
    loft(mesh, contour.map(([at, width, depth]) => [0, at * length, 0, width, depth]),
      ([x, y, z]) => V.add(a, V.add(V.scale(up, y), V.add(V.scale(side, x), V.scale(back, z)))), color, sides);
  }

  function bend(a, b, upper, lower, hint) {
    const delta = V.sub(b, a), direction = V.unit(delta);
    const length = Math.max(0.05, V.length(delta));
    const distance = clamp(length, Math.abs(upper - lower) + 0.01, upper + lower - 0.01);
    const along = (upper ** 2 - lower ** 2 + distance ** 2) / (2 * distance);
    const height = Math.sqrt(Math.max(0, upper ** 2 - along ** 2));
    const outward = V.unit(V.sub(hint, V.scale(direction, V.dot(hint, direction))));
    return V.add(V.lerp(a, b, along / distance), V.scale(outward, height));
  }

  function magePose(actor, clock) {
    const motion = actor.motion;
    const walking = motion.walkBlend, running = motion.runBlend;
    const [vx, vz] = motion.velocity;
    const [dx, , dz] = rotate(V.unit([vx, 0, vz]), -actor.yaw);
    const phase = motion.gait;
    const air = motion.airborne;
    const landing = smooth(motion.landing);
    const spring = Math.sin(Math.PI * clamp(motion.jumpAge / 0.16, 0, 1)) * air;
    const breath = Math.sin(clock * 2.7 + actor.id * 0.9);
    const recoil = actor.staggerProgress;
    const stagger = actor.state === 'hitStagger' ? Math.sin(recoil * Math.PI) : 0;
    const unsteady = stagger;
    const retreat = rotate(actor.retreatDirection ?? [0, 0, 0], -actor.yaw);
    const dodge = actor.dodgeWeight;
    const [dodgeX, , dodgeZ] = actor.dodging ? rotate(actor.dodgeDirection, -actor.yaw) : [0, 0, 0];
    const dodgePhase = actor.dodging ? clamp(actor.elapsed / actor.duration, 0, 1) : 0;
    const leadFoot = dodgeX < -0.15 ? -1 : 1;
    const weightShift = Math.sin(recoil * Math.PI * 2) * unsteady;
    const death = actor.state === 'dead' ? smooth(clamp(actor.elapsed / 0.72, 0, 1)) : 0;
    const gear = pose(actor);
    const brace = gear.strength;
    const turn = actor.spell === 'fire' ? .42 : actor.spell === 'thunder' ? .18 : 0;
    const torsoTurn = Math.sin(phase * 2 * Math.PI) * walking * .13 + weightShift * .16 + brace * turn;
    const lean = running * .20 + walking * .08 - stagger * .27 + landing * .18;
    const hipY = 0.87 + 0.008 * breath - landing * 0.105 - spring * 0.065 - unsteady * 0.115 -
      walking * Math.cos(phase * 4 * Math.PI) * mix(0.025, 0.043, running) - dodge * 0.16 - brace * 0.052;
    const hips = [Math.sin(phase * Math.PI * 2) * walking * 0.034 + weightShift * 0.055 + dodgeX * dodge * 0.055,
      hipY, dodgeZ * dodge * 0.055];
    const torso = point => {
      const [x, y, z] = rotate(V.sub(point, [0, 0.87, 0]), torsoTurn);
      const tip = stagger * .27 * y;
      return V.add(hips, [x + dx * y * walking * 0.07 + retreat[0] * tip + dodgeX * dodge * y * 0.33,
        y - (x * dodgeX + z * dodgeZ) * dodge * 0.27 + x * brace * 0.11,
        z + dz * y * lean + retreat[2] * tip + dodgeZ * dodge * y * 0.33 - brace * y * 0.09]);
    };
    const foot = sign => {
      const cycle = (phase + (sign > 0 ? 0.5 : 0)) % 1;
      const stance = mix(0.63, 0.49, running);
      const airbornePhase = clamp((cycle - stance) / (1 - stance), 0, 1);
      // During stance the foot moves backward in local space by the distance the body actually travels.
      const travel = cycle <= stance ? motion.stride * (stance * 0.5 - cycle)
        : mix(-motion.stride * stance * 0.5, motion.stride * stance * 0.5, smooth(airbornePhase));
      const lift = Math.sin(Math.PI * airbornePhase) * mix(0.13, 0.24, running);
      const offset = travel * walking * (1 - air);
      const stepProgress = clamp((recoil - (sign > 0 ? 0.37 : 0.07)) / (sign > 0 ? 0.61 : 0.51), 0, 1);
      const stepLift = Math.sin(Math.PI * stepProgress) * 0.13 * unsteady * (1 - air);
      const stepOffset = unsteady * (smooth(stepProgress) - recoil) * 0.38 * (1 - air);
      const lead = sign === leadFoot;
      const dodgeReach = dodge * (lead ? 0.29 : -0.16);
      const hop = Math.sin(Math.PI * clamp((dodgePhase - (lead ? 0 : 0.29)) / (lead ? 0.47 : 0.63), 0, 1));
      return [sign * (0.156 + 0.032 * unsteady) + dx * offset + retreat[0] * stepOffset + dodgeX * dodgeReach,
        0.087 + lift * walking * (1 - air) + air * (sign > 0 ? 0.24 : 0.15) + stepLift + hop * dodge * 0.13,
        dz * offset + air * (sign > 0 ? -0.21 : 0.20) + retreat[2] * stepOffset + dodgeZ * dodgeReach];
    };
    const toWorld = ([x, y, z]) => {
      if (!death) return place([x, y, z], actor);
      const angle = death * Math.PI / 2;
      return place([x + y * death * 0.13, Math.max(0.07, y * Math.cos(angle) - z * Math.sin(angle) + death * 0.20),
        y * Math.sin(angle) + z * Math.cos(angle)], actor);
    };
    return { gear, torso, foot, toWorld, walking, running, phase, air, stagger, breath };
  }

  function drawMage(mesh, actor, first, clock, detailed) {
    const rig = magePose(actor, clock);
    const { gear, torso, foot, toWorld, walking, running, phase, air, stagger, breath } = rig;
    const soldier = actor.stats?.rig === 'human' && actor.kind !== 'apprentice';
    const tabard = actor.stats ? hex(actor.stats.tint) : actor.id ? shades.red : shades.teal;
    const lining = actor.stats ? V.scale(tabard,.51) : actor.id ? shades.redShadow : shades.blue;
    const hem = actor.id ? shades.redHem : shades.blueHem;
    const core = point => toWorld(torso(point));
    const simplify = rows => detailed || rows.length <= 3 ? rows : [rows[0], rows[rows.length >> 1], rows.at(-1)];
    const shell = (rows, map, color) => loft(mesh, simplify(rows), map, color, detailed ? 8 : 6);
    const limb = (a, b, rows, color) => bone(mesh, a, b, simplify(rows), color, detailed ? 6 : 4);
    if (!first) {
      shell([[0,.69,0,.23,.14],[0,.83,0,.244,.146],[0,1.02,0,.213,.14]], core, lining);
      shell([[0,.96,0,.213,.15],[0,1.11,0,.226,.163],[0,1.36,-.017,.285,.166],
        [0,1.49,0,.301,.139],[0,1.57,.012,.162,.102]], core, tabard);
      shell([[0,1.37,.018,.30,.157],[0,1.43,.012,.302,.165],[0,1.55,0,.169,.114]], core, lining);
      if (soldier) {
        shell([[0,1.14,0,.239,.165],[0,1.38,-.01,.291,.174],[0,1.5,0,.286,.143]], core, shades.darkSteel);
      } else {
        shell([[0,.50,0,.29,.18],[0,.65,0,.261,.166],[0,.97,0,.217,.151]], core, tabard);
        shell([[0,.49,0,.294,.184],[0,.526,0,.288,.182]], core, hem);
      }
      shell([[0,.969,0,.227,.158],[0,1.026,0,.224,.153]], core, shades.leather);
      const plate = (points, color) => mesh.quad(...points.map(core), color);
      plate([[-.059,.978,-.152],[.053,.978,-.152],[.053,1.024,-.155],[-.059,1.024,-.155]], shades.gold);
      plate([[-.036,.986,-.155],[.029,.986,-.155],[.029,1.016,-.16],[-.036,1.016,-.16]], shades.dark);
      for (const sign of [-1, 1]) {
        plate([[sign*.172,.735,-.113],[sign*.023,.705,-.146],[sign*.022,.976,-.157],
          [sign*.194,.968,-.102]], tabard);
        plate([[sign*.172,.735,-.116],[sign*.023,.705,-.149],[sign*.023,.725,-.150],
          [sign*.174,.754,-.119]], hem);
        plate([[sign*.17,.735,.113],[sign*.023,.705,.146],[sign*.022,.976,.157],
          [sign*.194,.968,.102]], tabard);
      }
      plate([[-.145,1.5,.122],[.14,1.17,.156],[.162,1.192,.157],[-.131,1.526,.114]], shades.leather);
      mesh.triangle(...[[0,1.34,.164],[-.063,1.26,.168],[.063,1.26,.168]].map(core), hem);
      shell([[0,1.52,0,.124,.102],[0,1.69,0,.093,.084]], core, shades.mail);
      const headPitch = clamp(actor.pitch, -0.50, 0.50);
      const head = ([x, y, z]) => core([x, 1.64 + (y - 1.64) * Math.cos(headPitch) - z * Math.sin(headPitch),
        (y - 1.64) * Math.sin(headPitch) + z * Math.cos(headPitch)]);
      shell([[0,1.58,-.007,.085,.082],[0,1.65,-.012,.125,.115],[0,1.81,-.014,.126,.113]],
        head, shades.skin);
      const hood = points => mesh.quad(...points.map(head), hem);
      if (soldier) {
        shell([[0,1.72,0,.185,.161],[0,1.77,0,.172,.149],[0,1.92,.01,.119,.12],
          [0,2.01,.01,.021,.027]], head, shades.steel);
        mesh.quad(...[[-.026,1.62,-.132],[.026,1.62,-.132],[.029,1.79,-.145],[-.029,1.79,-.145]].map(head), shades.darkSteel);
      } else {
        shell([[0,1.58,.025,.152,.121],[0,1.66,.024,.168,.154],[0,1.818,.009,.173,.158],
          [0,1.924,.031,.128,.129],[0,2.033,.095,.028,.039],[0,2.06,.110,.005,.008]], head, lining);
        hood([[-.158,1.65,-.082],[-.142,1.628,-.092],[-.068,1.845,-.138],[-.073,1.88,-.13]]);
        hood([[.158,1.65,-.082],[.142,1.628,-.092],[.068,1.845,-.138],[.073,1.88,-.13]]);
        hood([[-.073,1.88,-.13],[-.068,1.845,-.138],[.068,1.845,-.138],[.073,1.88,-.13]]);
      }
      for (const sign of [-1, 1]) {
        const hip = torso([sign*.135,.895,.006]);
        const ankle = foot(sign);
        const knee = bend(hip, ankle, .43, .43, [sign * .14, 0, -1]);
        const a = toWorld(hip), b = toWorld(knee), c = toWorld(ankle);
        limb(a, b, [[0,.112,.112],[.26,.122,.112],[.79,.093,.081],[1,.077,.072]], shades.cloth);
        limb(b, c, [[0,.085,.078],[.32,.089,.081],[.72,.068,.074],[1,.063,.063]], shades.boot);
        limb(toWorld(V.add(knee,[0,.055,-.031])), toWorld(V.add(ankle,[0,.09,-.021])),
          [[0,.063,.055],[.15,.092,.052],[.50,.075,.044],[1,.054,.034]], shades.darkSteel);
        const toe = V.add(ankle, [sign * .015, -.025, -.165]);
        limb(toWorld(V.add(ankle,[0,-.024,.032])), toWorld(toe),
          [[0,.050,.045],[.30,.072,.058],[.77,.069,.049],[1,.052,.028]], shades.boot);
      }
    }
    const equipment = equipmentFrame(actor, gear);
    const relaxed = 1 - gear.strength;
    const sway = [Math.sin(phase * 2 * Math.PI) * walking * .024, breath * .012 * (1 - walking) +
      Math.cos(phase * 4 * Math.PI) * walking * .024 + air * .032, running * -.046];
    const arm = (point, sign) => {
      const swing = [0, 0, Math.sin(phase * 2 * Math.PI) * walking * sign * .055];
      const lifted = V.add(point, V.scale(V.add(sway, swing), relaxed));
      if (!stagger && actor.state !== 'dead') return equipment.toWorld(lifted);
      const local = equipment.tilt(lifted);
      return toWorld(V.add(local, [0, 0, local[1] * .19 * stagger]));
    };
    for (const [sign, grip] of [[-1, gear.left], [1, gear.right]]) {
      const shoulder = torso([sign * .261, 1.463, .015]);
      const wrist = first ? V.add(grip, V.scale([-sign * .024, .075, -.15], relaxed)) : grip;
      const elbow = bend(shoulder, wrist, .33, .32, [sign * .72, -.88 + gear.strength * .55, .22]);
      const start = arm(shoulder, sign), middle = arm(elbow, sign), end = arm(wrist, sign);
      const casting = gear.strength > 0;
      const fingers = casting ? equipment.toWorld(V.add(wrist, [sign * .01, .025, -.095]))
        : V.add(end, V.scale(V.unit(V.sub(end, middle)), .068));
      if (!first) limb(start, middle, [[0,.102,.108],[.31,.124,.12],[.77,.092,.088],[1,.069,.071]], tabard);
      const forearm = first ? V.lerp(middle, end, .30) : middle;
      limb(forearm, end, [[0,.072,.074],[.37,.093,.089],[.76,.071,.072],[1,.055,.056]], lining);
      limb(V.lerp(middle, end, .82), V.lerp(middle, end, .96), [[0,.063,.065],[1,.065,.062]], hem);
      limb(end, fingers, [[0,.047,.043],[.54,.058,.037],[1,.035,.024]], shades.skin, 5);
      if (soldier && sign > 0 && ['soldier','knight','goblin'].includes(actor.kind)) {
        const angle = actor.state === 'swing' ? Math.sin(Math.PI * clamp(actor.elapsed / actor.duration, 0, 1)) : 0;
        const direction = V.unit(rotate([.74 * angle, .78, -.47], actor.yaw));
        const tip = V.add(end,V.scale(direction,.69));
        const side = V.scale(V.unit(V.cross(direction,[0,0,1])),.075);
        mesh.beam(V.sub(end,V.scale(direction,.13)),V.add(end,V.scale(direction,.12)),.037,shades.leather,5);
        mesh.beam(V.sub(end, side),V.add(end,side),.027,shades.gold,5);
        mesh.beam(V.add(end,V.scale(direction,.06)),tip,.053,shades.steel,4,0,.44);
      }
    }
  }

  Warloop.drawMage = drawMage;
})();
