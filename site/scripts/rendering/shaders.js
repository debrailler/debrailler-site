// The base and instanced dots share one surface color function and lighting model.
// Project a curved sheet and its raised dots together. The scan overlays
// use the original flat coordinates when the paper settles on the table.
const bend = `
  uniform float curl;
  varying vec2 pagePoint;
  vec4 projectSheet(vec3 point) {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(point, 1.0);
    pagePoint = clip.xy;
    // Looking down on the page, the height of each emboss is measured
    // along the local surface normal, including on the two sloping edges.
    float phase = 3.28 * clip.x - 0.22;
    vec2 normal = normalize(vec2(0.75 * cos(phase), 1.0));
    vec2 lift = point.z * vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * normal;
    vec2 curved = vec2(0.91 * clip.x + 0.06 * clip.y + lift.x,
                       0.70 * clip.y - 0.245 * sin(phase) + 0.714 * lift.y);
    clip.xy = mix(clip.xy, curved, curl);
    return clip;
  }
`;

export const planeVertex =
  bend +
  `
  varying vec2 at;
  void main() {
    at = uv;
    gl_Position = projectSheet(position);
  }
`;

const material = `
  uniform float plaque;
  uniform float closeUp;
  varying vec2 at;
  float noiseAt(vec2 uv) {
    vec3 q = fract(vec3(uv.xyx) * vec3(0.1031, 0.11369, 0.13787));
    q += dot(q, q.yzx + 19.19);
    return fract((q.x + q.y) * q.z) - 0.5;
  }
  uniform float curl;
  varying vec2 pagePoint;
  vec3 paperColor(vec2 uv) {
    // At the close-up the lens crops the page. Clip at the same bounds
    // for the tessellated paper and the patches that carry the dots.
    vec2 edge = 1.0 - abs(pagePoint);
    if (min(edge.x, edge.y) < -0.0001) discard;
    float phase = 3.28 * pagePoint.x - 0.22;
    float flank = 0.5 + 0.5 * cos(phase);
    float light = 0.931 + 0.036 * pagePoint.y - 0.024 * pagePoint.x;
    light -= curl * (0.22 * flank * flank - 0.043);
    light += 0.021 * curl * sin(phase);
    float tooth = noiseAt(floor(uv * vec2(2048.0,1266.0)));
    float fiber = noiseAt(floor(uv * vec2(610.0,910.0)));
    float rim = min(edge.x * 330.0, edge.y * 204.0);
    float side = smoothstep(0.0, 0.9, rim);
    light += 0.04 * tooth + 0.03 * fiber;
    light -= (1.0 - side) * (0.24 - 0.15 * pagePoint.y);
    return vec3(light) + vec3(-0.027, -0.008, 0.047) * (1.0 - light) * 2.0;
  }
  vec3 surfaceColor(vec2 uv) {
    if (plaque < 0.5) return paperColor(uv);
    vec2 surface = uv * vec2(660.0, 408.0);
    float falloff = smoothstep(0.02, 1.46, length((uv - vec2(0.18, 0.92)) * vec2(1.14, 1.0)));
    float fine = noiseAt(floor(surface * 1.65));
    // A fine horizontal brush sits under the broad reflection of the window.
    float brush = noiseAt(floor(surface * vec2(0.018, 1.4)));
    vec3 metal = mix(vec3(0.175, 0.302, 0.407), vec3(0.052, 0.124, 0.207), falloff);
    float grain = noiseAt(floor(surface * vec2(0.13, 7.0)));
    metal += 0.023 * brush + mix(0.024 * fine, 0.028 * grain + 0.012 * fine, closeUp);
    float reflection = uv.x - 0.34 * uv.y;
    metal += vec3(0.048, 0.056, 0.065) * exp(-37.0 * pow(abs(reflection - 0.055), 2.0));
    metal += 0.019 * exp(-135.0 * abs(reflection + 0.155));
    // Signed distance to a rounded rectangle. Light comes from the upper left.
    vec2 q = abs(surface - vec2(330.0, 204.0)) - vec2(309.0, 183.0);
    float inset = 21.0 - (length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0));
    vec2 bevel = normalize(max(q, vec2(0.00001))) * sign(uv - 0.5);
    float side = dot(bevel, vec2(-0.68, 0.73));
    float rim = (1.0 - smoothstep(0.9, 4.2, inset)) * 0.21;
    float glint = (1.0 - smoothstep(0.0, 1.25, abs(inset - 1.7))) * 0.22;
    return metal + rim * side + glint * max(0.0, side);
  }
`;

export const planeFragment =
  material +
  `
  void main() {
    gl_FragColor = vec4(surfaceColor(at), 1.0);
  }
`;

// Each instance starts as a patch of the substrate. The center moves out in Z
// and the shoulder rounds out as material is displaced. Both displacement and
// its first derivative vanish at the rim, which stays seated throughout.
const profile = `
  // Both the displacement and its analytic normal use this same section.
  float dome(float u, float height, vec2 shoulder) {
    float s = max(0.0, 1.0 - u);
    return height * s * s * (1.0 + u * (shoulder.x + u * shoulder.y));
  }
`;

