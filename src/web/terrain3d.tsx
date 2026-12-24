import { raw } from 'hono/html';
import type { FC } from 'hono/jsx';

const STYLES_3D = `
  :root {
    --bg: #020403;
    --panel: rgba(4, 10, 7, 0.82);
    --halation: #144D2C;
    --accent: #43F58C;
    --text: #E6F2EB;
    --muted: #8aa395;
    --mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --display: 'Chakra Petch', ui-monospace, monospace;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--bg);
    color: var(--text);
    font-family: var(--mono);
  }
  #gl-canvas {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
  }
  #gl-canvas:active { cursor: grabbing; }
  #label-canvas {
    position: fixed;
    inset: 0;
    pointer-events: none;
  }
  .hud-top {
    position: fixed;
    top: 12px;
    left: 12px;
    right: 12px;
    z-index: 10;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    pointer-events: none;
  }
  .hud-panel {
    pointer-events: auto;
    background: var(--panel);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border: 1px solid rgba(67, 245, 140, 0.24);
    border-radius: 8px;
    padding: 8px 12px;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55);
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
    display: inline-block;
  }
  .title {
    font-family: var(--display);
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--accent);
    text-shadow: 0 0 12px rgba(67, 245, 140, 0.4);
  }
  .sub { font-size: 11px; color: var(--muted); }
  .kpis {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-left: 12px;
    border-left: 1px solid rgba(20, 77, 44, 0.7);
    text-align: center;
  }
  .kpi-lbl { font-size: 9px; text-transform: uppercase; color: var(--muted); }
  .kpi-val { font-size: 12px; font-weight: 700; }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 11px;
  }
  .btn {
    background: transparent;
    color: var(--muted);
    border: 1px solid var(--halation);
    border-radius: 5px;
    padding: 4px 8px;
    font-family: var(--mono);
    font-size: 11px;
    cursor: pointer;
    text-decoration: none;
  }
  .btn:hover { color: var(--accent); border-color: var(--accent); }
  .btn.active {
    background: var(--accent);
    color: #001408;
    border-color: var(--accent);
    font-weight: 700;
  }
  .slider-lbl {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
    padding-left: 4px;
  }
  input[type="range"] {
    width: 84px;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .hud-bottom {
    position: fixed;
    bottom: 12px;
    left: 12px;
    z-index: 10;
    max-width: 390px;
    font-size: 11px;
  }
  .ramp-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
  }
  .ramp {
    flex: 1;
    height: 7px;
    border-radius: 99px;
    background: linear-gradient(90deg, #062816 0%, #43F58C 19%, #f5b841 20%, #f5b841 49%, #ff4d4f 50%, #ff4d4f 85%, #ffffff 100%);
  }
  .legend-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 12px;
    font-size: 10px;
    color: var(--muted);
    margin-bottom: 5px;
  }
  .lg-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .lg-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    display: inline-block;
  }
  body.embedded .hud-top { top: 8px; left: 8px; right: 8px; }
  body.embedded .hud-bottom { bottom: 8px; left: 8px; max-width: 390px; }
  body.embedded .hide-embed { display: none !important; }
`;

