(() => {
  'use strict';

  const { clamp, rules } = Warloop;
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
    return [
      ...[-0.45, 0, 0.45].map(f => ({ x: x + w * f, z, width: 0.13, depth: 0.15, bottom: 0, top: h })),
      { x, z, width: w, depth: 0.11, bottom: h - 0.16, top: h - 0.04 },
      { x, z, width: w, depth: 0.11, bottom: h - 0.38, top: h - 0.28 },
    ];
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
    constructor(terrain) {
      this.parts = terrain.flatMap(block => {
        const parts = block.kind === 'fence' ? fenceParts(block) : [{ ...block, bottom: 0, top: block.height }];
        return parts.map(part => collider(block, part));
      });
    }

    shape(part, feet) {
      return part.profiles[clamp(Math.floor((feet + skin) / part.top * part.profiles.length), 0, part.profiles.length - 1)];
    }

    intersects(part, point, feet, radius = rules.radius, height = rules.height) {
      if (part.top <= feet + skin || part.bottom >= feet + height - skin) return false;
      const poly = this.shape(part, feet);
      return near(poly, point, point, radius) && nearest(poly, point).distance < radius - epsilon;
    }

    clear(point, feet, radius, height) {
      return !this.parts.some(part => this.intersects(part, point, feet, radius, height));
    }

    cast(point, delta, feet) {
      if (length(delta) <= epsilon) return null;
      const end = add(point, delta, 1);
      let best = null;
      for (const part of this.parts) {
        if (part.top <= feet + skin || part.bottom >= feet + rules.height - skin) continue;
        const poly = this.shape(part, feet);
        if (!near(poly, point, end, rules.radius)) continue;
        const hit = castCircle(poly, point, delta, rules.radius);
        if (hit && (!best || hit.time < best.time)) best = { ...hit, part };
      }
      return best;
    }

    limit(point) {
      return point.map(n => clamp(n, -rules.fieldLimit, rules.fieldLimit));
    }

    resolve(point, feet) {
      let result = point;
      for (let i = 0; i < 8; i++) {
        const overlap = this.parts.find(part => this.intersects(part, result, feet));
        if (!overlap) return result;
        const { normal, distance } = nearest(this.shape(overlap, feet), result);
        result = this.limit(add(result, normal, rules.radius - distance + skin));
      }
      // Two neighboring surfaces can push in opposite directions. Search from the original point.
      for (let distance = 0.08; distance <= 3; distance += 0.08) {
        for (let i = 0; i < 16; i++) {
          const angle = i * Math.PI / 8;
          const candidate = this.limit(add(point, [Math.cos(angle), Math.sin(angle)], distance));
          if (this.clear(candidate, feet)) return candidate;
        }
      }
      return point;
    }

    slide(start, delta, feet) {
      let point = this.resolve(start, feet);
      let remaining = sub(this.limit(add(point, delta, 1)), point);
      for (let i = 0; i < 5 && length(remaining) > epsilon; i++) {
        const hit = this.cast(point, remaining, feet);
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
        const top = shape.top * (low + 1) / profiles.length;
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

  Object.assign(Warloop, { TerrainCollision, stoneFaces, fenceParts });
})();
