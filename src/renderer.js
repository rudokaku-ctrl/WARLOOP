(() => {
  'use strict';

  const { V, rotate } = Warloop;
  const hex = color => [0, 1, 2].map(i => parseInt(color.slice(i * 2, i * 2 + 2), 16) / 255);

  class Mesh {
    data = [];

    triangle(a, b, c, color) {
      const normal = V.unit(V.cross(V.sub(b, a), V.sub(c, a)));
      for (const vertex of [a, b, c]) this.data.push(...vertex, ...normal, ...color);
    }

    quad(a, b, c, d, color) {
      this.triangle(a, b, c, color);
      this.triangle(a, c, d, color);
    }

    box(center, [w, h, d], color, yaw = 0) {
      const corners = [
        [-w,-h,-d], [w,-h,-d], [w,h,-d], [-w,h,-d],
        [-w,-h,d], [w,-h,d], [w,h,d], [-w,h,d],
      ].map(point => V.add(center, rotate(V.scale(point, 0.5), yaw)));
      for (const indices of [[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[3,7,6,2],[0,1,5,4]]) {
        this.quad(...indices.map(i => corners[i]), color);
      }
    }

    beam(a, b, radius, color, sides = 8, topRadius = radius, aspect = 1) {
      const up = V.unit(V.sub(b, a));
      const tangent = V.unit(V.cross(up, Math.abs(up[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0]));
      const bitangent = V.cross(tangent, up);
      const point = (center, size, theta) => V.add(center,
        V.add(V.scale(tangent, size * Math.cos(theta)), V.scale(bitangent, size * aspect * Math.sin(theta))));
      for (let i = 0; i < sides; i++) {
        const t0 = i / sides * 2 * Math.PI, t1 = (i + 1) / sides * 2 * Math.PI;
        const p = point(a, radius, t0), q = point(a, radius, t1);
        const r = point(b, topRadius, t0), s = point(b, topRadius, t1);
        this.quad(p, r, s, q, color);
        if (radius) this.triangle(a, p, q, color);
        if (topRadius) this.triangle(b, s, r, color);
      }
    }

    stone(center, [width, height, depth], color, seed = 1) {
      const points = Array.from({ length: 8 }, (_, i) => {
        const a = i / 8 * Math.PI * 2;
        const r = 0.86 + 0.14 * Math.cos(i * 26.3 + seed);
        return [Math.cos(a) * width * r / 2, 0, Math.sin(a) * depth * r / 2];
      });
      const at = (point, scale, y) => V.add(center, [point[0] * scale, y, point[2] * scale]);
      for (let i = 0; i < points.length; i++) {
        const p = points[i], q = points[(i + 1) % points.length];
        const pa = at(p, 0.73, 0), qa = at(q, 0.73, 0);
        const pb = at(p, 1, height * 0.56), qb = at(q, 1, height * 0.56);
        const pc = at(p, 0.62, height * (0.86 + 0.12 * Math.sin(seed + i * 9))), qc =
          at(q, 0.62, height * (0.86 + 0.12 * Math.sin(seed + (i + 1) % points.length * 9)));
        this.quad(pa, pb, qb, qa, color);
        this.triangle(pb, pc, qb, color);
        this.triangle(pc, qc, qb, color);
        this.triangle(pc, V.add(center, [0, height, 0]), qc, color);
      }
    }

    append(mesh, position, yaw = 0, scale = 1) {
      const c = Math.cos(yaw), s = Math.sin(yaw), source = mesh.data;
      for (let i = 0; i < source.length; i += 9) {
        const x = source[i], z = source[i + 2], nx = source[i + 3], nz = source[i + 5];
        this.data.push(position[0] + scale * (x * c - z * s), position[1] + scale * source[i + 1],
          position[2] + scale * (x * s + z * c), nx * c - nz * s, source[i + 4], nx * s + nz * c,
          source[i + 6], source[i + 7], source[i + 8]);
      }
    }
  }

  const vertexSource = `
    attribute vec3 a_position, a_normal, a_color;
    uniform mat4 u_vp;
    uniform vec3 u_eye;
    varying vec3 v_color, v_position;
    varying float v_depth;
    void main() {
      vec3 light = normalize(vec3(-0.62, 0.93, 0.26));
      float sun = max(0.0, dot(a_normal, light));
      float sky = a_normal.y * 0.5 + 0.5;
      v_color = a_color * (vec3(0.67, 0.73, 0.77) + sun * vec3(0.42,0.38,0.28) + sky * 0.12);
      v_position = a_position;
      v_depth = length(a_position - u_eye);
      gl_Position = u_vp * vec4(a_position, 1.0);
    }`;
  const fragmentSource = `
    precision mediump float;
    varying vec3 v_color, v_position;
    varying float v_depth;
    uniform float u_atmosphere;
    void main() {
      vec2 uv = floor(v_position.xz * 11.0 + v_position.yy * 13.0);
      float grain = fract(sin(dot(mod(uv, 313.0), vec2(27.19, 17.47))) * 419.1);
      float fog = smoothstep(21.0, 105.0, v_depth) * u_atmosphere;
      vec3 lit = v_color * (0.97 + grain * 0.06);
      gl_FragColor = vec4(mix(lit, vec3(0.70, 0.77, 0.72), fog), 1.0);
    }`;
  const skyVertex = `
    attribute vec2 a_screen;
    varying vec2 v_uv;
    void main() {
      v_uv = a_screen;
      gl_Position = vec4(a_screen, 0.9999, 1.0);
    }`;
  const skyFragment = `
    precision mediump float;
    varying vec2 v_uv;
    uniform float u_yaw, u_pitch, u_aspect;
    void main() {
      float height = v_uv.y * 0.5 + u_pitch + 0.07;
      vec3 color = mix(vec3(0.79,0.82,0.73), vec3(0.32,0.49,0.58), smoothstep(-0.08,0.80,height));
      float x = u_yaw + v_uv.x * 0.62 * u_aspect;
      float bands = sin(11.0 * height + sin(x * 3.0) * 1.3) + sin(21.0 * height + sin(x * 7.0)) * 0.4;
      float wisps = smoothstep(0.80,1.18,bands) * smoothstep(-0.03,0.35,height);
      color += wisps * vec3(0.09,0.085,0.055);
      float sundist = length(vec2(sin(x + 0.62), height - 0.34));
      float glow = (1.0 - smoothstep(0.00,0.35,sundist)) * step(0.0,cos(x + 0.62));
      color = mix(color, vec3(1.0,0.89,0.66), glow * 0.35);
      color += vec3(0.21,0.18,0.11) * (1.0 - smoothstep(0.045,0.057,sundist)) * step(0.0,cos(x + 0.62));
      gl_FragColor = vec4(color,1.0);
    }`;
  const slashVertex = `
    attribute vec3 a_position;
    attribute vec4 a_rgba;
    uniform mat4 u_vp;
    varying vec4 v_rgba;
    void main() {
      v_rgba = a_rgba;
      gl_Position = u_vp * vec4(a_position, 1.0);
    }`;
  const slashFragment = `
    precision mediump float;
    varying vec4 v_rgba;
    void main() {
      gl_FragColor = v_rgba;
    }`;

  function program(gl, vertex, fragment) {
    function compile(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      return shader;
    }
    const handle = gl.createProgram();
    gl.attachShader(handle, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(handle, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(handle));
    return handle;
  }

  function view(eye, direction) {
    const back = V.scale(direction, -1);
    const right = V.unit(V.cross([0, 1, 0], back));
    const up = V.cross(back, right);
    return [right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0,
      -V.dot(right, eye), -V.dot(up, eye), -V.dot(back, eye), 1];
  }

  function projection(aspect) {
    const near = 0.055, far = 145, f = 1 / Math.tan(58 * Math.PI / 360);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1,
      0, 0, (2 * far * near) / (near - far), 0];
  }

  function multiply(a, b) {
    return new Float32Array(Array.from({ length: 16 }, (_, i) => {
      const row = i % 4, col = i - row;
      return a[row] * b[col] + a[row + 4] * b[col + 1] + a[row + 8] * b[col + 2] + a[row + 12] * b[col + 3];
    }));
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' });
      if (!gl) throw Error('WebGLを利用できません');
      this.gl = gl;
      this.geometry = program(gl, vertexSource, fragmentSource);
      this.sky = program(gl, skyVertex, skyFragment);
      this.slashProgram = program(gl, slashVertex, slashFragment);
      this.slashAttributes = ['a_position', 'a_rgba'].map(name => gl.getAttribLocation(this.slashProgram, name));
      this.slashTransform = gl.getUniformLocation(this.slashProgram, 'u_vp');
      this.slashBuffer = gl.createBuffer();
      this.slashData = new Float32Array(8192);
      this.slashSize = 0;
      this.attributes = ['a_position', 'a_normal', 'a_color'].map(name => gl.getAttribLocation(this.geometry, name));
      this.uniforms = Object.fromEntries(['u_vp', 'u_eye', 'u_atmosphere'].map(name =>
        [name, gl.getUniformLocation(this.geometry, name)]));
      this.skyAttribute = gl.getAttribLocation(this.sky, 'a_screen');
      this.skyUniforms = ['u_yaw', 'u_pitch', 'u_aspect'].map(name => gl.getUniformLocation(this.sky, name));
      this.skyBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
      this.dynamic = gl.createBuffer();
      this.static = gl.createBuffer();
      this.dynamicData = new Float32Array(16384);
      this.dynamicSize = 0;
      this.lines = gl.createBuffer();
      this.linesSize = 0;
    }

    setField(mesh) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.static);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.data), gl.STATIC_DRAW);
      this.staticCount = mesh.data.length / 9;
    }

    render(eye, yaw, pitch, mesh, lines, slashes) {
      const { canvas, gl } = this;
      const density = Math.min(window.devicePixelRatio || 1, 1.5, 1600 / Math.max(1, canvas.clientWidth));
      const width = Math.max(1, Math.round(canvas.clientWidth * density));
      const height = Math.max(1, Math.round(canvas.clientHeight * density));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const aspect = width / height;
      const direction = rotate([0, Math.sin(pitch), -Math.cos(pitch)], yaw);
      this.vp = multiply(projection(aspect), view(eye, direction));
      gl.viewport(0, 0, width, height);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.sky);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuffer);
      gl.enableVertexAttribArray(this.skyAttribute);
      gl.vertexAttribPointer(this.skyAttribute, 2, gl.FLOAT, false, 0, 0);
      this.skyUniforms.forEach((location, index) => gl.uniform1f(location, [yaw, pitch, aspect][index]));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(this.skyAttribute);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(this.geometry);
      gl.uniformMatrix4fv(this.uniforms.u_vp, false, this.vp);
      gl.uniform3fv(this.uniforms.u_eye, eye);
      gl.uniform1f(this.uniforms.u_atmosphere, 1);
      this.bind(this.static);
      gl.drawArrays(gl.TRIANGLES, 0, this.staticCount);
      if (mesh.data.length > this.dynamicData.length) this.dynamicData = new Float32Array(mesh.data.length * 2);
      this.dynamicData.set(mesh.data);
      this.bind(this.dynamic);
      if (this.dynamicSize < this.dynamicData.byteLength) {
        this.dynamicSize = this.dynamicData.byteLength;
        gl.bufferData(gl.ARRAY_BUFFER, this.dynamicSize, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dynamicData.subarray(0, mesh.data.length));
      gl.drawArrays(gl.TRIANGLES, 0, mesh.data.length / 9);
      if (slashes.length) {
        this.drawSlashes(slashes);
        gl.useProgram(this.geometry);
      }
      if (lines.length) {
        gl.disable(gl.DEPTH_TEST);
        this.bind(this.lines);
        if (this.linesSize < lines.length * 4) {
          this.linesSize = lines.length * 8;
          gl.bufferData(gl.ARRAY_BUFFER, this.linesSize, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(lines));
        gl.drawArrays(gl.LINES, 0, lines.length / 9);
      }
      for (const index of this.attributes) gl.disableVertexAttribArray(index);
    }

    drawSlashes(vertices) {
      const gl = this.gl;
      for (const index of this.attributes) gl.disableVertexAttribArray(index);
      if (vertices.length > this.slashData.length) this.slashData = new Float32Array(vertices.length * 2);
      this.slashData.set(vertices);
      gl.useProgram(this.slashProgram);
      gl.uniformMatrix4fv(this.slashTransform, false, this.vp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.slashBuffer);
      if (this.slashSize < this.slashData.byteLength) {
        this.slashSize = this.slashData.byteLength;
        gl.bufferData(gl.ARRAY_BUFFER, this.slashSize, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.slashData.subarray(0, vertices.length));
      const [position, color] = this.slashAttributes;
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(color);
      gl.vertexAttribPointer(color, 4, gl.FLOAT, false, 28, 12);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 7);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disableVertexAttribArray(position);
      gl.disableVertexAttribArray(color);
    }

    bind(buffer) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      this.attributes.forEach((index, offset) => {
        gl.enableVertexAttribArray(index);
        gl.vertexAttribPointer(index, 3, gl.FLOAT, false, 36, offset * 12);
      });
    }

    project(point) {
      const m = this.vp;
      const [x, y, z] = point;
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w < 0.055) return null;
      return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * 0.5 * this.canvas.clientWidth,
        (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 0.5 * this.canvas.clientHeight];
    }
  }

  Object.assign(Warloop, { Mesh, Renderer, hex });
})();