export const reliefVertex =
  bend +
  profile +
  `
  varying vec2 at;
  varying vec2 local;
  varying vec2 shoulder;
  varying float height;
  uniform float closeUp;
  void main() {
    local = position.xy * 1.2;
    // Stretch just the outer, flat strips to receive the cast shadow.
    local += max(local * vec2(1.0, -1.0) - 1.0, 0.0) * vec2(6.0, -5.0);
    float u = min(1.0, dot(local, local));
    float radius = instanceMatrix[0][0];
    float t = instanceMatrix[3].z;
    // The pin reaches full extension before the material relaxes slightly.
    height = 0.805 * smoothstep(0.0, 0.705, t) - 0.099 * smoothstep(0.705, 1.0, t);
    shoulder = vec2(-0.32, 0.32) + vec2(1.53, 1.03) * smoothstep(0.12, 0.77, t);
    float cosine = mix(0.907, 0.665, closeUp);
    vec2 projection = vec2(0.13 * (1.0 - closeUp), sqrt(1.0 - cosine * cosine) / cosine);
    float z = radius * dome(u, height, shoulder);
    vec3 p = vec3(instanceMatrix[3].xy + radius * local, z);
    at = p.xy / vec2(660.0, 408.0) + 0.5;
    // Oblique parallel projection makes the apex travel relative to its
    // fixed footprint, without moving the page grid or touching the camera.
    p.xy += p.z * projection * (1.0 - curl);
    gl_Position = projectSheet(p);
  }
`;

export const reliefFragment =
  material +
  profile +
  `
  varying vec2 local;
  varying vec2 shoulder;
  varying float height;
  void main() {
    if (height == 0.0)
      discard;
    float r = length(local);
    float u = min(1.0, r * r);
    float k = shoulder.x, b = shoulder.y;
    float slope = height * 2.0 * (1.0 - u) *
                  (2.0 * (1.0 + k * u + b * u * u) - (1.0 - u) * (k + 2.0 * b * u));
    vec3 normal = normalize(vec3(slope * local, 1.0));
    vec2 direction = vec2(0.781, -0.624);
    float along = dot(local, direction);
    float across = dot(local, vec2(-direction.y, direction.x));
    // Project the curved shoulder along the light to find the soft shadow edge.
    float edge = 0.0;
    for (int i = 0; i <= 5; i++) {
      float v = float(i) * 0.146;
      edge = max(edge, v + dome(across * across + v * v, height, shoulder) / 0.46);
    }
    float penumbra = 0.08 + 0.21 * height / 0.46 + 0.11 * max(0.0, along);
    float shadow = clamp(0.5 + (edge - along) / (2.0 * penumbra), 0.0, 1.0);
    shadow *= smoothstep(0.32, 0.96, along) * (1.0 - smoothstep(0.64, 1.14, abs(across)));
    shadow *= smoothstep(0.0, 0.52, height) * smoothstep(0.65, 1.01, r);
    if (r > 1.17 && shadow == 0.0)
      discard;
    float contact = smoothstep(0.60, 0.91, r) * (1.0 - smoothstep(0.91, 1.17, r));
    vec3 base = surfaceColor(at);
    if (plaque < 0.5) {
      float light = dot(normal, vec3(-direction, 0.46)) - 0.46;
      float loss = 0.53 * clamp(-light, 0.0, 0.94) +
                   contact * height * (0.145 + 0.056 * (1.0 - normal.z));
      loss += shadow * (0.4 + 0.09 * clamp(1.7 - r, 0.0, 1.0)) * (0.85 + 0.15 * normal.z);
      float gain = max(0.0, light) * 0.195;
      vec3 color = mix(base, vec3(0.032, 0.044, 0.082), clamp((loss - gain) * 1.066, 0.0, 1.0));
      gl_FragColor =
          vec4(mix(color, vec3(1.0), clamp((gain - loss) * 7.5, 0.0, 1.0)), 1.0);
      return;
    }
    vec3 lightDirection = normalize(vec3(-direction, 0.46));
    vec3 view = normalize(vec3(-0.13 * (1.0 - closeUp), -mix(0.51, 1.12, closeUp), 1.0));
    float light = dot(lightDirection, normal) - lightDirection.z;
    float ao = 0.14 * height * contact + 0.46 * shadow;
    vec3 halfVector = normalize(lightDirection + view);
    float spec = pow(max(0.0, dot(normal, halfVector)), 27.0);
    float rest = pow(max(0.0, halfVector.z), 27.0);
    float sheen =
        pow(max(0.0, dot(normal, halfVector)), 9.0) - pow(max(0.0, halfVector.z), 9.0);
    float gloss = (spec - rest) * 0.45 + sheen * 0.082;
    vec3 c =
        base * max(0.12, 1.0 - max(0.0, -light) * 0.68 - ao) + max(0.0, light) * 0.48 + gloss;
    gl_FragColor = vec4(c, 1.0);
  }
`;
