(() => {
  'use strict';

  const { V, clamp, mix, smooth, rotate, place, pose, equipmentFrame, hex, rules } = Warloop;
  const shades = Object.fromEntries(Object.entries({
    teal: '31565e', blue: '263e49', blueHem: '749398', red: '963f32', redShadow: '572b29',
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

  function soldierPose(actor, clock) {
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
    const blocked = actor.state === 'blockStagger' ? Math.sin(recoil * Math.PI) : 0;
    const unsteady = stagger + blocked;
    const retreat = rotate(actor.retreatDirection ?? [0, 0, 0], -actor.yaw);
    const dodge = actor.dodgeWeight;
    const [dodgeX, , dodgeZ] = actor.dodging ? rotate(actor.dodgeDirection, -actor.yaw) : [0, 0, 0];
    const dodgePhase = actor.dodging ? clamp(actor.elapsed / actor.duration, 0, 1) : 0;
    const leadFoot = dodgeX < -0.15 ? -1 : 1;
    const weightShift = Math.sin(recoil * Math.PI * 2) * unsteady;
    const death = actor.state === 'dead' ? smooth(clamp(actor.elapsed / 0.72, 0, 1)) : 0;
    const gear = pose(actor, true);
    const brace = gear.brace ?? 0;
    const reach = actor.attackDirection === 'up' && (actor.state === 'active' || actor.state === 'recovery')
      ? Math.max(0, -gear.hand[2] - 0.37) : 0;
    const swing = actor.state === 'active' ? Math.sin(Math.PI * clamp(actor.elapsed / actor.weapon.active, 0, 1)) : 0;
    const twist = actor.attackDirection === 'left' ? 1 : actor.attackDirection === 'right' ? -1 : 0;
    const torsoTurn = (Math.sin(phase * 2 * Math.PI) * walking * 0.13 - swing * twist * 0.14) *
      (1 - gear.guard) + weightShift * 0.16 + (gear.coil ?? 0);
    const lean = running * 0.20 + walking * 0.08 - stagger * 0.27 - blocked * 0.17 - swing * 0.12 + landing * 0.18;
    const hipY = 0.87 + 0.008 * breath - landing * 0.105 - spring * 0.065 - unsteady * 0.115 -
      walking * Math.cos(phase * 4 * Math.PI) * mix(0.025, 0.043, running) - dodge * 0.16 - brace * 0.052;
    const hips = [Math.sin(phase * Math.PI * 2) * walking * 0.034 + weightShift * 0.055 + dodgeX * dodge * 0.055,
      hipY, dodgeZ * dodge * 0.055];
    const torso = point => {
      const [x, y, z] = rotate(V.sub(point, [0, 0.87, 0]), torsoTurn);
      const tip = (stagger * 0.27 + blocked * 0.18) * y;
      return V.add(hips, [x + dx * y * walking * 0.07 + retreat[0] * tip + dodgeX * dodge * y * 0.33,
        y - (x * dodgeX + z * dodgeZ) * dodge * 0.27 + x * brace * 0.11,
        z + dz * y * lean + retreat[2] * tip - reach * y * 0.22 + dodgeZ * dodge * y * 0.33 - brace * y * 0.09]);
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

  function drawSoldier(mesh, actor, first, clock, detailed, drawGear) {
    const rig = soldierPose(actor, clock);
    const { gear, torso, foot, toWorld, walking, running, phase, air, stagger, breath } = rig;
    const tabard = actor.id ? shades.red : shades.teal, lining = actor.id ? shades.redShadow : shades.blue;
    const hem = actor.id ? shades.redHem : shades.blueHem;
    const core = point => toWorld(torso(point));
    const simplify = rows => detailed || rows.length <= 3 ? rows : [rows[0], rows[rows.length >> 1], rows.at(-1)];
    const shell = (rows, map, color) => loft(mesh, simplify(rows), map, color, detailed ? 8 : 6);
    const limb = (a, b, rows, color) => bone(mesh, a, b, simplify(rows), color, detailed ? 6 : 4);
    if (!first) {
      shell([[0,.69,0,.23,.14],[0,.83,0,.244,.146],[0,1.02,0,.213,.14]], core, lining);
      shell([[0,.96,0,.213,.15],[0,1.11,0,.226,.163],[0,1.36,-.017,.285,.166],
        [0,1.49,0,.301,.139],[0,1.57,.012,.162,.102]], core, tabard);
      shell([[0,1.41,0,.293,.144],[0,1.51,.004,.278,.133],[0,1.57,0,.154,.10]], core, shades.darkSteel);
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
      shell([[0,1.635,.01,.144,.133],[0,1.72,.007,.159,.15],[0,1.816,0,.157,.153],
        [0,1.909,.004,.12,.12],[0,1.966,.017,.052,.065],[0,1.976,.02,.012,.025]], head, shades.steel);
      const helmet = (points, color) => mesh.quad(...points.map(head), color);
      helmet([[-.123,1.742,-.137],[.123,1.742,-.137],[.118,1.781,-.147],[-.118,1.781,-.147]], shades.dark);
      helmet([[-.144,1.686,-.091],[.144,1.686,-.091],[.126,1.733,-.145],[-.126,1.733,-.145]], shades.darkSteel);
      helmet([[-.024,1.695,-.153],[.018,1.695,-.153],[.025,1.808,-.151],[-.024,1.808,-.151]], shades.bright);
      for (const sign of [-1, 1]) {
        helmet([[sign*.111,1.596,-.067],[sign*.151,1.681,.020],[sign*.143,1.78,-.048],
          [sign*.109,1.735,-.137]], shades.darkSteel);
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
    const brace = gear.brace ?? 0;
    const viewCharge = first ? 0.20 * brace + 0.80 * smooth(clamp(brace / 0.46, 0, 1)) : 0;
    const coil = gear.coil ?? 0;
    const overhead = smooth(clamp((gear.hand[1] - 1.58) / 0.20, 0, 1));
    const swordView = V.scale([-0.025 - coil * 0.34 - Math.max(coil, 0) * 0.42,
      0.085 - overhead * 0.17, -0.38 - overhead * 0.13], viewCharge);
    const shieldView = V.scale([-0.10, -0.065, -0.10], viewCharge);
    const relaxed = actor.state === 'blockStagger' ? smooth(clamp(actor.elapsed / actor.duration, 0, 1)) ** 3
      : 1 - Math.max(gear.aim, gear.guard);
    const sway = [Math.sin(phase * 2 * Math.PI) * walking * .024, breath * .012 * (1 - walking) +
      Math.cos(phase * 4 * Math.PI) * walking * .024 + air * .032, running * -.046];
    const arm = (point, sign = 1) => {
      const swing = [0, 0, Math.sin(phase * 2 * Math.PI) * walking * sign * .055];
      const lifted = V.add(point, V.scale(V.add(sway, swing), relaxed));
      if (!stagger && actor.state !== 'dead') return equipment.toWorld(lifted);
      const local = equipment.tilt(lifted);
      return toWorld(V.add(local, [0, 0, local[1] * 0.19 * stagger]));
    };
    const right = gear.hand;
    const left = actor.shield ? V.add(gear.shield, rotate([-.018, 0, .11], gear.shieldTurn))
      : V.lerp([-.37,1.14,-.20 + Math.sin(phase * Math.PI * 2) * walking * .14 * relaxed],
        V.add(right, [.18,.015,.035]), gear.guard * .88);
    for (const [sign, grip] of [[-1, left], [1, right]]) {
      const shoulder = torso([sign*.261,1.463,0.015]);
      const elbow = bend(shoulder, grip, .33, .32,
        [sign * (.70 + brace * .12), -.88 + brace * .40, .22 + brace * .20]);
      const start = arm(shoulder, sign), middle = drawHand(elbow, sign), end = drawHand(grip, sign);
      if (!first) {
        limb(start, middle, [[0,.094,.093],[.29,.102,.097],[.77,.076,.077],[1,.063,.064]], shades.cloth);
        limb(start, V.lerp(start,middle,.51), [[0,.068,.078],[.33,.128,.116],[.72,.112,.106],[1,.085,.09]], shades.steel);
      }
      const forearm = first ? V.lerp(middle, end, 0.31) : middle;
      limb(forearm, end, [[0,.067,.067],[.25,.085,.076],[.72,.065,.065],[1,.049,.055]], shades.darkSteel);
      limb(V.lerp(middle,end,.87), V.add(end,V.scale(V.unit(V.sub(end,middle)),.055)),
        [[0,.049,.051],[.52,.067,.056],[1,.058,.048]], shades.leather);
    }
    function drawHand(point, sign = 1) {
      const offset = first ? V.scale([-0.048 * sign, 0.085, -0.18], relaxed) : [0, 0, 0];
      const charged = sign > 0 ? swordView : shieldView;
      return arm(V.add(point, V.add(offset, charged)), sign);
    }
    drawGear(gear, drawHand, point => drawHand(point, -1), equipment.toWorld, tabard);
  }

  Warloop.drawSoldier = drawSoldier;
})();
