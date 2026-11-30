(() => {
  'use strict';

  const { V, rotate, clamp, enemyPalettes, enemyMuzzle, meleeHalfAngle, meleeDistance, chargeWidth } = Warloop;
  const white = [1,.98,.87], turn = Math.PI * 2;
  function tri(data,a,b,c,tint,alpha) { data.push(...a,...tint,alpha,...b,...tint,alpha,...c,...tint,alpha); }
  function quad(data,a,b,c,d,tint,alpha) {
    tri(data,a,b,c,tint,alpha); tri(data,a,c,d,tint,alpha);
  }

  function marker(data,world,center,radius,tint,weight,fill = false,start = 0,span = turn) {
    const edge = Math.min(radius*.22,.07+radius*.012), steps = radius > 5 ? 40 : 24;
    const point = (r,i) => {
      const angle=start+i*span/steps;
      const x=center[0]+Math.cos(angle)*r, z=center[2]+Math.sin(angle)*r;
      return [x,world.heightAt(x,z)+.105,z];
    };
    const middle=point(0,0);
    for(let i=0;i<steps;i++) {
      const a=point(radius,i), b=point(radius,i+1), c=point(radius-edge,i+1), d=point(radius-edge,i);
      quad(data,a,b,c,d,tint,weight);
      if(fill) tri(data,middle,c,d,tint,weight*.14);
    }
  }

  function route(data,world,from,to,width,tint,alpha) {
    const dx=to[0]-from[0],dz=to[2]-from[2], length=Math.hypot(dx,dz);
    if(length<.01)return;
    const side=[-dz/length*width,0,dx/length*width];
    const ground=(p,direction)=> {
      const q=V.add(p,V.scale(side,direction));
      q[1]=world.heightAt(q[0],q[2])+.09;
      return q;
    };
    for(let i=0;i<10;i++) {
      const a=V.lerp(from,to,i/10),b=V.lerp(from,to,(i+1)/10);
      quad(data,ground(a,-1),ground(b,-1),ground(b,1),ground(a,1),tint,alpha*(i%2 ? .62 : 1));
    }
  }

  function fleck(data,p,size,tint,a,y = size) {
    const [x,h,z]=p;
    const top=[x,h+y,z], low=[x,h-y*.5,z];
    const left=[x-size,h,z-size*.53],right=[x+size,h,z-size*.53], back=[x,h,z+size];
    tri(data,top,left,right,tint,a); tri(data,top,right,back,tint,a);tri(data,top,back,left,tint,a);
    tri(data,low,right,left,tint,a); tri(data,low,back,right,tint,a);tri(data,low,left,back,tint,a);
  }

  function pillar(data,p,width,height,tint,a,curve = 0) {
    let y=0, last=p;
    for(let i=0;i<5;i++){
      y+=height/5;
      const next=V.add(p,[Math.sin(i*1.2+curve)*width*.6,y,Math.cos(i+curve)*width*.5]);
      quad(data,V.add(last,[-width,0,0]),V.add(last,[width,0,0]),V.add(next,[width*.70,0,0]),
        V.add(next,[-width*.70,0,0]),tint,a*(1-i*.13));
      quad(data,V.add(last,[0,0,-width]),V.add(last,[0,0,width]),V.add(next,[0,0,width*.70]),
        V.add(next,[0,0,-width*.70]),tint,a*(1-i*.13));
      last=next;
    }
  }

  function drawEnemyEffects(data, world, eye) {
    const { enemyCombat, clock } = world;
    const near=(point,radius=0)=>Math.hypot(point[0]-eye[0],point[2]-eye[2])<72+radius;
    for(const actor of world.enemies) {
      const { action }=actor;
      if(!near(actor.position,actor.stats.footprint) || !actor.hp)continue;
      if(actor.burrowed || clock-actor.spawnAt < .65) {
        const from=enemyCombat.ground(actor.position);
        for(let i=0;i<7;i++) {
          const angle=i*turn/7, step=(clock*2+i*.16)%1;
          const p=V.add(from,[Math.cos(angle)*actor.stats.radius*step,.20+step*.88,Math.sin(angle)*actor.stats.radius*step]);
          fleck(data,p,.13+step*.20,enemyPalettes.dust,.38*(1-step));
        }
      }
      if(actor.state!=='swing' || !action) continue;
      const { ability, marks, target, yaw }=action, tint=enemyPalettes[ability.effect];
      const progress=clamp(actor.elapsed/actor.duration,0,1);
      const weight=.46+progress*.37;
      if(ability.id==='charge') {
        const end=V.add(actor.position,rotate([0,0,-ability.length],yaw));
        const width=chargeWidth(actor,ability);
        route(data,world,actor.position,end,width,tint,weight*.62);
        marker(data,world,enemyCombat.ground(end),width,tint,weight);
      } else if (ability.id==='melee') {
        marker(data,world,marks[0],meleeDistance(ability),tint,weight,true,yaw-Math.PI*.5-meleeHalfAngle,meleeHalfAngle*2);
      } else if(ability.speed) {
        const muzzle=enemyMuzzle(actor,ability);
        const source=enemyCombat.ground(actor.position);
        route(data,world,source,target,ability.spread ? .32+ability.spread*2 : .26,tint,weight*.37);
        if(ability.spread) {
          const projected=V.sub(target,source);
          for(const side of [-1,1]) route(data,world,source,V.add(source,rotate(projected,side*ability.spread)),.16,tint,weight*.47);
        }
        fleck(data,muzzle,.09 + ability.radius*progress,tint,weight);
        if(ability.id==='arrow') {
          const tip=V.add(muzzle,V.scale(V.unit(V.sub(V.add(target,[0,1.1,0]),muzzle)),.55));
          tri(data,muzzle,V.add(tip,[.05,0,0]),V.add(tip,[-.05,0,0]),white,.84);
        }
      } else {
        for(const mark of marks) {
          marker(data,world,mark,ability.radius,tint,weight,true);
          if(ability.radius>2) marker(data,world,mark,ability.radius*(.24+.73*progress),tint,.40);
        }
      }
    }

    for(const zone of enemyCombat.zones) if(near(zone.mark,zone.radius))
      marker(data,world,zone.mark,zone.radius,enemyPalettes[zone.effect],Math.min(.72,zone.remaining),true);
    for(const shot of enemyCombat.shots) {
      if(!near(shot.position))continue;
      const { position:p, radius:r }=shot,tint=enemyPalettes[shot.effect], direction=V.unit(shot.velocity);
      const tail=V.sub(p,V.scale(direction,shot.arrow ? 1.05 : r*3.5));
      const side=V.scale(V.unit(V.cross(direction,[0,1,0])),shot.arrow ? .040 : r*.4);
      quad(data,V.sub(tail,side),V.add(tail,side),V.add(p,side),V.sub(p,side),tint,.78);
      fleck(data,p,shot.arrow ? .095 : r,shot.arrow ? white : tint,.90);
      if(!shot.arrow) for(let i=1;i<=4;i++){
        const q=V.add(V.lerp(p,tail,i/5),[Math.sin(clock*18+i*3)*r*.60,i*r*.37,0]);
        fleck(data,q,r*(.85-i*.16),i%2 ? tint : [.31,.23,.20],.52-i*.086);
      }
    }
    for(const e of enemyCombat.effects) {
      const { position:p, radius:r, style, actor }=e;
      if(!near(p,r))continue;
      const id=e.ability, tint=enemyPalettes[style];
      const age=clamp(e.age/e.keep,0,1),fade=1-age;
      const onGround=Math.abs(p[1]-world.heightAt(p[0],p[2]))<.3;
      if(onGround) {
        marker(data,world,p,r*(.12+.88*Math.sqrt(age)),tint,.85*fade);
        if(r>3) marker(data,world,p,r*(.19+.76*age),tint,.47*fade);
      }
      const big=actor.stats.tier>=4, count=big && near(p,-34) ? 16 : 7;
      if(id==='pillars')pillar(data,p,r*.31,11,tint,.67*fade);
      if(id==='zone' && style === 'gold')pillar(data,p,.15,6.8,tint,.90*fade,actor.id);
      if(id==='tentacles') for(let i=0;i<3;i++) {
        const q=V.add(p,[Math.cos(i*2)*r*.57,0,Math.sin(i*2)*r*.57]);
        pillar(data,q,.46,Math.sin(age*Math.PI)*4.6+.15,tint,.82*fade,clock*3+i);
      }
      for(let i=0;i<count;i++) {
        const angle=i*2.4+actor.id, spread=r*(.12+age*.71)*(.71+(i%4)*.12);
        const x=p[0]+Math.cos(angle)*spread,z=p[2]+Math.sin(angle)*spread;
        const y=(onGround ? world.heightAt(x,z) : p[1])+.18+Math.sin(age*Math.PI)*(.75+i%4*.26)*Math.min(2.4,r);
        fleck(data,[x,y,z],Math.min(.44,.14+r*.028)*(1-age*.45),i%3?tint:white,.64*fade);
        if(id==='quake' && onGround) {
          const point=V.lerp(p,[x,y,z],.52);
          route(data,world,point,[x,y,z],.039+r*.006,[.20,.13,.09],fade*.69);
        }
      }
    }
  }
  Warloop.drawEnemyEffects=drawEnemyEffects;
})();
