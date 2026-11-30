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

  const spells = {
    fire: { name: 'ファイアーボール', icon: '♨', description: '照準へ火球を飛ばす', color: [1, .34, .07], cooldown: 1.65, windup: .28,
      recovery: .24, damage: 24, speed: 15, range: 26, radius: .18, effectTime: .42,
      gather: [[.47, 1.47, -.42], [-.32, 1.27, -.43]], release: [[.24, 1.41, -.86], [-.43, 1.23, -.30]] },
    thunder: { name: 'サンダーボルト', icon: 'ϟ', description: '視界内の最も近い敵に雷を落とす', color: [1, .81, .26], cooldown: 7.8, windup: .48,
      recovery: .30, damage: 29, range: 18, effectTime: .52,
      gather: [[.37, 1.78, -.42], [-.42, 1.31, -.38]], release: [[.16, 2.00, -.57], [-.25, 1.43, -.56]] },
    ice: { name: 'アイスフィールド', icon: '❄', description: '地面を凍らせて減速と継続ダメージを与える', color: [.37, .84, 1], cooldown: 5.7, windup: .42,
      recovery: .27, damage: 6, duration: 4.2, tickInterval: .62, range: 13, radius: 2.10, height: .68, slow: .52,
      gather: [[.31, 1.33, -.61], [-.31, 1.33, -.61]], release: [[.39, 1.10, -.78], [-.39, 1.10, -.78]] },
    burst: { name: 'マジックバースト', icon: '✹', description: '周囲の複数の敵に衝撃波を放つ', color: [.76, .49, 1], cooldown: 4, windup: .36,
      recovery: .29, damage: 21, radius: 2.55, height: 1.7, effectTime: .55,
      gather: [[.15, 1.36, -.47], [-.15, 1.36, -.47]], release: [[.75, 1.44, -.45], [-.75, 1.44, -.45]] },
  };

  window.Warloop = {
    clamp, mix, smooth, V, rotate, place, localize, spells,
    enemyTypes: { soldier: { name: '兵士', hp: 44, speed: .82, damage: 14, xp: 12,
      notice: 21, reach: 1.36, windup: .47, recovery: .69 } },
    encounter: { count: 10, debugLimit: 8, respawn: 2.8, minDistance: 18, maxDistance: 48 },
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
      hitStagger: 0.40,
      hitRetreat: 0.56,
      walkSpeed: 2.45, sprintSpeed: 4.15, combatSpeed: 0.35,
      dodge: { distance: 1.45, travel: 0.42, recovery: 0.14 },
      gravity: 16, jumpSpeed: 5.25, jumpMinRise: 0.09, jumpMaxRise: 0.68,
      jumpProbe: 0.78, radius: 0.32, height: 1.88, fieldLimit: 86, drawDistance: 70,
      dummyHp: 92, dummyStagger: 0.26, dummyRespawn: 3.5, itemHeal: 35, itemRespawn: 12,
    },
    feedback: {
      eye: [0, 1.74, -0.075], eyeBob: 0.014,
      hurtFade: 0.29, shakeTime: 0.17, shakeStrength: 0.024,
      dodge: {
        response: 18, eyeShift: 0.075, eyeDip: 0.052, followDip: 0.023, roll: 0.065,
        dustSpacing: 0.23, dustTime: 0.24, dustReach: 0.24, dustOpacity: 0.34, dustLimit: 24,
      },
    },
  };
})();