const SCRIPT_3D = `
  (function () {
    const glCanvas = document.getElementById('gl-canvas');
    const labelCanvas = document.getElementById('label-canvas');
    const lctx = labelCanvas.getContext('2d');
    const gl = glCanvas.getContext('webgl2', { antialias: true, alpha: false });

    if (!gl) {
      document.body.innerHTML = '<div style="padding:32px;color:#ff4d4f;">WebGL2 requis pour le rendu 3D GPU.</div>';
      return;
    }

    const terrainVS = \`#version 300 es
      precision highp float;
      in vec2 aPos;
      uniform mat4 uViewProj;
      uniform float uTime;
      uniform float uDecay;
      uniform int uPeakCount;
      uniform vec4 uPeaks[48];

      out float vHeight;
      out vec3 vWorldPos;
      out vec3 vNormal;

      float evalField(vec2 p) {
        float h = 0.0;
        for (int i = 0; i < 48; i++) {
          if (i >= uPeakCount) break;
          vec2 d = p - uPeaks[i].xy;
          float r2 = dot(d, d);
          float pulse = 1.0 + 0.03 * sin(uTime * 2.2 + float(i) * 1.3);
          float val = uPeaks[i].z * uDecay * pulse * exp(-r2 * uPeaks[i].w);
          h = max(h, val);
        }
        h += 0.02 * sin(p.x * 2.4 + uTime * 0.7) * cos(p.y * 2.4 - uTime * 0.5);
        return max(0.0, h);
      }

      void main() {
        float h = evalField(aPos);
        float eps = 0.08;
        float hx = evalField(aPos + vec2(eps, 0.0));
        float hz = evalField(aPos + vec2(0.0, eps));
        vHeight = h;
        vNormal = normalize(vec3(h - hx, eps, h - hz));
        vWorldPos = vec3(aPos.x, h, aPos.y);
        gl_Position = uViewProj * vec4(vWorldPos, 1.0);
      }
    \`;

    const terrainFS = \`#version 300 es
      precision highp float;
      in float vHeight;
      in vec3 vWorldPos;
      in vec3 vNormal;
      out vec4 fragColor;

      vec3 heatRamp(float t) {
        vec3 cFloor = vec3(0.015, 0.055, 0.035);  // 0: flat dark floor
        vec3 cHal   = vec3(0.078, 0.302, 0.172);  // #144D2C halation
        vec3 cClear = vec3(0.263, 0.961, 0.549);  // #43F58C Clear (0-19)
        vec3 cCaut  = vec3(0.961, 0.722, 0.255);  // #f5b841 Caution (20-49)
        vec3 cAvoid = vec3(1.000, 0.302, 0.310);  // #ff4d4f Avoid (50+)
        vec3 cCrit  = vec3(1.000, 0.940, 0.900);  // hot core (85-100)
        if (t < 0.06) return mix(cFloor, cHal, t / 0.06);
        if (t < 0.19) return mix(cHal, cClear, (t - 0.06) / 0.13);
        if (t < 0.24) return mix(cClear, cCaut, (t - 0.19) / 0.05);
        if (t < 0.48) return cCaut;
        if (t < 0.54) return mix(cCaut, cAvoid, (t - 0.48) / 0.06);
        if (t < 0.85) return cAvoid;
        return mix(cAvoid, cCrit, clamp((t - 0.85) / 0.15, 0.0, 1.0));
      }

      void main() {
        float t = clamp(vHeight / 2.6, 0.0, 1.0);
        vec3 baseCol = heatRamp(t);
        vec3 lightDir = normalize(vec3(0.5, 0.9, 0.4));
        float diff = max(dot(normalize(vNormal), lightDir), 0.20);
        vec3 col = baseCol * (0.45 + 0.75 * diff);

        float contourFreq = 7.0;
        float cFrac = abs(fract(vHeight * contourFreq - 0.5) - 0.5) / max(0.001, fwidth(vHeight * contourFreq));
        float contourLine = 1.0 - smoothstep(0.0, 1.35, cFrac);
        col += baseCol * contourLine * (0.35 + 0.80 * t);

        vec2 fw = max(fwidth(vWorldPos.xz), vec2(0.001));
        vec2 g = abs(fract(vWorldPos.xz - 0.5) - 0.5) / fw;
        float gridLine = 1.0 - min(min(g.x, g.y), 1.0);
        col += vec3(0.263, 0.961, 0.549) * gridLine * 0.16 * (1.0 - t * 0.6);

        float dist = length(vWorldPos.xz);
        float fog = smoothstep(4.2, 6.4, dist);
        col = mix(col, vec3(0.008, 0.016, 0.012), fog);
        fragColor = vec4(col, 1.0);
      }
    \`;

    const particleVS = \`#version 300 es
      precision highp float;
      in vec4 aSeed;
      uniform mat4 uViewProj;
      uniform float uTime;
      uniform float uDecay;
      out float vAlpha;
      out float vHeat;

      void main() {
        float life = fract(aSeed.z + uTime * 0.18);
        float h = (0.25 + life * 2.1) * max(0.15, aSeed.w) * uDecay;
        float swirl = uTime * 1.4 + aSeed.z * 6.2831;
        vec2 offset = vec2(cos(swirl), sin(swirl)) * (0.10 + life * 0.30);
        vec3 pos = vec3(aSeed.x + offset.x, h, aSeed.y + offset.y);
        vAlpha = sin(life * 3.14159) * clamp(uDecay * 1.3, 0.0, 1.0) * step(0.02, aSeed.w);
        vHeat = aSeed.w * uDecay;
        gl_Position = uViewProj * vec4(pos, 1.0);
        gl_PointSize = mix(2.2, 5.5, clamp(aSeed.w, 0.0, 1.0)) * (1.0 - life * 0.40);
      }
    \`;

    const particleFS = \`#version 300 es
      precision highp float;
      in float vAlpha;
      in float vHeat;
      out vec4 fragColor;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.0, d);
        vec3 col = vHeat >= 0.50
          ? vec3(1.0, 0.302, 0.310)
          : (vHeat >= 0.20 ? vec3(0.961, 0.722, 0.255) : vec3(0.263, 0.961, 0.549));
        fragColor = vec4(col, glow * vAlpha * 0.85);
      }
    \`;

    function compileShader(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }

    function createProgram(vs, fs) {
      const p = gl.createProgram();
      gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    }

    const terrainProg = createProgram(terrainVS, terrainFS);
    const particleProg = createProgram(particleVS, particleFS);

    const GRID = 96;
    const EXTENT = 5.6;
    const verts = [];
    const indices = [];
    for (let z = 0; z <= GRID; z++) {
      for (let x = 0; x <= GRID; x++) {
        verts.push((x / GRID - 0.5) * 2.0 * EXTENT, (z / GRID - 0.5) * 2.0 * EXTENT);
      }
    }
    for (let z = 0; z < GRID; z++) {
      for (let x = 0; x < GRID; x++) {
        const i = z * (GRID + 1) + x;
        indices.push(i, i + GRID + 1, i + 1, i + 1, i + GRID + 1, i + GRID + 2);
      }
    }

    const terrainVao = gl.createVertexArray();
    gl.bindVertexArray(terrainVao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const aPosLoc = gl.getAttribLocation(terrainProg, 'aPos');
    gl.enableVertexAttribArray(aPosLoc);
    gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);

    const PARTICLE_COUNT = 260;
    const particleVao = gl.createVertexArray();
    gl.bindVertexArray(particleVao);
    const pbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pbo);
    const aSeedLoc = gl.getAttribLocation(particleProg, 'aSeed');
    gl.enableVertexAttribArray(aSeedLoc);
    gl.vertexAttribPointer(aSeedLoc, 4, gl.FLOAT, false, 0, 0);

    function mat4Perspective(fovRad, aspect, near, far) {
      const f = 1.0 / Math.tan(fovRad / 2);
      const nf = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    }

    function mat4LookAt(eye, target, up) {
      const zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
      const zl = Math.hypot(zx, zy, zz) || 1;
      const z0 = zx / zl, z1 = zy / zl, z2 = zz / zl;
      const xx = up[1] * z2 - up[2] * z1, xy = up[2] * z0 - up[0] * z2, xz = up[0] * z1 - up[1] * z0;
      const xl = Math.hypot(xx, xy, xz) || 1;
      const x0 = xx / xl, x1 = xy / xl, x2 = xz / xl;
      const y0 = z1 * x2 - z2 * x1, y1 = z2 * x0 - z0 * x2, y2 = z0 * x1 - z1 * x0;
      return new Float32Array([
        x0, y0, z0, 0, x1, y1, z1, 0, x2, y2, z2, 0,
        -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]),
        -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]),
        -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]), 1
      ]);
    }

    function mat4Mul(a, b) {
      const out = new Float32Array(16);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          out[j * 4 + i] =
            a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3];
        }
      }
      return out;
    }

    function projectPoint(vp, x, y, z, w, h) {
      const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
      const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
      const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (cw <= 0.1) return null;
      return { sx: (cx / cw * 0.5 + 0.5) * w, sy: (1.0 - (cy / cw * 0.5 + 0.5)) * h };
    }

    function hashUnit(str) {
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return ((h >>> 0) % 10000) / 10000;
    }

    function mapItemsToPeaks(items) {
      const quadrants = {
        mcp: { sx: -1, sz: -1 },
        x402: { sx: 1, sz: -1 },
        checkout: { sx: 1, sz: 1 },
        ai_api: { sx: -1, sz: 1 }
      };
      return items
        .filter((it) => it.friction_score > 0)
        .slice(0, 48)
        .map((it) => {
          const q = quadrants[it.category] || { sx: 1, sz: 1 };
          const key = it.shared_domain_group ? it.shared_domain_group + ':' + it.endpoint_id : it.endpoint_id;
          const rx = 0.55 + hashUnit(key + ':x') * 3.25;
          const rz = 0.55 + hashUnit(key + ':z') * 3.25;
          const statusTag = it.last_http_status ? 'HTTP ' + it.last_http_status : (it.last_failure_type || 'err');
          const proof = (it.last_snippet || '').replace(/\s+/g, ' ').slice(0, 115);
          return {
            name: it.name,
            url: it.url,
            cat: it.category,
            statusTag,
            proof,
            x: q.sx * rx,
            z: q.sz * rz,
            score: it.friction_score,
            sigma: it.shared_domain_group ? 0.58 : 0.50
          };
        });
    }

    const isEmbedded = new URLSearchParams(window.location.search).get('embed') === '1';
    if (isEmbedded) document.body.classList.add('embedded');

    const MAX_HEIGHT = 2.6;
    const DEFAULT_RADIUS = isEmbedded ? 10.6 : 11.2;

    let allPeaks = [];
    let activePeaks = [];
    let projectedLabels = [];
    let totalEndpoints = 0;
    let activeCat = 'all';
    let labelMode = 'auto';
    let showAnts = true;
    let decayHours = 0;
    let autoOrbit = true;
    let yaw = 0.65, pitch = 0.56, radius = DEFAULT_RADIUS;
    let dragging = false, lastX = 0, lastY = 0;

    // --- Autonomous Scout Ant Swarm (stigmergic agents dodging friction peaks) ---
    const ANT_COUNT = 22;
    const ants = Array.from({ length: ANT_COUNT }, (_, i) => {
      const angle = (i / ANT_COUNT) * Math.PI * 2 + Math.random() * 0.4;
      const r = 1.4 + Math.random() * 3.4;
      return {
        x: Math.cos(angle) * r,
        z: Math.sin(angle) * r,
        heading: angle + Math.PI * 0.5,
        speed: 0.018 + Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        alert: 0,
        trail: []
      };
    });

    function sampleFieldCpu(x, z, decay, t) {
      let h = 0;
      let gx = 0;
      let gz = 0;
      const count = Math.min(48, activePeaks.length);
      for (let i = 0; i < count; i++) {
        const p = activePeaks[i];
        const dx = x - p.x;
        const dz = z - p.z;
        const r2 = dx * dx + dz * dz;
        const inv = 1.0 / (2.0 * p.sigma * p.sigma);
        const amp = Math.min(MAX_HEIGHT, (p.score / 100.0) * MAX_HEIGHT) * decay;
        const e = amp * Math.exp(-r2 * inv);
        if (e > h) {
          h = e;
          gx = -2.0 * dx * inv * e;
          gz = -2.0 * dz * inv * e;
        }
      }
      h += 0.02 * Math.sin(x * 2.4 + t * 0.7) * Math.cos(z * 2.4 - t * 0.5);
      return { h: Math.max(0, h), gx, gz };
    }

    function updateAndDrawAnts(vp, w, h, decay, t) {
      if (!showAnts) return;
      for (const ant of ants) {
        const field = sampleFieldCpu(ant.x, ant.z, decay, t);
        const gradMag = Math.hypot(field.gx, field.gz);

        // Repulsive stigmergic steering: ants steer away from friction peaks (>= ~12/100)
        if (field.h > 0.30 && gradMag > 0.04) {
          const fleeAngle = Math.atan2(-field.gz, -field.gx);
          let diff = fleeAngle - ant.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          ant.heading += diff * 0.16;
          ant.alert = Math.min(1, ant.alert + 0.18);
        } else {
          ant.heading += (Math.sin(t * 1.3 + ant.phase) * 0.035);
          ant.alert = Math.max(0, ant.alert - 0.04);
        }

        // Soft arena boundary pull back toward center
        const distCenter = Math.hypot(ant.x, ant.z);
        if (distCenter > 4.6) {
          const homeAngle = Math.atan2(-ant.z, -ant.x);
          let diff = homeAngle - ant.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          ant.heading += diff * 0.14;
        }

        const step = ant.speed * (1 + ant.alert * 0.65);
        ant.x += Math.cos(ant.heading) * step;
        ant.z += Math.sin(ant.heading) * step;

        const posH = sampleFieldCpu(ant.x, ant.z, decay, t).h + 0.05;
        ant.trail.push({ x: ant.x, y: posH, z: ant.z });
        if (ant.trail.length > 18) ant.trail.shift();

        // Draw luminous pheromone trail behind each ant
        if (ant.trail.length > 2) {
          lctx.beginPath();
          let started = false;
          for (let i = 0; i < ant.trail.length; i++) {
            const tp = ant.trail[i];
            const sp = projectPoint(vp, tp.x, tp.y, tp.z, w, h);
            if (!sp) continue;
            if (!started) { lctx.moveTo(sp.sx, sp.sy); started = true; }
            else lctx.lineTo(sp.sx, sp.sy);
          }
          lctx.strokeStyle = ant.alert > 0.35
            ? 'rgba(245, 184, 65, 0.42)'
            : 'rgba(67, 245, 140, 0.32)';
          lctx.lineWidth = 1.4;
          lctx.stroke();
        }

        // Project ant head & tail for 2D orientation on screen
        const pNow = projectPoint(vp, ant.x, posH, ant.z, w, h);
        const pFwd = projectPoint(
          vp,
          ant.x + Math.cos(ant.heading) * 0.18,
          posH,
          ant.z + Math.sin(ant.heading) * 0.18,
          w,
          h
        );
        if (!pNow || !pFwd) continue;
        if (pNow.sx < -20 || pNow.sx > w + 20 || pNow.sy < -20 || pNow.sy > h + 20) continue;

        const screenAngle = Math.atan2(pFwd.sy - pNow.sy, pFwd.sx - pNow.sx);
        const legSwing = Math.sin(t * 16 + ant.phase) * 1.8;
        const bodyCol = ant.alert > 0.35 ? '#f5b841' : '#43F58C';

        lctx.save();
        lctx.translate(pNow.sx, pNow.sy);
        lctx.rotate(screenAngle);

        // Glow halo
        lctx.shadowColor = bodyCol;
        lctx.shadowBlur = ant.alert > 0.35 ? 10 : 7;

        // 3 pairs of animated legs
        lctx.strokeStyle = bodyCol;
        lctx.lineWidth = 1;
        for (let k = -1; k <= 1; k++) {
          const lx = k * 2.6;
          const sw = k % 2 === 0 ? legSwing : -legSwing;
          lctx.beginPath();
          lctx.moveTo(lx, 0);
          lctx.lineTo(lx + sw * 0.6, -5.2);
          lctx.moveTo(lx, 0);
          lctx.lineTo(lx - sw * 0.6, 5.2);
          lctx.stroke();
        }

        // Abdomen, thorax, head (stylized glowing cyber-ant)
        lctx.fillStyle = bodyCol;
        lctx.beginPath();
        lctx.ellipse(-4.4, 0, 2.7, 1.9, 0, 0, Math.PI * 2); // abdomen
        lctx.ellipse(0, 0, 2.0, 1.4, 0, 0, Math.PI * 2);    // thorax
        lctx.ellipse(3.6, 0, 1.8, 1.5, 0, 0, Math.PI * 2);  // head
        lctx.fill();

        // Antennae
        lctx.beginPath();
        lctx.moveTo(4.8, -0.8);
        lctx.lineTo(7.4, -3.2);
        lctx.moveTo(4.8, 0.8);
        lctx.lineTo(7.4, 3.2);
        lctx.stroke();

        lctx.restore();
      }
    }

    function rebuildParticles() {
      const data = new Float32Array(PARTICLE_COUNT * 4);
      if (activePeaks.length > 0) {
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          const p = activePeaks[i % activePeaks.length];
          data[i * 4 + 0] = p.x;
          data[i * 4 + 1] = p.z;
          data[i * 4 + 2] = Math.random();
          data[i * 4 + 3] = Math.min(1.0, p.score / 100.0);
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, pbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    }

    function updateStats() {
      const decay = Math.pow(0.5, decayHours / 12);
      const maxScore = activePeaks.reduce((m, p) => Math.max(m, p.score * decay), 0);
      document.getElementById('kpi-hot').textContent = String(activePeaks.length);
      document.getElementById('kpi-max').textContent = maxScore.toFixed(1);
      document.getElementById('kpi-t').textContent = decayHours + 'h';
      document.getElementById('sub-count').textContent =
        'Live Agent Routing · ' + totalEndpoints + ' endpoints · ' + ANT_COUNT + ' agents';
    }

    function applyFilter() {
      activePeaks = activeCat === 'all' ? allPeaks : allPeaks.filter((p) => p.cat === activeCat);
      rebuildParticles();
      updateStats();
    }

    async function loadLive() {
      try {
        const res = await fetch('/api/index');
        if (!res.ok) return;
        const data = await res.json();
        totalEndpoints = data.count || (data.items ? data.items.length : 0);
        allPeaks = mapItemsToPeaks(data.items || []);
        applyFilter();
      } catch (_) {}
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth, h = window.innerHeight;
      glCanvas.width = Math.floor(w * dpr);
      glCanvas.height = Math.floor(h * dpr);
      labelCanvas.width = Math.floor(w * dpr);
      labelCanvas.height = Math.floor(h * dpr);
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    }

    const uTViewProj = gl.getUniformLocation(terrainProg, 'uViewProj');
    const uTTime = gl.getUniformLocation(terrainProg, 'uTime');
    const uTDecay = gl.getUniformLocation(terrainProg, 'uDecay');
    const uTPeakCount = gl.getUniformLocation(terrainProg, 'uPeakCount');
    const uTPeaks = gl.getUniformLocation(terrainProg, 'uPeaks');
    const uPViewProj = gl.getUniformLocation(particleProg, 'uViewProj');
    const uPTime = gl.getUniformLocation(particleProg, 'uTime');
    const uPDecay = gl.getUniformLocation(particleProg, 'uDecay');

    function render(nowMs) {
      const t = nowMs * 0.001;
      if (autoOrbit && !dragging) yaw += 0.0022;
      const decay = Math.pow(0.5, decayHours / 12);
      const w = window.innerWidth, h = window.innerHeight;

      const eye = [
        Math.cos(yaw) * Math.cos(pitch) * radius,
        Math.sin(pitch) * radius,
        Math.sin(yaw) * Math.cos(pitch) * radius
      ];
      const vp = mat4Mul(
        mat4Perspective(Math.PI / 4, w / Math.max(1, h), 0.1, 80),
        mat4LookAt(eye, [0, 0.35, 0], [0, 1, 0])
      );

      gl.clearColor(0.008, 0.016, 0.012, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      const peakArr = new Float32Array(48 * 4);
      activePeaks.slice(0, 48).forEach((p, i) => {
        peakArr[i * 4 + 0] = p.x;
        peakArr[i * 4 + 1] = p.z;
        peakArr[i * 4 + 2] = Math.min(MAX_HEIGHT, (p.score / 100.0) * MAX_HEIGHT);
        peakArr[i * 4 + 3] = 1.0 / (2.0 * p.sigma * p.sigma);
      });

      gl.useProgram(terrainProg);
      gl.bindVertexArray(terrainVao);
      gl.uniformMatrix4fv(uTViewProj, false, vp);
      gl.uniform1f(uTTime, t);
      gl.uniform1f(uTDecay, decay);
      gl.uniform1i(uTPeakCount, Math.min(48, activePeaks.length));
      gl.uniform4fv(uTPeaks, peakArr);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.useProgram(particleProg);
      gl.bindVertexArray(particleVao);
      gl.uniformMatrix4fv(uPViewProj, false, vp);
      gl.uniform1f(uPTime, t);
      gl.uniform1f(uPDecay, decay);
      gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT);
      gl.depthMask(true);

      lctx.clearRect(0, 0, w, h);
      updateAndDrawAnts(vp, w, h, decay, t);

      projectedLabels = [];
      if (labelMode !== 'off') {
        lctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const placed = [];
        activePeaks.forEach((p) => {
          const peakH = Math.min(MAX_HEIGHT, (p.score / 100.0) * MAX_HEIGHT) * decay + 0.30;
          const pt = projectPoint(vp, p.x, peakH, p.z, w, h);
          if (!pt || pt.sx < 20 || pt.sx > w - 20 || pt.sy < 54 || pt.sy > h - 54) return;
          const scoreNow = p.score * decay;
          const label = p.name + ' [' + p.statusTag + '] · ' + scoreNow.toFixed(1);
          const tw = lctx.measureText(label).width;
          const box = { x1: pt.sx - tw / 2 - 5, y1: pt.sy - 15, x2: pt.sx + tw / 2 + 5, y2: pt.sy + 1 };
          projectedLabels.push({ p, x: pt.sx, y: pt.sy });

          if (labelMode === 'auto') {
            const overlaps = placed.some(
              (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
            );
            if (overlaps) return;
            placed.push(box);
          }

          lctx.fillStyle = 'rgba(2, 6, 4, 0.78)';
          lctx.strokeStyle =
            scoreNow >= 50
              ? 'rgba(255,77,79,0.70)'
              : (scoreNow >= 20 ? 'rgba(245,184,65,0.60)' : 'rgba(67,245,140,0.45)');
          lctx.lineWidth = 1;
          lctx.beginPath();
          lctx.roundRect(box.x1, box.y1, tw + 10, 16, 4);
          lctx.fill();
          lctx.stroke();
          lctx.fillStyle = '#E6F2EB';
          lctx.textAlign = 'center';
          lctx.fillText(label, pt.sx, pt.sy - 4);
        });
      }

      requestAnimationFrame(render);
    }

    const proofEl = document.getElementById('proof-line');
    glCanvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      glCanvas.setPointerCapture(e.pointerId);
    });
    glCanvas.addEventListener('pointermove', (e) => {
      if (dragging) {
        yaw += (e.clientX - lastX) * 0.007;
        pitch = Math.max(0.18, Math.min(1.38, pitch + (e.clientY - lastY) * 0.006));
        lastX = e.clientX;
        lastY = e.clientY;
        return;
      }
      let best = null, bestD = 36;
      for (const item of projectedLabels) {
        const d = Math.hypot(item.x - e.clientX, item.y - e.clientY);
        if (d < bestD) { bestD = d; best = item.p; }
      }
      if (best && proofEl) {
        proofEl.textContent = best.name + ' (' + best.statusTag + '): ' + (best.proof || best.url);
      }
    });
    glCanvas.addEventListener('pointerup', () => { dragging = false; });
    glCanvas.addEventListener('dblclick', () => { yaw = 0.65; pitch = 0.56; radius = DEFAULT_RADIUS; });
    glCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      radius = Math.max(5.5, Math.min(19.0, radius + e.deltaY * 0.008));
    }, { passive: false });

    document.querySelectorAll('.cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCat = btn.getAttribute('data-cat');
        document.querySelectorAll('.cat-btn').forEach((b) => b.classList.toggle('active', b === btn));
        applyFilter();
      });
    });

    document.getElementById('decay-slider').addEventListener('input', (e) => {
      decayHours = Number(e.target.value);
      updateStats();
    });

    const labelsBtn = document.getElementById('labels-btn');
    labelsBtn.addEventListener('click', () => {
      labelMode = labelMode === 'auto' ? 'all' : labelMode === 'all' ? 'off' : 'auto';
      labelsBtn.textContent = 'LABELS: ' + labelMode.toUpperCase();
    });

    const antsBtn = document.getElementById('ants-btn');
    if (antsBtn) {
      antsBtn.addEventListener('click', () => {
        showAnts = !showAnts;
        antsBtn.textContent = 'AGENTS: ' + (showAnts ? 'ON' : 'OFF');
      });
    }

    const orbitBtn = document.getElementById('orbit-btn');
    orbitBtn.addEventListener('click', () => {
      autoOrbit = !autoOrbit;
      orbitBtn.textContent = 'ORBIT: ' + (autoOrbit ? 'ON' : 'OFF');
    });

    window.addEventListener('resize', resize);
    resize();
    loadLive();
    setInterval(loadLive, 60000);
    requestAnimationFrame(render);
  })();
`;

