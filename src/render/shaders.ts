import { CELL, HEALTH } from '#/src/engine/index.ts';
import {
  AGE_FULL,
  AGE_STOPS,
  ENERGY_FULL,
  ENERGY_STOPS,
  PALETTE,
  type Rgb,
} from '#/src/render/palette.ts';

const vec3 = ([red, green, blue]: Rgb) =>
  `vec3(${(red / 255).toFixed(4)}, ${(green / 255).toFixed(4)}, ${(blue / 255).toFixed(4)})`;

const ramp = (name: string, stops: readonly Rgb[]) => `
vec3 ${name}(float t) {
  vec3 stops[${stops.length}] = vec3[](${stops.map(vec3).join(', ')});
  float place = clamp(t, 0.0, 1.0) * ${stops.length - 1}.0;
  int i = min(int(place), ${stops.length - 2});
  return mix(stops[i], stops[i + 1], place - float(i));
}`;

/** Один треугольник, накрывающий весь холст. */
export const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D uElevation;
uniform usampler2D uCell;
uniform usampler2D uHealth;
uniform usampler2D uEnergy;
uniform usampler2D uAge;
uniform sampler2D uDiet;
uniform sampler2D uFamily;
uniform sampler2D uDaylight;

uniform ivec2 uWorld;
uniform vec2 uCanvas;
/** Физических пикселей на клетку. */
uniform float uScale;
uniform float uPixelRatio;
uniform vec2 uCamera;
uniform int uSeaLevel;
uniform int uMode;
uniform bool uNight;
/** x, y, радиус; радиус меньше 0: прицела нет. */
uniform vec3 uTarget;
/** x, y, радиус, доля прошедшего времени; радиус меньше 0: вспышки нет. */
uniform vec4 uFlash;

out vec4 outColor;

${ramp('energyColor', ENERGY_STOPS)}
${ramp('ageColor', AGE_STOPS)}

vec3 terrainColor(ivec2 at) {
  int elevation = int(texelFetch(uElevation, at, 0).r);
  if (elevation < uSeaLevel) {
    float depth = clamp(float(uSeaLevel - elevation - 1) / 70.0, 0.0, 1.0);
    return mix(${vec3(PALETTE.seaShallow)}, ${vec3(PALETTE.seaDeep)}, sqrt(depth));
  }
  float height = clamp(float(elevation - uSeaLevel) / 100.0, 0.0, 1.0);
  return mix(${vec3(PALETTE.landLow)}, ${vec3(PALETTE.landHigh)}, sqrt(height));
}

vec3 dietColor(ivec2 at) {
  vec4 diet = texelFetch(uDiet, at, 0);
  float most = max(max(diet.r, diet.g), max(diet.b, diet.a));
  if (most == 0.0) return ${vec3(PALETTE.dietNone)};
  if (diet.r == most) return ${vec3(PALETTE.dietLight)};
  if (diet.g == most) return ${vec3(PALETTE.dietMinerals)};
  if (diet.b == most) return ${vec3(PALETTE.dietRemains)};
  return ${vec3(PALETTE.dietPrey)};
}

/** Цвет семьи, насыщеннее и светлее исходного: серое на суше и в море теряется. */
vec3 familyColor(ivec2 at) {
  vec3 color = texelFetch(uFamily, at, 0).rgb;
  float light = dot(color, vec3(0.299, 0.587, 0.114));
  color = vec3(light) + (color - vec3(light)) * 2.2;
  return clamp(color + (max(light * 1.2, 0.68) - light), 0.0, 1.0);
}

vec3 botColor(ivec2 at) {
  if (texelFetch(uHealth, at, 0).r == ${HEALTH.sick}u) return ${vec3(PALETTE.sick)};
  if (uMode == 0) return dietColor(at);
  if (uMode == 1) return familyColor(at);
  if (uMode == 2) return energyColor(float(texelFetch(uEnergy, at, 0).r) / ${ENERGY_FULL}.0);
  return ageColor(log(1.0 + float(texelFetch(uAge, at, 0).r)) / log(${AGE_FULL + 1}.0));
}

