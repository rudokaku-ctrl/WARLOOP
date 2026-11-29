(() => {
  'use strict';

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  const V = {
    add: (a, b) => a.map((value, i) => value + b[i]),
    sub: (a, b) => a.map((value, i) => value - b[i]),
    scale: (a, n) => a.map(value => value * n),
    lerp: (a, b, t) => a.map((value, i) => mix(value, b[i], t)),
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
    ],
    length: a => Math.hypot(...a),
    unit: a => V.scale(a, 1 / (V.length(a) || 1)),
  };
  const rotate = ([x, y, z], yaw) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return [x * c - z * s, y, x * s + z * c];
  };
  const place = (local, actor) => V.add(actor.position, rotate(local, actor.yaw));
  const localize = (point, actor) => rotate(V.sub(point, actor.position), -actor.yaw);

  // Local forward is -Z. Every attack pose supplies the hand and blade direction.
  const slash = [
    { at: 0, hand: [0.46, 1.22, -0.47], blade: [0.25, 0.83, -0.49] },
    { at: 0.40, hand: [0.74, 1.58, 0.19], blade: [0.96, 0.19, 0.12] },
    { at: 0.60, hand: [0.54, 1.48, -0.52], blade: [0.48, 0.09, -0.87] },
    { at: 0.75, hand: [-0.43, 1.22, -0.47], blade: [-0.86, -0.13, -0.48] },
    { at: 1, hand: [0.46, 1.22, -0.47], blade: [0.25, 0.83, -0.49] },
  ];
  const reverseSlash = [
    slash[0],
    { at: 0.40, hand: [-0.39, 1.57, -0.39], blade: [-0.96, 0.19, 0.12] },
    { at: 0.60, hand: [-0.16, 1.50, -0.60], blade: [-0.42, 0.09, -0.90] },
    { at: 0.75, hand: [0.78, 1.22, -0.40], blade: [0.86, -0.13, -0.48] },
    slash.at(-1),
  ];
  const thrust = [
    slash[0],
    { at: 0.23, hand: [0.37, 1.32, -0.20], blade: [0.06, 0.12, -1] },
    { at: 0.40, hand: [0.27, 1.37, -0.12], blade: [0, 0, -1] },
    { at: 0.63, hand: [0.27, 1.37, -0.77], blade: [0, 0, -1] },
    { at: 0.75, hand: [0.27, 1.37, -0.77], blade: [0, 0, -1] },
    { at: 0.88, hand: [0.36, 1.32, -0.37], blade: [0.07, 0.40, -1] },
    slash.at(-1),
  ];
  const overheadSlash = [
    slash[0],
    { at: 0.40, hand: [0.33, 1.77, -0.18], blade: [0.09, 0.95, -0.29] },
    { at: 0.60, hand: [0.16, 1.52, -0.61], blade: [0.02, -0.04, -0.99] },
    { at: 0.75, hand: [0.06, 1.03, -0.53], blade: [-0.03, -0.86, -0.50] },
    slash.at(-1),
  ];

  window.Warloop = {
    clamp, mix, smooth, V, rotate, place, localize,
    controls: {
      actionScale: 1.5,
      actionGap: 11,
      attackOffset: [8, 3],
      guardLift: 0.42,
      moveZone: { width: 0.40, height: 0.62, initial: [0, 1] },
      stickTravel: 0.36,
      stickDeadZone: 0.12,
      flick: { fraction: 0.24, minDistance: 19, maxDistance: 35, verticalBias: 1 },
      dodgeFlick: {
        fraction: 0.27, minDistance: 20, maxDistance: 31,
        maxTime: 0.19, minSpeed: 440, sampleTimeLimit: 0.035,
      },
      dash: { enterDistance: 0.78, exitDistance: 0.66, enterAngle: 26, exitAngle: 34 },
    },
    rules: {
      maxHp: 100, maxStamina: 100, staminaRegen: 11,
      guardDrain: 23, cancelCost: 8,
      guardRecovery: 0.18, blockedRecovery: 0.48,
      hitStagger: 0.40,
      blockStagger: 0.40,
      hitRetreat: 0.56,
      blockRetreat: 0.43,
      reboundDistance: 0.28,
      walkSpeed: 2.45, sprintSpeed: 4.15, combatSpeed: 0.35,
      dodge: { distance: 1.45, travel: 0.42, recovery: 0.14 },
      gravity: 16, jumpSpeed: 5.25, jumpMinRise: 0.09, jumpMaxRise: 0.68,
      jumpProbe: 0.78, radius: 0.32, height: 1.88, fieldLimit: 41,
      dummyHp: 92, dummyStagger: 0.26, dummyRespawn: 3.5, itemHeal: 35, itemRespawn: 12,
      testDamage: 27, testDelay: 0.82,
    },
    feedback: {
      eye: [0, 1.74, -0.075], eyeBob: 0.014,
      hurtFade: 0.29, shakeTime: 0.17, shakeStrength: 0.024,
      dodge: {
        response: 18, eyeShift: 0.075, eyeDip: 0.052, followDip: 0.023, pitch: 0.026, roll: 0.065,
        dustSpacing: 0.23, dustTime: 0.24, dustReach: 0.24, dustOpacity: 0.34, dustLimit: 24,
      },
      impactLimit: 12,
      hit: { time: 0.15, sparks: 5, reach: 0.26, color: [1, 0.96, 0.76] },
      block: { time: 0.21, sparks: 8, reach: 0.43, color: [1, 0.81, 0.45] },
      wood: { time: 0.15, sparks: 5, reach: 0.25, color: [1, 0.78, 0.49] },
      stone: { time: 0.16, sparks: 6, reach: 0.29, color: [0.94, 0.92, 0.79] },
    },
    weapon: {
      id: 'arming-sword', name: '片手剣', allowsShield: true,
      damage: 28, chargeDamage: [1, 1.48, 2.12],
      attackCost: [14, 23, 35], chargeAt: [0, 0.32, 0.90],
      windup: 0.40, active: 0.30, recovery: 0.40, cancelToAttackTime: 0.19,
      bladeStart: 0.12, bladeLength: 1.12, bladeRadius: 0.105, terrainBladeRadius: 0.045,
      motion: { left: slash, right: reverseSlash, up: thrust, down: overheadSlash },
      slashEffect: {
        color: [1, 1, 1], opacity: 0.42, rimOpacity: 0.68, fade: 0.12,
        // Along the strike capsule, from the near cap to the far cap.
        profile: [[0, 0], [0.30, 0.32], [0.77, 1], [1, 0]],
      },
      thrustEffect: { color: [0.87, 0.95, 1], opacity: 0.58, fade: 0.12 },
      aimLimit: 0.60,
      shieldBlockCost: 12, swordBlockCost: 17,
      moveScale: 1, ability: null,
      guardSetup: 0.26,
      guardVolumes: {
        shield: { center: [-0.13, 1.36, -0.63], half: [0.47, 0.55, 0.15] },
        sword: { center: [0.01, 1.49, -0.59], half: [0.51, 0.23, 0.13] },
      },
    },
  };
})();
