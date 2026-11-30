(() => {
  'use strict';

  const { rules, smooth } = Warloop;
  const obstacle = (kind, x, z, width, depth, height) => ({ kind, x, z, width, depth, height });
  const routeX = z => Math.sin(z * .082) * 6 + Math.sin(z * .027) * 4;
  const hills = [
    [-29,-18,22,18,4.4], [33,-28,24,18,6.2], [-39,35,27,20,5.4],
    [36,32,24,29,4.9], [12,-66,23,21,6.0], [-48,-62,24,23,7.2], [57,1,19,30,5.6],
    [-12,73,32,20,4.0], [57,66,24,22,5.7],
  ];
  const terrain = [
    obstacle('step', -5.5, .4, 2.5, 2, .38), obstacle('step', -5.5, -1.38, 2.5, 1.56, .65),
    obstacle('fence', -8.1, -5.3, 3.1, .32, .52), obstacle('fence', -4.8, -5.3, 3.1, .32, .52),
    obstacle('rock', -2.6, -6.7, 1.35, 1.12, .53), obstacle('rock', 7.6, .1, 1.65, 1.47, .66),
    obstacle('boulder', 9.8, -3.9, 2.25, 1.9, 1.45), obstacle('boulder', -9.2, 4.3, 2.1, 1.75, 1.37),
    obstacle('fence', 2.6, -9, 3.9, .32, .52),
    ...[[-24,7], [29,-8], [-35,-37], [39,8], [-14,33], [29,44], [-26,-60], [40,-63], [-51,9], [46,60]]
      .map(([x,z], i) => obstacle(i % 2 ? 'rock' : 'boulder', x, z, 2 + i % 3, 1.8 + i % 3, .9 + i % 3 * .38)),
    ...[[-28,23,5],[-21,23,5],[-31,25,1.2],[-31,29,1.2],[-24,32,9],[19,-48,7],[27,-48,5],[31,-43,1.1]]
      .map(([x,z,w],i) => obstacle('step', x, z, w, i === 2 || i === 3 || i === 7 ? 3.7 : .8, 1.1 + i % 3 * .63)),
    ...[[-19,19],[17,-38],[25,-38],[-37,-49],[15,51]].map(([x,z]) => obstacle('fence',x,z,4.4,.32,.74)),
  ];
  const items = [[-2.5,2.55],[7.4,-6.5],[-7.5,-8.5],[-22,22],[24,-42],[-40,-39],[30,29],[7,56],[-22,-57]];

  function sampleHeight(x, z) {
    if (Math.abs(x) < 16 && Math.abs(z) < 16) return 0;
    let height = 0;
    for (const [cx, cz, rx, rz, rise] of hills) {
      const dist = Math.hypot((x - cx) / rx, (z - cz) / rz);
      if (dist < 1) height += rise * smooth(1 - dist);
    }
    const routeClearance = Math.abs(x - routeX(z));
    return height * (.58 + .42 * smooth(Math.min(1, routeClearance / 10)));
  }

  const extent = 96, cell = 2, side = extent * 2 / cell + 1;
  const heights = new Float32Array(side * side);
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    heights[j * side + i] = sampleHeight(i * cell - extent, j * cell - extent);
  }

  function heightAt(x, z) {
    const u = Math.min(side - 1, Math.max(0, (x + extent) / cell));
    const v = Math.min(side - 1, Math.max(0, (z + extent) / cell));
    const i = Math.min(side - 2, Math.floor(u)), j = Math.min(side - 2, Math.floor(v));
    const a = u - i, b = v - j, index = j * side + i;
    const h00 = heights[index], h10 = heights[index + 1], h01 = heights[index + side], h11 = heights[index + side + 1];
    return b >= a ? h00 + (h01 - h00) * b + (h11 - h01) * a : h00 + (h10 - h00) * a + (h11 - h10) * b;
  }

  function blockBase(block) {
    const { x, z, width, depth } = block;
    return Math.min(heightAt(x, z), ...[-1, 1].flatMap(i => [-1, 1].map(j =>
      heightAt(x + i * width / 2, z + j * depth / 2))));
  }

  function createField(mode = 'normal') {
    if (mode === 'test') return { heightAt: () => 0, routeX: () => 0, extent, cell, blocks: [], items: [] };
    return { heightAt, routeX, extent, cell, blocks: terrain.map(block => ({ ...block, base: blockBase(block) })),
      items: items.map(([x,z]) => ({ position: [x,heightAt(x,z),z], cooldown: 0 })) };
  }

  Object.assign(Warloop, { createField });
})();
