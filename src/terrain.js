(() => {
  'use strict';

  const { clamp, rules, V, rotate, firstContact } = Warloop;
  const epsilon = 1e-7;
  const skin = 0.003;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const add = (point, delta, scale) => [point[0] + delta[0] * scale, point[1] + delta[1] * scale];
  const length = ([x, z]) => Math.hypot(x, z);

  function stoneFaces(width, height, depth, seed) {
    const base = Array.from({ length: 8 }, (_, i) => {
      const angle = i * Math.PI / 4;
      const variation = 0.86 + 0.14 * Math.cos(i * 26.3 + seed);
      return [Math.cos(angle) * width * variation / 2, Math.sin(angle) * depth * variation / 2];
    });
    const low = base.map(([x, z]) => [x * 0.73, 0, z * 0.73]);
    const middle = base.map(([x, z]) => [x, height * 0.56, z]);
    const high = base.map(([x, z], i) => [x * 0.62, height * (0.86 + 0.12 * Math.sin(seed + i * 9)), z * 0.62]);
    const tip = [0, height, 0];
    return base.flatMap((_, i) => {
      const next = (i + 1) % base.length;
      return [
        [low[i], middle[i], middle[next]], [low[i], middle[next], low[next]],
        [middle[i], high[i], middle[next]], [high[i], high[next], middle[next]], [high[i], tip, high[next]],
      ];
    });
  }

  function fenceParts(block) {
    const { x, z, width: w, height: h } = block;
    const base = block.base ?? 0;
    return [
      ...[-0.45, 0, 0.45].map(f => ({ x: x + w * f, z, width: 0.13, depth: 0.15, bottom: 0, top: h })),
      { x, z, width: w, depth: 0.11, bottom: h - 0.16, top: h - 0.04 },
      { x, z, width: w, depth: 0.11, bottom: h - 0.38, top: h - 0.28 },
    ].map(part => ({ ...part, bottom: part.bottom + base, top: part.top + base }));
  }

  function castleParts() {
    const z = -24;
    const box = (center, size, paint, label, yaw = 0) => ({ shape: 'box', center, size, paint, label, yaw });
    const beam = (a, b, radius, topRadius, paint) =>
      ({ shape: 'beam', a, b, radius, topRadius, sides: 10, paint, label: 'tower' });
    const parts = [];
    for (let i = -9; i <= 9; i++) {
      if (Math.abs(i) < 2) continue;
      const x = i * 1.5;
      parts.push(box([x, 0.65, z], [1.51, 1.3, 0.8], 'stone', 'wall'));
      parts.push(box([x, 1.34, z], [1.51, 0.15, 1], 'limestone', 'wall'));
      if (i % 2 === 0) parts.push(box([x, 1.57, z], [0.8, 0.36, 0.8], 'stone', 'wall'));
    }
    for (const x of [-3.05, 3.05]) {
      parts.push(beam([x, 0, z], [x, 4.25, z], 1.5, 1.3, 'stone'));
      parts.push(beam([x, 4.25, z], [x, 4.45, z], 1.43, 1.43, 'limestone'));
      for (let i = 0; i < 8; i++) {
        const angle = i / 8 * Math.PI * 2;
        const center = [x + Math.cos(angle) * 1.17, 4.62, z + Math.sin(angle) * 1.17];
        parts.push(box(center, [0.65, 0.46, 0.49], 'stone', 'tower', angle));
      }
    }
    return parts;
  }

  function bounds(points) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const point of points) {
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], point[i]);
        max[i] = Math.max(max[i], point[i]);
      }
    }
    return { min, max };
  }

  function touchesBounds(a, b, padding) {
    for (let i = 0; i < 3; i++) {
      if (a.max[i] + padding < b.min[i] || a.min[i] - padding > b.max[i]) return false;
    }
    return true;
  }

  function strikeBox({ center, size, yaw = 0 }, material, obstacle) {
    const half = V.scale(size, 0.5);
    const cos = Math.abs(Math.cos(yaw)), sin = Math.abs(Math.sin(yaw));
    const extent = [half[0] * cos + half[2] * sin, half[1], half[0] * sin + half[2] * cos];
    return {
      center: [0, 0, 0], half, material, obstacle,
      bounds: { min: V.sub(center, extent), max: V.add(center, extent) },
      toLocal: point => rotate(V.sub(point, center), -yaw),
      toWorld: point => V.add(center, rotate(point, yaw)),
    };
  }

  // The castle's beams are vertical. These rings use the same vertex order as Mesh.beam().
  function towerFaces({ a, b, radius, topRadius, sides }) {
    const ring = (center, size, i) => {
      const angle = i * 2 * Math.PI / sides;
      return V.add(center, [size * Math.cos(angle), 0, size * Math.sin(angle)]);
    };
    const faces = [];
    for (let i = 0; i < sides; i++) {
      const p = ring(a, radius, i), q = ring(a, radius, i + 1);
      const r = ring(b, topRadius, i), s = ring(b, topRadius, i + 1);
      faces.push([p, r, s], [p, s, q], [a, p, q], [b, s, r]);
    }
    return faces;
  }

  function rockFaces({ x, z, width, depth, height, base = 0 }) {
    const faces = stoneFaces(width * 1.04, height, depth * 1.04, x);
    for (let i = 0; i < 8; i++) faces.push([[0, 0, 0], faces[i * 5][0], faces[i * 5 + 1][2]]);
    return faces.map(face => face.map(p => V.add([x, base, z], p)));
  }

  // The closest pair between two bounded segments, including endpoint and parallel cases.
  function closestEdge(start, axis, a, edge) {
    const offset = V.sub(start, a);
    const aa = V.dot(axis, axis), bb = V.dot(edge, edge), ab = V.dot(axis, edge);
    const ac = V.dot(axis, offset), bc = V.dot(edge, offset);
    const det = aa * bb - ab * ab;
    let ratio = det > epsilon ? clamp((ab * bc - bb * ac) / det, 0, 1) : 0;
    const along = (ab * ratio + bc) / bb;
    if ((along < 0 || along > 1) && aa > epsilon) {
      ratio = clamp((ab * clamp(along, 0, 1) - ac) / aa, 0, 1);
    }
    return { ratio, point: V.add(a, V.scale(edge, clamp(along, 0, 1))) };
  }

  function triangle(points) {
    const edges = points.map((p, i) => V.sub(points[(i + 1) % 3], p));
    const normal = V.unit(V.cross(edges[0], edges[1]));
    return {
      points, edges, normal, bounds: bounds(points),
      inward: edges.map(edge => V.cross(normal, edge)),
    };
  }

  function insideFace(face, point) {
    return face.points.every((a, i) => V.dot(V.sub(point, a), face.inward[i]) >= -epsilon);
  }

  function nearestOnFace(face, start, end, axis, consider) {
    const first = V.dot(V.sub(start, face.points[0]), face.normal);
    const last = V.dot(V.sub(end, face.points[0]), face.normal);
    if (first * last <= 0 && Math.abs(first - last) > epsilon) {
      const t = first / (first - last);
      const point = V.add(start, V.scale(axis, t));
      if (insideFace(face, point)) {
        consider(t, point, face.normal);
        return;
      }
    }
    for (const [point, distance, t] of [[start, first, 0], [end, last, 1]]) {
      const projected = V.sub(point, V.scale(face.normal, distance));
      if (insideFace(face, projected)) consider(t, projected, face.normal);
    }
    face.points.forEach((p, i) => {
      const { ratio, point } = closestEdge(start, axis, p, face.edges[i]);
      consider(ratio, point, face.normal);
    });
  }

  function strikeMesh(points, obstacle) {
    const faces = points.map(triangle);
    return {
      bounds: bounds(points.flat()), material: 'stone', obstacle,
      contact({ a, b, radius }) {
        const segmentBounds = bounds([a, b]);
        const axis = V.sub(b, a);
        let closest = null, distance = radius ** 2 + epsilon;
        const consider = (ratio, point, faceNormal) => {
          const outward = V.sub(V.add(a, V.scale(axis, ratio)), point);
          const gap = V.dot(outward, outward);
          if (gap >= distance) return;
          distance = gap;
          const normal = gap > epsilon && V.dot(outward, faceNormal) > 0 ? V.unit(outward) : faceNormal;
          closest = { point, normal, ratio };
        };
        for (const face of faces) {
          if (touchesBounds(segmentBounds, face.bounds, radius)) nearestOnFace(face, a, b, axis, consider);
        }
        if (closest) return closest;
        // A sample already entirely inside a solid must still stop. The closed mesh's
        // first surface on an upward ray distinguishes a point inside from one below it.
        let rise = Infinity, inside = false;
        for (const face of faces) {
          if (Math.abs(face.normal[1]) <= epsilon || a[0] < face.bounds.min[0] || a[0] > face.bounds.max[0] ||
              a[2] < face.bounds.min[2] || a[2] > face.bounds.max[2]) continue;
          const offset = V.dot(V.sub(face.points[0], a), face.normal) / face.normal[1];
          if (offset < 0 || offset >= rise || !insideFace(face, [a[0], a[1] + offset, a[2]])) continue;
          rise = offset;
          inside = face.normal[1] > 0;
        }
        if (!inside) return null;
        distance = Infinity;
        for (const face of faces) nearestOnFace(face, a, b, axis, consider);
        return closest;
      },
    };
  }

  class TerrainSpellCollision {
    constructor(terrain, includeStructures = true) {
      this.solids = terrain.flatMap(block => {
        if (block.kind === 'rock' || block.kind === 'boulder') return [strikeMesh(rockFaces(block), block.kind)];
        const base = block.base ?? 0;
        const parts = block.kind === 'fence' ? fenceParts(block) : [{ ...block, bottom: base, top: base + block.height }];
        return parts.map(({ x, z, width, depth, bottom, top }) => strikeBox(
          { center: [x, (bottom + top) / 2, z], size: [width, top - bottom, depth] },
          block.material ?? (block.kind === 'fence' ? 'wood' : 'stone'), block.kind,
        ));
      });
      if (includeStructures) {
        this.solids.push(...castleParts().map(part => part.shape === 'box' ? strikeBox(part, 'stone', part.label)
          : strikeMesh(towerFaces(part), part.label)));
      }
    }

    firstContact(samples) {
      if (!samples.length) return null;
      const envelope = bounds(samples.flatMap(({ a, b }) => [a, b]));
      const radius = samples[0].radius;
      let nearest = null;
      const candidates = this.solids.filter(shape => touchesBounds(envelope, shape.bounds, radius));
      for (const shape of candidates) {
        const contact = firstContact(samples, shape);
        if (contact && (!nearest || contact.order < nearest.order)) {
          nearest = { ...contact, material: shape.material, obstacle: shape.obstacle };
        }
      }
      return nearest;
    }
  }

  function polygon(points) {
    const edges = points.map((a, i) => {
      const vector = sub(points[(i + 1) % points.length], a);
      const size = length(vector);
      const tangent = [vector[0] / size, vector[1] / size];
      return { a, tangent, size, normal: [tangent[1], -tangent[0]] };
    });
    return { points, edges,
      minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])),
      minZ: Math.min(...points.map(p => p[1])), maxZ: Math.max(...points.map(p => p[1])),
    };
  }

  function hull(points) {
    const sorted = points.sort(([ax, az], [bx, bz]) => ax - bx || az - bz);
    const half = ordered => {
      const chain = [];
      for (const p of ordered) {
        while (chain.length >= 2) {
          const [x, z] = sub(chain.at(-1), chain.at(-2));
          const [u, v] = sub(p, chain.at(-1));
          if (x * v - z * u > epsilon) break;
          chain.pop();
        }
        chain.push(p);
      }
      return chain.slice(0, -1);
    };
    return [...half(sorted), ...half(sorted.reverse())];
  }

  function stoneProfiles(block) {
    const { x, z, width, depth, height } = block;
    const faces = stoneFaces(width * 1.04, height, depth * 1.04, x);
    // Cache the projected hull above each foot height. Each height step is at most 2.5 cm.
    const count = Math.ceil(height / 0.025);
    return Array.from({ length: count }, (_, i) => {
      const y = height * i / count;
      const points = [];
      for (const face of faces) {
        for (let j = 0; j < face.length; j++) {
          const a = face[j], b = face[(j + 1) % face.length];
          if (a[1] >= y) points.push([x + a[0], z + a[2]]);
          if ((a[1] >= y) === (b[1] >= y)) continue;
          const t = (y - a[1]) / (b[1] - a[1]);
          points.push([x + a[0] + t * (b[0] - a[0]), z + a[2] + t * (b[2] - a[2])]);
        }
      }
      return polygon(hull(points));
    });
  }

  function collider(block, part) {
    const { x, z, width, depth, bottom, top } = part;
    const profiles = block.kind === 'rock' || block.kind === 'boulder' ? stoneProfiles(block) : [
      polygon([[x - width / 2, z - depth / 2], [x + width / 2, z - depth / 2],
        [x + width / 2, z + depth / 2], [x - width / 2, z + depth / 2]]),
    ];
    return { block, bottom, top, profiles };
  }

  function near(poly, start, end, radius) {
    return Math.max(start[0], end[0]) + radius >= poly.minX && Math.min(start[0], end[0]) - radius <= poly.maxX &&
      Math.max(start[1], end[1]) + radius >= poly.minZ && Math.min(start[1], end[1]) - radius <= poly.maxZ;
  }

  // Signed distance to the outline: the nearest face inside and the nearest edge or corner outside.
  function nearest(poly, point) {
    let faceDistance = -Infinity, faceNormal, bestDistance = Infinity, bestNormal;
    for (const { a, tangent, normal, size } of poly.edges) {
      const offset = sub(point, a);
      const distance = dot(offset, normal);
      if (distance > faceDistance) {
        faceDistance = distance;
        faceNormal = normal;
      }
      const outward = add(offset, tangent, -clamp(dot(offset, tangent), 0, size));
      const gap = length(outward);
      if (gap >= bestDistance) continue;
      bestDistance = gap;
      bestNormal = gap > epsilon ? outward.map(n => n / gap) : normal;
    }
    return faceDistance <= 0 ? { distance: faceDistance, normal: faceNormal }
      : { distance: bestDistance, normal: bestNormal };
  }

  function castCircle(poly, start, delta, radius) {
    let hit = null;
    const motion = dot(delta, delta);
    const consider = (time, normal) => {
      if (time >= -epsilon && time <= 1 && (!hit || time < hit.time) && dot(delta, normal) < -epsilon) {
        hit = { time: Math.max(0, time), normal };
      }
    };
    for (const { a, tangent, normal, size } of poly.edges) {
      const offset = sub(start, a);
      const toward = dot(delta, normal);
      if (toward < -epsilon) {
        const time = (radius - dot(offset, normal)) / toward;
        const along = dot(add(offset, delta, time), tangent);
        if (along >= 0 && along <= size) consider(time, normal);
      }
      const projection = dot(offset, delta);
      const discriminant = projection ** 2 - motion * (dot(offset, offset) - radius ** 2);
      if (projection >= 0 || discriminant < 0) continue;
      const time = (-projection - Math.sqrt(discriminant)) / motion;
      consider(time, add(offset, delta, time).map(n => n / radius));
    }
    return hit;
  }

  class TerrainCollision {
    constructor(terrain, includeStructures = false) {
      this.parts = terrain.flatMap(block => {
        const base = block.base ?? 0;
        const parts = block.kind === 'fence' ? fenceParts(block) : [{ ...block, bottom: base, top: base + block.height }];
        return parts.map(part => collider(block, part));
      });
      if (includeStructures) {
        for (const part of castleParts()) {
          if (part.shape === 'box' && part.yaw) continue;
          const [x, y, z] = part.shape === 'box' ? part.center : part.a;
          const [width, height, depth] = part.shape === 'box' ? part.size : [part.radius * 2,part.b[1]-y,part.radius * 2];
          const bottom = part.shape === 'box' ? y - height / 2 : y;
          const block = { kind: part.label, x, z, width, depth, height, bottom, top: bottom + height };
          this.parts.push(collider(block, block));
        }
      }
    }

    shape(part, feet) {
      return part.profiles[clamp(Math.floor((feet - part.bottom + skin) / (part.top - part.bottom) * part.profiles.length), 0, part.profiles.length - 1)];
    }

    intersects(part, point, feet, radius = rules.radius, height = rules.height) {
      if (part.top <= feet + skin || part.bottom >= feet + height - skin) return false;
      const poly = this.shape(part, feet);
      return near(poly, point, point, radius) && nearest(poly, point).distance < radius - epsilon;
    }

    clear(point, feet, radius, height) {
      return !this.parts.some(part => this.intersects(part, point, feet, radius, height));
    }

    cameraClearance([x, y, z], reach, radius) {
      const point = [x, z];
      let clearance = reach;
      for (const part of this.parts) {
        const vertical = Math.max(part.bottom - y, y - part.top, 0);
        if (vertical >= clearance || !near(part.profiles[0], point, point, clearance)) continue;
        const distance = nearest(this.shape(part, y - radius), point).distance;
        clearance = Math.min(clearance, Math.hypot(Math.max(0, distance), vertical));
      }
      return clearance;
    }

    cast(point, delta, feet, radius = rules.radius, height = rules.height) {
      if (length(delta) <= epsilon) return null;
      const end = add(point, delta, 1);
      let best = null;
      for (const part of this.parts) {
        if (part.top <= feet + skin || part.bottom >= feet + height - skin) continue;
        const poly = this.shape(part, feet);
        if (!near(poly, point, end, radius)) continue;
        const hit = castCircle(poly, point, delta, radius);
        if (hit && (!best || hit.time < best.time)) best = { ...hit, part };
      }
      return best;
    }

    limit(point) {
      return point.map(n => clamp(n, -rules.fieldLimit, rules.fieldLimit));
    }

    resolve(point, feet, radius = rules.radius, height = rules.height) {
      let result = point;
      for (let i = 0; i < 8; i++) {
        const overlap = this.parts.find(part => this.intersects(part, result, feet, radius, height));
        if (!overlap) return result;
        const { normal, distance } = nearest(this.shape(overlap, feet), result);
        result = this.limit(add(result, normal, radius - distance + skin));
      }
      // Two neighboring surfaces can push in opposite directions. Search from the original point.
      for (let distance = 0.08; distance <= 3; distance += 0.08) {
        for (let i = 0; i < 16; i++) {
          const angle = i * Math.PI / 8;
          const candidate = this.limit(add(point, [Math.cos(angle), Math.sin(angle)], distance));
          if (this.clear(candidate, feet, radius, height)) return candidate;
        }
      }
      return point;
    }

    slide(start, delta, feet, radius = rules.radius, height = rules.height) {
      let point = this.resolve(start, feet, radius, height);
      let remaining = sub(this.limit(add(point, delta, 1)), point);
      for (let i = 0; i < 5 && length(remaining) > epsilon; i++) {
        const hit = this.cast(point, remaining, feet, radius, height);
        if (!hit) return this.limit(add(point, remaining, 1));
        point = this.limit(add(point, remaining, Math.max(0, hit.time - skin / length(remaining))));
        remaining = remaining.map(n => n * (1 - hit.time));
        // Remove only the velocity into a wall; preserve the tangential motion.
        remaining = add(remaining, hit.normal, -Math.min(0, dot(remaining, hit.normal)));
      }
      return point;
    }

    support(point, ceiling) {
      let height = 0, part = null;
      for (const shape of this.parts) {
        const profiles = shape.profiles;
        if (shape.bottom > ceiling || !near(profiles[0], point, point, rules.radius)) continue;
        const overlaps = poly => nearest(poly, point).distance <= rules.radius + epsilon;
        if (!overlaps(profiles[0])) continue;
        let low = 0, high = profiles.length;
        while (high - low > 1) {
          const mid = (low + high) >> 1;
          if (overlaps(profiles[mid])) low = mid;
          else high = mid;
        }
        const top = shape.bottom + (shape.top - shape.bottom) * (low + 1) / profiles.length;
        if (top > height && top <= ceiling + skin) {
          height = top;
          part = shape;
        }
      }
      return { height, part };
    }

    nearObstacle(block, point, radius) {
      return this.parts.some(part => part.block === block && near(part.profiles[0], point, point, radius) &&
        nearest(part.profiles[0], point).distance <= radius);
    }
  }

  Object.assign(Warloop, { TerrainCollision, TerrainSpellCollision, stoneFaces, fenceParts, castleParts });
})();