vec3 cellColor(ivec2 at) {
  if (at.y < 0 || at.y >= uWorld.y) return ${vec3(PALETTE.background)};
  at.x = (at.x % uWorld.x + uWorld.x) % uWorld.x;
  uint content = texelFetch(uCell, at, 0).r;
  float day = uNight ? texelFetch(uDaylight, ivec2(at.x, 0), 0).r : 1.0;
  if (content == ${CELL.bot}u) return botColor(at) * mix(vec3(0.72, 0.74, 0.84), vec3(1.0), day);
  vec3 ground = terrainColor(at);
  if (content == ${CELL.remains}u) ground = mix(ground, ${vec3(PALETTE.remains)}, 0.42);
  return ground * mix(vec3(0.44, 0.47, 0.64), vec3(1.0), day);
}

/** Расстояние в клетках от точки до центра клетки с учётом замкнутости. */
float distanceTo(vec2 point, vec2 cell) {
  vec2 delta = abs(point - cell - 0.5);
  float width = float(uWorld.x);
  delta.x = mod(delta.x, width);
  delta.x = min(delta.x, width - delta.x);
  return length(delta);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  vec2 point = uCamera + (pixel - uCanvas * 0.5) / uScale;

  // Пиксель смешивает клетки, которые накрывает: мелкие не мерцают, крупные остаются квадратами
  float size = min(1.0 / uScale, 1.0);
  vec2 low = point - size * 0.5;
  ivec2 first = ivec2(floor(low));
  vec2 share = clamp((low + size - (vec2(first) + 1.0)) / size, 0.0, 1.0);
  vec3 color = cellColor(first);
  if (share.x > 0.001) color = mix(color, cellColor(first + ivec2(1, 0)), share.x);
  if (share.y > 0.001) {
    vec3 below = cellColor(first + ivec2(0, 1));
    if (share.x > 0.001) below = mix(below, cellColor(first + ivec2(1, 1)), share.x);
    color = mix(color, below, share.y);
  }

  float perCell = uScale / uPixelRatio;
  ivec2 at = ivec2(floor(point));
  if (perCell >= 7.0 && at.y >= 0 && at.y < uWorld.y) {
    at.x = (at.x % uWorld.x + uWorld.x) % uWorld.x;
    if (texelFetch(uCell, at, 0).r == ${CELL.bot}u) {
      vec2 inside = fract(point);
      vec2 edge = min(inside, 1.0 - inside);
      // Тёмная кромка отделяет соседей, белая точка в середине отмечает больного
      if (min(edge.x, edge.y) < uPixelRatio / uScale) color *= 0.55;
      else if (texelFetch(uHealth, at, 0).r == ${HEALTH.sick}u && length(inside - 0.5) < 0.17) {
        color = vec3(1.0);
      }
    }
  }

  float line = 1.5 * uPixelRatio / uScale;
  if (uTarget.z >= 0.0) {
    float distance = distanceTo(point, uTarget.xy);
    float radius = uTarget.z + 0.5;
    if (distance < radius) color = mix(color, vec3(1.0, 0.45, 0.2), 0.18);
    if (abs(distance - radius) < line * 1.8) color = vec3(0.05);
    if (abs(distance - radius) < line * 0.8) color = vec3(1.0, 0.85, 0.4);
  }
  if (uFlash.z >= 0.0) {
    float distance = distanceTo(point, uFlash.xy);
    float radius = (uFlash.z + 0.5) * (0.5 + 0.6 * sqrt(uFlash.w));
    float fade = 1.0 - uFlash.w;
    if (distance < radius) color = mix(color, vec3(1.0, 0.93, 0.72), fade * fade);
    if (abs(distance - radius) < line * 2.0) color = mix(color, vec3(1.0, 0.6, 0.2), fade);
  }
  outColor = vec4(color, 1.0);
}`;
