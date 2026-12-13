export const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const blur = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D image;
uniform vec2 stepSize;
uniform vec2 crop;
uniform float mirror;
vec3 sampleImage(vec2 point) {
  point.x = mix(point.x, 1.0 - point.x, mirror);
  return texture(image, (point - 0.5) * crop + 0.5).rgb;
}
void main() {
  vec3 color = sampleImage(uv) * 0.227027;
  color += (sampleImage(uv + stepSize * 1.384615) + sampleImage(uv - stepSize * 1.384615)) * 0.316216;
  color += (sampleImage(uv + stepSize * 3.230769) + sampleImage(uv - stepSize * 3.230769)) * 0.070270;
  pixel = vec4(color, 1.0);
}`;

// The fog-tinted blurred background and separate condensation mask follow
// SardineFish's raindrop-fx bg-mist.glsl. See public/raindrop-fx-LICENSE.txt.
export const glass = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D image;
uniform sampler2D fogImage;
uniform sampler2D wipe;
uniform sampler2D frost;
uniform sampler2D waterHeight;
uniform vec2 size;
uniform vec2 crop;
uniform float mirror;
uniform float material;
uniform float elapsed;
uniform vec4 breath;
uniform float breathStrength;

float hash(vec2 point) {
  vec3 v = fract(vec3(point.xyx) * 0.1031);
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

float grain(vec2 point) {
  vec2 cell = floor(point);
  vec2 t = fract(point);
  t = t * t * (3.0 - 2.0 * t);
  return mix(mix(hash(cell), hash(cell + vec2(1, 0)), t.x),
    mix(hash(cell + vec2(0, 1)), hash(cell + 1.0), t.x), t.y);
}

vec3 live(vec2 point) {
  point.x = mix(point.x, 1.0 - point.x, mirror);
  return texture(image, (point - 0.5) * crop + 0.5).rgb;
}

vec3 bead(vec2 p, float grid, float seed, float density) {
  vec2 cell = floor(p * grid);
  vec2 position = fract(p * grid);
  float random = hash(cell + seed);
  vec2 center = vec2(hash(cell + seed + 32.1), hash(cell - seed - 5.8));
  center = 0.23 + 0.54 * center;
  float radius = 0.055 + 0.17 * pow(random, 2.0);
  vec2 delta = (position - center) * vec2(1.0, 0.8 + hash(cell + 51.4) * 0.24) / radius;
  float distanceFromCenter = length(delta);
  float shape = (1.0 - smoothstep(0.78, 1.04, distanceFromCenter)) * step(1.0 - density, random);
  return vec3(delta * shape, shape);
}

vec3 refractWater(vec3 backdrop, vec2 unit, float opening, bool rain) {
  float h = texture(waterHeight, uv).a;
  if (h <= 0.012 || opening >= 0.996) return backdrop;
  vec2 pitch = unit * (rain ? 1.52 : 1.16);
  float left = texture(waterHeight, uv - vec2(pitch.x, 0)).a;
  float right = texture(waterHeight, uv + vec2(pitch.x, 0)).a;
  float up = texture(waterHeight, uv + vec2(0, pitch.y)).a;
  float down = texture(waterHeight, uv - vec2(0, pitch.y)).a;
  vec2 slope = vec2(left - right, down - up);
  vec2 lens = uv + slope * (rain ? 0.088 : 0.039) * min(size.x, size.y) / size;
  vec3 behindDrop = mix(live(lens), texture(fogImage, lens).rgb, rain ? 0.22 : 0.59);
  vec3 reflected = mix(behindDrop, vec3(0.63, 0.70, 0.73), rain ? 0.11 : 0.24);
  float light = dot(slope, vec2(-0.34, 0.88));
  float shine = pow(max(0.0, light), 1.55);
  reflected += (rain ? 0.57 : 0.52) * shine * vec3(1.0, 0.97, 0.88);
  reflected -= (rain ? 0.23 : 0.14) * max(0.0, -light);
  // A soft interior caustic opposite the specular reflection.
  reflected += vec3(1.0,0.94,0.84) * (rain ? 0.33 : 0.19)
    * smoothstep(0.04,0.34,-light) * smoothstep(0.2,0.7,h);
  reflected += vec3(0.84,0.94,1.0)*pow(max(0.0, light*1.22), 3.0);
  float body = smoothstep(0.018, 0.68, h) * (rain ? 0.91 : 0.72);
  float rim = min(0.93, h * (rain ? 1.30 : 1.05)) * (1.0 - opening);
  return mix(backdrop, reflected, max(body * (1.0 - opening), rim * 0.64));
}

void main() {
  float cut = texture(wipe, uv).a;
  vec2 unit = 1.0 / size;
  float north = texture(wipe, uv + vec2(0.0, unit.y * 2.2)).a;
  float south = texture(wipe, uv - vec2(0.0, unit.y * 2.2)).a;
  float west = texture(wipe, uv - vec2(unit.x * 1.8, 0.0)).a;
  float east = texture(wipe, uv + vec2(unit.x * 1.8, 0.0)).a;
  float wipeEdge = max(abs(north - south), abs(west - east));

  vec2 p = uv * size / min(size.x, size.y);
  float vapor = 0.57 * grain(p * 7.7) + 0.28 * grain(p * 21.0) + 0.15 * grain(p * 56.0);
  float fine = hash(floor(uv * size * 0.84));
  vec3 blurred = texture(fogImage, uv).rgb;
  vec3 clear = live(uv);

  if (material != 1.0) {
    bool rain = material == 2.0;
    // Diffuse bands rise at different speeds, while fine beads gather in place.
    vec2 rising = p - vec2(0.023 * elapsed, 0.070 * elapsed);
    rising.x += 0.07 * sin(p.y * 7.0 + elapsed * 0.65);
    float veil = 0.69 * grain(rising * vec2(3.6, 6.3)) +
      0.31 * grain((p - vec2(-0.015, 0.039) * elapsed) * vec2(9.7, 13.4));
    float steam = smoothstep(0.27, 0.79, veil);
    vec3 tint = vec3(0.69, 0.753, 0.76);
    float edge = abs(uv.x - 0.5) + 0.68 * abs(uv.y - 0.54);
    vec3 mist;
    if (rain) {
      // A wet window keeps the scene legible between the moving lenses.
      float dampness = 0.06 + 0.075 * vapor + 0.046 * steam + 0.042 * edge;
      vec2 flow = vec2(grain(rising*vec2(28.0,4.2)),grain(rising*vec2(15.0,6.0))) - 0.5;
      vec3 wetGlass = mix(texture(fogImage, uv + flow*0.009).rgb, clear, 0.088);
      vec3 splash = bead(p+0.005*flow, 47.0, 4.7, 0.18 + 0.14 * steam);
      wetGlass += (splash.y * 0.27 + abs(splash.x)*0.05) * splash.z;
      mist = mix(wetGlass * vec3(0.83, 0.91, 0.98), vec3(0.42, 0.53, 0.60), dampness);
      mist += (fine - 0.5) * 0.015;
    } else {
      vec3 drop = bead(p, 70.0, 1.5, 0.12 + 0.13 * veil);
      vec3 mistDrop = bead(p + vec2(0.17, 0.11), 123.0, 21.6, 0.64);
      float beadAlpha = clamp(drop.z * 0.68 + mistDrop.z * 0.51, 0.0, 1.0);
      vec2 displacement = drop.xy * 0.0038 + mistDrop.xy * 0.0012;
      vec3 refracted = texture(fogImage, uv + displacement).rgb;
      float clouds = grain(p*vec2(2.6,2.0) + vec2(0.25*steam,-0.038*elapsed));
      float opacity = clamp(0.26 + 0.20*vapor + 0.16*steam + 0.18*edge + 0.19*clouds, 0.32, 0.82);
      tint = mix(vec3(0.58,0.69,0.76),vec3(0.93,0.86,0.76),
         clamp(0.23*clouds+blurred.r*0.71,0.0,1.0));
      mist = mix(blurred * vec3(0.91, 0.95, 0.97), tint, opacity);
      mist += (fine - 0.5) * 0.028;
      vec3 beadLight = mix(refracted, tint * 0.89, 0.66);
      beadLight += vec3(0.31, 0.36, 0.36) * max(0.0, drop.y + 0.72 * mistDrop.y);
      beadLight -= vec3(0.05, 0.07, 0.08) * max(0.0, -drop.y);
      mist = mix(mist, beadLight, (0.45+0.30*clouds) * beadAlpha);
    }

    if (breathStrength > 0.001) {
      vec2 fromMouth = (uv - breath.xy) * size / min(size.x, size.y);
      vec2 direction = breath.zw;
      float haze = 0.0;
      for (int i = 0; i < 4; i++) {
        float t = float(i) / 3.0;
        vec2 wave = fromMouth - direction * (0.05 + t * 0.48);
        float spread = 0.055 + t * 0.13;
        haze = max(haze, 1.0 - smoothstep(spread * 0.15, spread, length(wave)));
      }
      mist = mix(mist, vec3(0.87, 0.89, 0.87), haze * breathStrength * (0.12 + 0.13 * steam));
    }

    float wetGrain = grain(p * vec2(240.0, 57.0));
    float wetCut = clamp(cut + cut * (1.0 - cut) * (wetGrain - 0.5) * 0.73, 0.0, 1.0);
    wetCut = smoothstep(0.065, 0.98, wetCut);
    mist = refractWater(mist, unit, wetCut, rain);
    vec3 composite = mix(mist, clear, wetCut);
    composite += vec3(0.25, 0.29, 0.29) * wipeEdge * (0.63 + 0.72 * wetGrain) * (rain ? 0.62 : 1.0);
    composite -= vec3(0.09, 0.11, 0.12) * max(0.0, north - south);
    pixel = vec4(composite, 1.0);
  } else {
    float distanceFromFrame = min(min(uv.x * size.x, (1.0 - uv.x) * size.x),
      min(uv.y * size.y, (1.0 - uv.y) * size.y)) / min(size.x, size.y);
    float coldEdge = 1.0 - smoothstep(0.0, 0.29, distanceFromFrame + 0.07 * (vapor - 0.5));
    float crystals = texture(frost, uv).a;
    vec3 iceColor = vec3(0.65, 0.77, 0.87);
    vec3 ice = mix(blurred * vec3(0.84, 0.95, 1.06), iceColor, 0.40 + 0.28 * coldEdge + 0.19 * vapor);
    ice = mix(ice, vec3(0.94, 0.98, 1.0), min(0.98, 1.9 * crystals)*(0.88+0.12*sin(elapsed*1.6+p.x*11.0+vapor*14.0)));
    ice += (fine - 0.5) * (0.038 + 0.071 * coldEdge);
    float fracturedCut = clamp(cut + cut * (1.0 - cut) * (0.8*fine + 0.6*vapor - 0.6 - 2.2*crystals - 0.6*wipeEdge), 0.0, 1.0);
    vec3 composite = mix(ice, clear, smoothstep(0.04, 0.91, fracturedCut));
    composite += vec3(0.37, 0.44, 0.49) * wipeEdge * (0.38 + fine * 0.68);
    composite += iceColor * crystals * cut * (1.0-cut)*1.9;
    pixel = vec4(composite, 1.0);
  }
}`;
