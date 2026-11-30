(() => {
  'use strict';

  const { Mesh, V, hex, clamp, smooth, drawMage, serpentPoints } = Warloop;
  const scratch = new Mesh();
  const color = { iron: hex('a4b0bc'), steel: hex('59616e'), horn: hex('e3d7b5'),
    leather: hex('522f22'), eye: hex('ffc664'), black: hex('232331'), skin: hex('ae886d') };
  const tone = (tint, n) => V.scale(tint, n);
  const put = (mesh, point, dimensions, tint, seed = 0) =>
    mesh.stone([point[0],point[1]-dimensions[1]/2,point[2]], dimensions,tint,seed);
  const limb = (mesh,a,b,size,tint,end = size*.75,sides = 5) =>
    mesh.beam(a,b,size,tint,sides,end);
  const bend = (a,b,s,z) => [a[0],(a[1]+b[1])*.5+s,(a[2]+b[2])*.5+z];

  function anatomy(actor, clock) {
    const gait = actor.motion.gait * Math.PI * 2;
    const motion = Math.min(1,actor.motion.speed/2.5);
    const progress = actor.duration ? clamp(actor.elapsed/actor.duration,0,1) : 0;
    const attack = actor.state === 'swing' ? smooth(progress) : actor.state === 'recover' ? 1-smooth(progress) : 0;
    const hurt = actor.staggered ? Math.sin(progress*Math.PI) : 0;
    const fall = actor.state === 'dead' ? smooth(progress) : 0;
    return { gait,motion,attack,hurt,fall,bob: Math.sin(clock*3.1+actor.id)*.035 + Math.cos(gait*2)*motion*.055 };
  }

  function animalLeg(mesh,x,z,h,gait,motion,tint,sides) {
    const hip = [x,h,z];
    const foot = [x,.08+Math.max(0,Math.cos(gait))*motion*.28,z+Math.sin(gait)*motion*.69];
    const knee = bend(hip,foot,.05,z < 0 ? .22 : -.28);
    limb(mesh,hip,knee,.23,tint,.16,sides);
    limb(mesh,knee,foot,.15,tone(tint,.80),.091,sides);
    put(mesh,[x,foot[1],foot[2]-.09],[.29,.17,.30],color.black);
  }

  function human(mesh,actor,clock,detailed,tint,motion) {
    const local = Object.create(actor);
    Object.assign(local,{ position:[0,0,0],yaw:0 });
    drawMage(mesh,local,false,clock,detailed);
    const { attack,bob,fall } = motion;
    if (fall > .1) return;
    const type = actor.kind;
    if (type === 'knight') {
      for (const sign of [-1,1]) {
        put(mesh,[sign*.33,1.49+bob,.01],[.30,.24,.41],color.iron,sign);
        put(mesh,[sign*.17,.58,.0],[.20,.27,.27],color.iron,sign);
      }
      put(mesh,[0,1.34,-.125],[.53,.50,.28],color.steel);
      limb(mesh,[-.18,1.54,-.24],[.16,1.16,-.24],.052,color.iron);
    } else if (type === 'archer') {
      const hand = [-.37,1.30+.30*attack,-.43-.35*attack];
      const bow = [[-.13,-.47,0],[0,-.24,-.17],[0,0,-.23],[0,.24,-.17],[-.13,.47,0]].map(p=>V.add(hand,p));
      for (let i=1;i<bow.length;i++) limb(mesh,bow[i-1],bow[i],.037,color.leather,.030);
      const string = V.add(hand,[-.13,0,.09+attack*.37]);
      limb(mesh,bow[0],string,.011,color.horn,.011,3);
      limb(mesh,string,bow.at(-1),.011,color.horn,.011,3);
      limb(mesh,[.24,1.02,.14],[.32,1.65,.19],.096,color.leather);
    } else if (type === 'apprentice') {
      put(mesh,[0,1.94,.03],[.61,.14,.55],tint);
      put(mesh,[.05,2.12,.06],[.34,.44,.33],tone(tint,.74));
    } else if (type === 'angel') {
      put(mesh,[0,1.75,-.155],[.28,.24,.13],color.iron);
      for(const sign of [-1,1]) put(mesh,[sign*.073,1.77,-.226],[.071,.026,.023],color.eye);
      for(let i=0;i<8;i++){
        if(i===4 || i===5)continue;
        const at=a=>[Math.cos(a)*.34,2.20+Math.sin(a)*.31,.085];
        limb(mesh,at(i*Math.PI/4),at((i+1)*Math.PI/4),.031,color.eye,.025,4);
      }
    } else if (['goblin','orc','cyclops','giant'].includes(type)) {
      const eyeY = 1.76 + bob;
      put(mesh,[0,1.76+bob,-.012],[.39,.43,.37],tint,type.length);
      if (type === 'cyclops') {
        put(mesh,[0,eyeY+.05,-.218],[.28,.215,.11],color.iron);
        put(mesh,[0,eyeY+.053,-.270],[.111,.14,.048],color.eye);
      } else {
        for (const sign of [-1,1]) {
          put(mesh,[sign*.10,eyeY,-.203],[.064,.055,.041],color.eye);
          if (type === 'goblin') mesh.triangle([sign*.16,eyeY+.10,0],[sign*.44,eyeY+.18,.019],[sign*.18,eyeY-.09,-.045],tint);
          if (type === 'orc') limb(mesh,[sign*.106,eyeY-.138,-.20],[sign*.16,eyeY-.055,-.236],.042,color.horn,0);
        }
      }
      if (type !== 'goblin') {
        const hand = V.lerp([.53,1.22,-.48],[.14,1.38,-.72],attack);
        const tip = V.add(hand,[.26+.09*attack,.55-.70*attack,-.38]);
        limb(mesh,hand,tip,.08,color.leather);
        put(mesh,tip,[.32,.41,.36],type === 'orc' ? color.iron : tone(tint,.69));
      }
    }
  }

  function mount(mesh,actor,clock,detailed,tint,motion) {
    const { gait,bob,motion: stride,attack,fall } = motion;
    const dark = tone(tint,.74), y = 1.26+bob-fall*.75;
    const gaitWeight = stride*(1-fall);
    put(mesh,[0,y,.16],[.96,.93,2.05],tint);
    put(mesh,[0,y,-.50],[.91,.82,.86],dark);
    limb(mesh,[0,y,-.47],[0,y+.66,-1.05],.32,tint,.235,6);
    put(mesh,[0,y+.62,-1.22],[.48,.55,.81],tint);
    put(mesh,[0,y+.42,-1.52],[.43,.35,.43],dark);
    for (const side of [-1,1]) {
      limb(mesh,[side*.15,y+.84,-1.06],[side*.20,y+1.11,-1.05],.08,dark,0);
      for (const z of [-.56,.69]) animalLeg(mesh,side*.30,z,y-.16,gait+side*1.8+z*2.4,gaitWeight,dark,5);
    }
    limb(mesh,[0,y+.24,1.02],[Math.sin(gait)*.33,y-.33,1.69],.115,dark,.029);
    put(mesh,[0,y+.38,.13],[.82,.23,.91],color.leather);
    const rider = new Mesh();
    drawMage(rider,Object.assign(Object.create(actor),{
      position:[0,0,0],yaw:0,kind:'soldier',stats:{ ...actor.stats, rig:'human' },
    }),false,clock,false);
    for (let i=0;i<rider.data.length;i+=9) {
      const yy=rider.data[i+1];
      rider.data[i]*=yy<.88 ? 1.65 : 1;
      rider.data[i+2]+=yy<.88 ? .23*(1-yy) : 0;
      rider.data[i+1]= yy<.88 ? .63+yy*.35 : yy;
    }
    mesh.append(rider,[0,y-.16,.16],-.20*attack,.78);
    limb(mesh,[.32,y+.86,.12],[.48,y+.79,-2.02],.043,color.leather,.025);
    limb(mesh,[.48,y+.79,-2.02],[.49,y+.72,-2.43],.083,color.iron,0);
  }

  function beast(mesh,actor,motion,tint,detailed) {
    const { gait,bob,motion: stride,attack,fall,hurt } = motion;
    const dragon = actor.kind === 'dragon', beast = actor.kind === 'behemoth';
    const center = 1.09+bob-fall*.80 + hurt*.12;
    const width = beast ? 2.22 : dragon ? 1.45 : 1.61;
    put(mesh,[0,center,.42],[width,1.37,2.80],tint);
    put(mesh,[0,center+.15,-.42],[width*.94,1.43,1.53],tone(tint,1.11));
    for (const side of [-1,1]) for (const z of [-.68,1.11])
      animalLeg(mesh,side*width*.36,z,center-.13,gait+side*1.6+z*2.1,stride*(1-fall),tone(tint,.76),detailed?6:4);
    const count = actor.kind === 'cerberus' ? 3 : 1;
    for (let i=0;i<count;i++) {
      const x = (i-(count-1)/2)*.65;
      const live = count === 1 || actor.action?.ability.head === i;
      const y = center+.63+(live ? attack*.35 : 0);
      const head = [x,y,-1.24-(live ? attack*.26 : 0)];
      limb(mesh,[x*.66,center+.17,-.50],head,.35,tint,.245);
      put(mesh,head,[.71,.62,.75],tone(tint,1.20),i+9);
      put(mesh,[x,y-.12,head[2]-.40],[.52,.34,.77],tone(tint,.75),i+2);
      for (const sign of [-1,1]) {
        put(mesh,[x+sign*.24,y+.064,head[2]-.265],[.115,.08,.09],color.eye,i);
        if (beast || dragon)
          limb(mesh,[x+sign*.26,y+.15,head[2]],[x+sign*(beast ? .71 : .47),y+.68,head[2]+.27],beast ? .15 : .09,color.horn,0);
        else limb(mesh,[x+sign*.23,y+.19,head[2]],[x+sign*.37,y+.57,head[2]+.09],.115,tone(tint,.75),0,4);
      }
    }
    let tail = [0,center,1.49];
    for (let i=1;i<=5;i++) {
      const p=[Math.sin(actor.worldClock*3+i*.75)*i*.17,center-i*.08,1.50+i*(dragon?.50:.28)];
      limb(mesh,tail,p,.28-i*.032,tint,.24-i*.033);
      tail=p;
    }
    if (beast || dragon) for (let i=0;i<(detailed?8:4);i++) {
      const z=-.88+i*(detailed?.34:.65);
      limb(mesh,[0,center+.48,z],[.045,center+.92+Math.cos(i)*.15,z+.22],dragon?.13:.21,color.horn,0,4);
    }
  }

  function wings(mesh,actor,motion,tint,feathers) {
    const flight = actor.flightHeight ?? 0;
    const flap = Math.sin(actor.worldClock*(feathers ? 4.5 : 5.3)+actor.id)*(.31+Math.min(.46,flight*.13));
    const span = feathers ? 2.7 : 3.32;
    const y = (feathers ? 1.49 : 1.61)-motion.fall*1.08;
    for (const sign of [-1,1]) {
      const root=[sign*.30,y,.03],joint=[sign*span*.56,y+.64+flap,.26];
      const tip=[sign*span,y+.27+flap*1.63,1.25], end=[sign*span*.78,y-.46+flap*.77,2.02];
      limb(mesh,root,joint,.113,color.steel,.079);
      limb(mesh,joint,tip,.079,tint,.024);
      mesh.triangle(root,joint,end,tone(tint,.84));
      mesh.triangle(joint,tip,end,tone(tint,1.13));
      mesh.triangle(root,end,[sign*.38,y-.53,1.73],tint);
      if (feathers) for (let i=0;i<7;i++) {
        const a=V.lerp(joint,tip,i/7), b=V.lerp(joint,tip,(i+1)/7);
        mesh.triangle(a,b,[a[0]+sign*.26,a[1]-.67-i*.043,a[2]+.66],tone(tint,.66+i*.09));
      }
    }
  }

  function tentacle(mesh,from,angle,length,tint,clock,strike,detailed) {
    const n=detailed?7:4;
    let last=from;
    for (let i=1;i<=n;i++) {
      const t=i/n, r=length*t*(.57+strike*.35);
      const curl=Math.sin(t*5-clock*3+angle);
      const p=V.add(from,[Math.cos(angle+curl*.26)*r,length*Math.sin(t*Math.PI*.77)*(.54-strike*.29)+curl*t*.38,
        Math.sin(angle+curl*.26)*r]);
      limb(mesh,last,p,.36*(1-(i-1)/(n+1)),tone(tint,.79+t*.47),.36*(1-i/(n+1)),detailed?6:4);
      last=p;
    }
  }

  function burrow(mesh,actor,motion,tint,detailed) {
    const { attack,bob,fall } = motion;
    if (actor.kind === 'kraken') {
      const height=1.14+bob-fall;
      put(mesh,[0,height+.28,0],[2.2,2.83,2.16],tint);
      for(const sign of [-1,1])put(mesh,[sign*.48,.98,-.92],[.31,.27,.18],color.eye);
      for(let i=0;i<(detailed?8:6);i++)tentacle(mesh,[Math.cos(i)*.85,.20,Math.sin(i)*.85],i*.79,2.96,tint,
        actor.worldClock,attack*(.58+.42*Math.cos(i)),detailed);
      return;
    }
    if (actor.burrowed) {
      for(let i=0;i<4;i++)put(mesh,[Math.sin(actor.worldClock*4+i)*.45,-.04+i*.036,i*.48],
        [2.63-i*.4,.49-i*.05,1.65],tone(tint,.94-i*.09),i);
      return;
    }
    const lift=smooth(clamp((actor.worldClock-(actor.emergeAt ?? actor.spawnAt)) / .7,0,1));
    let last=[0,-.38,1.65];
    for(let i=1;i<=7;i++){
      const t=i/7, head=[Math.sin(t*4+actor.worldClock*2)*t*.42,t*(3.53-.84*fall)*lift,-1.3*t+1.55*(1-t)-attack*.60*t];
      limb(mesh,last,head,.79+t*.08,tone(tint,.76+.37*t),.84,detailed?8:5);
      const band=V.lerp(last,head,.77);
      limb(mesh,band,V.lerp(last,head,.91),.89,tone(tint,.58),.90,7);
      last=head;
    }
    const mouth=V.add(last,[0,.08,-.77]);
    put(mesh,mouth,[1.21,.97,.46],color.black);
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4;
      limb(mesh,V.add(mouth,[Math.cos(a)*.55,Math.sin(a)*.43,-.09]),
        V.add(mouth,[Math.cos(a)*.35,Math.sin(a)*.28,-.23]),.081,color.horn,0,4);
    }
  }

  function serpent(mesh,actor,clock,detailed,tint,motion) {
    const points = serpentPoints(actor,clock,detailed ? 24 : 16);
    for (const p of points) p[1] -= motion.fall*1.12;
    for(let i=1;i<points.length;i++){
      const t=i/(points.length-1), size=2.45*(1-t*.84);
      limb(mesh,points[i-1],points[i],size+.075,tone(tint,.87+.17*Math.cos(i*2)),size,detailed?8:6);
      const spine=V.add(points[i],[0,size*.78,0]);
      limb(mesh,spine,V.add(spine,[.38,size*.61,.38]),size*.36,color.horn,0,5);
    }
    const head=points[0], forward=[Math.sin(actor.yaw),0,-Math.cos(actor.yaw)];
    const muzzle=V.add(head,V.scale(forward,2.15));
    put(mesh,head,[5.9,3.8,5.7],tint,7);
    put(mesh,muzzle,[4.3,2.3,3.4],tone(tint,.69),6);
    for(const sign of [-1,1]){
      const side=[Math.cos(actor.yaw)*sign,0,Math.sin(actor.yaw)*sign];
      const rim=V.add(V.add(head,V.scale(side,2.26)),[0,.53,0]);
      put(mesh,rim,[.85,.72,.87],color.eye,sign);
      limb(mesh,V.add(rim,[0,.7,.25]),V.add(rim,V.add(V.scale(side,1.75),[0,2.58,1.19])),.55,color.horn,0,6);
    }
  }

  function drawEnemy(mesh,actor,clock,detailed) {
    const m=anatomy(actor,clock);
    const { size, rig, tint: key } = actor.stats, tint=hex(key);
    if (rig === 'serpent') {
      serpent(mesh,actor,clock,detailed,tint,m);
      return;
    }
    scratch.data.length=0;
    if (rig === 'human' || rig === 'angel') human(scratch,actor,clock,detailed,tint,m);
    if (rig === 'mount') mount(scratch,actor,clock,detailed,tint,m);
    if (rig === 'beast' || rig === 'dragon') beast(scratch,actor,m,tint,detailed);
    if (rig === 'worm' || rig === 'kraken') burrow(scratch,actor,m,tint,detailed);
    if (rig === 'dragon' || rig === 'angel') wings(scratch,actor,m,tint,rig === 'angel');
    mesh.append(scratch,actor.position,actor.yaw,size);
  }
  Warloop.drawEnemy=drawEnemy;
})();
