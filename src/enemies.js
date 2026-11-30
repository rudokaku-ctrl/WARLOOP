(() => {
  'use strict';

  const { V, place, clamp } = Warloop;
  const threatNames = ['人間', '魔物', '大型魔物', '上級魔物', '災厄級魔物', '神話級魔物'];
  const attack = (id, range, radius, windup, cooldown, effect, extras = {}) =>
    ({ id, range, radius, windup, cooldown, effect, ...extras });
  const enemies = {
    soldier: ['兵士',1,44,0,14,.82,1,.36,'human','79625b',12,[attack('melee',1.36,1,.47,1.25,'dust')]],
    knight: ['重装兵',1,78,.38,19,.49,1.13,.46,'human','738088',16,[attack('melee',1.65,1.1,.90,2.1,'dust')]],
    archer: ['弓兵',1,35,0,12,.78,1,.36,'human','637f51',14,[attack('arrow',19,.11,.7,2.2,'gold',{speed:21})]],
    rider: ['騎馬兵',1,69,.12,18,1.55,1.35,1.04,'mount','80523c',19,[attack('charge',10,1.15,1,3.4,'dust',{speed:10,length:9})]],
    apprentice: ['見習い魔法使い',1,49,.04,16,.73,1,.39,'human','803e73',17,[attack('orb',19,.24,.57,2.5,'violet',{speed:12})]],
    goblin: ['ゴブリン',2,47,.04,13,1.23,.74,.32,'human','76a04f',20,[attack('charge',5,.58,.41,2,'venom',{speed:8,length:4.8})]],
    orc: ['オーク',2,110,.16,28,.70,1.53,.57,'human','496d43',28,[attack('slam',3.6,2.7,.86,3.1,'dust')]],
    cyclops: ['サイクロプス',3,194,.21,34,.61,2.55,1.04,'human','9b7763',45,[attack('slam',6,4.6,1.2,4.3,'dust',{shake:.075})]],
    cerberus: ['ケルベロス',3,229,.17,29,1.02,1.58,1.90,'beast','533b46',52,[
      attack('fan',15,.38,1,4.1,'fire',{speed:14,head:0,spread:.23,shots:3}),
      attack('zone',17,3.1,1.1,4.5,'ice',{head:1,linger:2.6}),
      attack('zone',18,2.65,1.15,4.4,'gold',{head:2})]],
    worm: ['サンドワーム',3,245,.23,38,.87,1.36,1.6,'worm','996347',57,[attack('eruption',20,3.8,1.4,4.8,'dust',{shake:.08})]],
    dragon: ['ドラゴン',4,390,.22,39,.90,2.10,2.9,'dragon','884945',89,[
      attack('fan',23,.62,1.6,5.3,'fire',{speed:15,spread:.54,shots:7,shake:.075}),
      attack('slam',8,6,1.5,4.5,'dust',{shake:.10})]],
    giant: ['巨人',4,450,.29,48,.48,4.7,1.75,'human','877662',99,[attack('slam',11,8,1.7,5.6,'dust',{shake:.11})]],
    kraken: ['クラーケン',5,570,.25,45,.31,2.27,3.8,'kraken','526188',135,[attack('tentacles',27,3.6,1.8,5.8,'violet',{zones:5,shake:.10})]],
    behemoth: ['ベヒーモス',5,780,.34,59,.60,3.15,4.0,'beast','526266',166,[attack('quake',20,14,2.2,7,'dust',{zones:3,shake:.14})]],
    angel: ['堕天使',6,860,.26,50,.89,2.65,2.85,'angel','202e52',210,[
      attack('pillars',36,3.6,1.85,6.3,'light',{zones:4,shake:.06}),
      attack('fan',32,.52,1.65,5.8,'dark',{speed:17,spread:.69,shots:7})]],
    serpent: ['世界蛇',6,1500,.32,64,.68,3.2,4.1,'serpent','4f806a',295,[
      attack('quake',31,21,2.5,8.8,'venom',{zones:3,shake:.14}),
      attack('fan',37,.80,2.1,6.6,'dark',{speed:17,spread:.81,shots:9,shake:.10})]],
  };

  const enemyTypes = Object.fromEntries(Object.entries(enemies).map(([key, row]) => {
    const [name, tier, hp, armor, damage, speed, size, radius, rig, tint, xp, abilities] = row;
    const profile = { human: [1.92, 1], mount: [2.85, 1.65], beast: [2.28, 1.85], worm: [4.15, 1.12],
      dragon: [2.65, 1.9], kraken: [2.6, 1], angel: [1.95, 1], serpent: [1.58, 1] }[rig];
    return [key, { name, tier, hp, armor, damage, speed, size, radius, rig, tint, xp, abilities,
      height: size * profile[0], depth: radius * profile[1], notice: 20 + tier * 5,
      recovery: .45 + tier * .20, weight: clamp(.47 + tier * .11 + armor, .5, 1.7),
      flight: key === 'angel' ? 3.35 : key === 'dragon' ? 4.0 : 0,
      footprint: rig === 'serpent' ? 25 : rig === 'dragon' ? 10 : rig === 'kraken' ? 9 : radius * 2,
      drawRange: 65 + tier * 15, sound: 'enemy' + tier }];
  }));

  const palettes = {
    dust: [1,.70,.35], gold: [1,.82,.33], violet: [.77,.42,1], venom: [.52,.91,.31],
    fire: [1,.29,.08], ice: [.30,.78,1], light: [1,.91,.66], dark: [.43,.32,.90],
  };

  function serpentPoints(actor, clock, count = 18) {
    return Array.from({ length: count + 1 }, (_, i) => {
      const t = i / count;
      const p = place([Math.sin(t * 11.5 - clock * 1.9) * Math.sin(t * Math.PI) * 6.7,
        1.05 + 3.3 * Math.exp(-t * 12) + Math.sin(t * 11 - clock * 1.5) * .43, t * 45], actor);
      if (actor.heightAt) p[1] += actor.heightAt(p[0],p[2])-actor.heightAt(actor.position[0],actor.position[2]);
      return p;
    });
  }

  function enemyBoxes(actor) {
    const { stats } = actor;
    if (!stats || actor.burrowed) return [];
    if (stats.rig === 'serpent') return serpentPoints(actor, actor.worldClock ?? 0, 15).map((position,i) => {
      const width = 2.52 * (1 - i / 21);
      return Warloop.hitBox({ position, yaw: actor.yaw }, { center: [0,0,0], half: [width,width * .74,2.2] });
    });
    return [Warloop.hitBox(actor, { center: [0,stats.height * .49,0],
      half: [stats.radius,stats.height * .49,stats.depth] })];
  }

  function enemyMuzzle(actor, ability) {
    const size = actor.stats.size;
    const local = actor.kind === 'archer' ? [-.34,1.60,-.91]
      : actor.kind === 'cerberus' ? [(ability.head - 1) * .64, 1.95, -1.22]
      : actor.kind === 'dragon' ? [0, 2.25, -1.55] : actor.kind === 'serpent' ? [0, 1.34, -1.45]
        : [.29, 1.48, -.62];
    return place(V.scale(local, size), actor);
  }

  Object.assign(Warloop, { enemyTypes, threatNames, enemyPalettes: palettes, serpentPoints, enemyBoxes, enemyMuzzle });
})();
