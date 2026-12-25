// Fragment shader for the hero black hole.
//
// Units: Schwarzschild radius r_s = 1. Each pixel fires a ray from the camera
// and integrates it with the usual "Newtonian + correction" approximation of a
// null geodesic around a Schwarzschild mass:
//
//     a = -1.5 * h^2 * p / |p|^5,   h = p x v
//
// which reproduces the photon sphere at r = 1.5 and the right deflection for
// rays that pass by. The thin accretion disk lives in the y = 0 plane between
// DISK_IN and DISK_OUT. Rays keep going after a disk hit, so the lensed far
// side of the disk and the photon ring appear without special cases.

export const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform vec2  uResolution;   // drawing-buffer size in pixels
  uniform float uTime;         // seconds
  uniform float uScroll;       // 0 at top of hero, 1 when hero has scrolled away
  uniform vec2  uCenter;       // where the hole sits, in aspect-corrected screen units
  uniform float uScale;        // apparent size multiplier

  #define MAX_STEPS 150
  #define DISK_IN   2.6
  #define DISK_OUT  9.0
  #define ESCAPE_R  48.0

  // ---------- small hashes / noise ----------
  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return s;
  }

  // ---------- background sky ----------
  float starLayer(vec3 dir, float cells, float density) {
    vec3 p = dir * cells;
    vec3 id = floor(p);
    vec3 f = fract(p) - 0.5;
    float present = step(1.0 - density, hash13(id));
    vec3 off = (hash33(id) - 0.5) * 0.7;
    float d = length(f - off);
    float mag = pow(hash13(id + 7.0), 6.0);           // most stars faint, a few bright
    float core = smoothstep(0.075, 0.0, d);
    return present * core * (0.25 + 2.2 * mag);
  }

  vec3 sky(vec3 dir) {
    float s = starLayer(dir, 140.0, 0.10) + 0.7 * starLayer(dir, 320.0, 0.06);
    vec3 col = vec3(s) * vec3(0.92, 0.95, 1.0);
    return col;
  }

  // ---------- accretion disk ----------
  // Temperature-ish colour ramp: deep ember -> amber -> warm white.
  vec3 diskRamp(float t) {
    vec3 ember = vec3(0.42, 0.09, 0.02);
    vec3 amber = vec3(1.00, 0.55, 0.20);
    vec3 white = vec3(1.00, 0.92, 0.80);
    return t < 0.5 ? mix(ember, amber, t * 2.0) : mix(amber, white, (t - 0.5) * 2.0);
  }

  // Returns emitted colour (rgb) and opacity (a) for a disk hit.
  vec4 shadeDisk(vec3 hit, vec3 rayDir) {
    float r = length(hit.xz);
    if (r < DISK_IN || r > DISK_OUT) return vec4(0.0);

    // Keplerian rotation: inner rings turn faster.
    float omega = 0.55 * pow(r, -1.5);
    float ang = atan(hit.z, hit.x) + uTime * omega * 6.0;

    // Thin-disk temperature profile.
    float x = DISK_IN / r;
    float temp = pow(x, 0.75) * pow(max(1.0 - sqrt(x) * 0.92, 0.0), 0.25) * 1.9;

    // Streaky turbulence along the orbit.
    float lr = log(r);
    float n = fbm(vec2(lr * 9.0, ang * 2.0));
    n = 0.55 + 0.75 * n * fbm(vec2(lr * 23.0, ang * 5.0 + 3.0));

    // Relativistic beaming. Disk material moves along +phi.
    float beta = clamp(sqrt(0.5 / r), 0.0, 0.7);
    vec3 vel = normalize(vec3(-hit.z, 0.0, hit.x));
    float cosT = dot(vel, -rayDir);
    float gamma = inversesqrt(1.0 - beta * beta);
    float doppler = 1.0 / (gamma * (1.0 - beta * cosT));
    float grav = sqrt(max(1.0 - 1.0 / r, 0.0));
    float g = doppler * grav;
    float boost = pow(g, 3.0);

    vec3 col = diskRamp(clamp(temp * g * 0.9, 0.0, 1.0));
    // Blue-shifted side leans slightly cooler/whiter, red-shifted side warmer.
    col = mix(col, col * vec3(0.82, 0.92, 1.12), clamp((g - 1.0) * 1.4, 0.0, 0.6));

    float edge = smoothstep(DISK_IN, DISK_IN + 0.25, r) * smoothstep(DISK_OUT, DISK_OUT - 4.5, r);
    float alpha = clamp(edge * (0.25 + 0.55 * n) * (0.25 + temp), 0.0, 0.85);
    vec3 emit = col * temp * temp * boost * n * 1.5;
    return vec4(emit, alpha);
  }

  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  void main() {
    float aspect = uResolution.x / uResolution.y;
    vec2 uv = (vUv - 0.5) * vec2(aspect, 1.0);
    uv -= uCenter;
    uv /= uScale;

    // Camera: slow drift in azimuth, a gentle push-in as the page scrolls.
    float dist = mix(21.0, 15.5, uScroll);
    float elev = mix(0.135, 0.085, uScroll);
    float az = uTime * 0.012 + 0.6;
    vec3 camPos = dist * vec3(sin(az) * cos(elev), sin(elev), -cos(az) * cos(elev));
    vec3 fwd = normalize(-camPos);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
    vec3 up = cross(fwd, right);
    // Slight roll keeps the composition from feeling static.
    float roll = -0.10;
    vec3 r2 = right * cos(roll) + up * sin(roll);
    vec3 u2 = up * cos(roll) - right * sin(roll);

    vec3 dir = normalize(fwd * 1.55 + uv.x * r2 + uv.y * u2);

    vec3 pos = camPos;
    vec3 vel = dir;
    vec3 h = cross(pos, vel);
    float h2 = dot(h, h);

    vec3 col = vec3(0.0);
    float trans = 1.0;      // remaining transmittance
    bool captured = false;

    for (int i = 0; i < MAX_STEPS; i++) {
      float r = length(pos);
      if (r < 1.0) { captured = true; break; }
      if (r > ESCAPE_R && dot(pos, vel) > 0.0) break;

      float dt = clamp(0.07 * r, 0.025, 1.6);
      // Step bigger far from the hole when heading away from it.
      if (r > 14.0 && dot(pos, vel) > 0.0) dt *= 2.0;

      vec3 prev = pos;
      vec3 acc = -1.5 * h2 * pos / pow(r, 5.0);
      vel += acc * dt;
      pos += vel * dt;

      if (prev.y * pos.y < 0.0) {
        float t = prev.y / (prev.y - pos.y);
        vec3 hit = mix(prev, pos, t);
        vec4 d = shadeDisk(hit, normalize(vel));
        col += trans * d.rgb * d.a;
        trans *= 1.0 - d.a;
        if (trans < 0.02) break;
      }
    }

    if (!captured && trans > 0.02) {
      col += trans * sky(normalize(vel));
    }

    // Photon-ring glow, keyed on the impact parameter b = |p x v| (conserved along
    // the ray). b_crit = 3*sqrt(3)/2 is the shadow edge; using b instead of the
    // captured/escaped flag keeps the glow smooth across that edge.
    float b = sqrt(h2);
    float ring = exp(-pow((b - 2.62) * 5.0, 2.0));
    col += ring * vec3(1.0, 0.74, 0.46) * 0.10;
    col = max(col - 0.0015, 0.0);

    col = aces(col * 0.9);
    col = pow(col, vec3(1.0 / 2.2));

    // Soft vignette so the hero type sits on true black at the edges.
    vec2 q = vUv - 0.5;
    col *= 1.0 - 0.55 * dot(q, q);

    // Fade a touch as the hero leaves.
    col *= 1.0 - 0.35 * uScroll;

    gl_FragColor = vec4(col, 1.0);
  }
`;