export const PheromoneTerrain3DPage: FC = () => (
  <html lang="fr">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Pheromone-Net — 3D Agent Friction Map</title>
      <link rel="icon" type="image/jpeg" href="/icon.jpg" />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@600;700&family=JetBrains+Mono:wght@400;600;700&display=swap"
      />
      <style>{raw(STYLES_3D)}</style>
    </head>
    <body>
      <canvas id="gl-canvas" />
      <canvas id="label-canvas" />

      <div class="hud-top">
        <div class="hud-panel brand-row">
          <div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="dot" />
              <span class="title">PHEROMONE-NET // FRICTION MAP</span>
            </div>
            <div id="sub-count" class="sub">Live Agent Routing · chargement...</div>
          </div>
          <div class="kpis">
            <div>
              <div class="kpi-lbl">Incidents</div>
              <div id="kpi-hot" class="kpi-val" style="color:#ff4d4f;">—</div>
            </div>
            <div>
              <div class="kpi-lbl">Score max</div>
              <div id="kpi-max" class="kpi-val" style="color:#f5b841;">—</div>
            </div>
            <div>
              <div class="kpi-lbl">Decay</div>
              <div id="kpi-t" class="kpi-val" style="color:#43F58C;">0h</div>
            </div>
          </div>
        </div>

        <div class="hud-panel controls">
          <button data-cat="all" class="btn cat-btn active" type="button">TOUS</button>
          <button data-cat="mcp" class="btn cat-btn" type="button">MCP</button>
          <button data-cat="ai_api" class="btn cat-btn" type="button">AI</button>
          <button data-cat="x402" class="btn cat-btn" type="button">x402</button>
          <button data-cat="checkout" class="btn cat-btn" type="button">PAY</button>
          <label class="slider-lbl">
            <span>Decay 12h</span>
            <input id="decay-slider" type="range" min="0" max="48" step="0.5" value="0" />
          </label>
          <button id="ants-btn" class="btn" type="button" style="color:#43F58C;">AGENTS: ON</button>
          <button id="labels-btn" class="btn" type="button" style="color:#43F58C;">LABELS: AUTO</button>
          <button id="orbit-btn" class="btn" type="button" style="color:#43F58C;">ORBIT: ON</button>
          <a class="btn hide-embed" href="/">← Index</a>
        </div>
      </div>

      <div class="hud-panel hud-bottom">
        <div class="ramp-row">
          <span style="font-size:10px;text-transform:uppercase;color:#8aa395;">Friction</span>
          <div class="ramp" />
          <span style="font-size:10px;color:#8aa395;">0 → 100</span>
        </div>
        <div class="legend-grid">
          <span class="lg-item"><span class="lg-dot" style="background:#43F58C;" />Clear (0–19)</span>
          <span class="lg-item"><span class="lg-dot" style="background:#f5b841;" />Caution (20–49)</span>
          <span class="lg-item"><span class="lg-dot" style="background:#ff4d4f;" />Avoid (50+)</span>
          <span class="lg-item"><span class="lg-dot" style="background:#43F58C;box-shadow:0 0 6px #43F58C;" />Agent OK</span>
          <span class="lg-item"><span class="lg-dot" style="background:#f5b841;box-shadow:0 0 6px #f5b841;" />Agent rerouté</span>
        </div>
        <div id="proof-line" style="color:#E6F2EB;word-break:break-word;">
          Survole un pic pour afficher la preuve HTTP / réseau brute
        </div>
      </div>

      <script>{raw(SCRIPT_3D)}</script>
    </body>
  </html>
);

export function renderPheromoneTerrain3D() {
  return <PheromoneTerrain3DPage />;
}
