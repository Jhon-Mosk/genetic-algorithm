import type { Snapshot, Terrain } from '#/src/engine/index.ts';
import { LEGEND, PALETTE } from '#/src/render/palette.ts';
import type { Circle, ColorMode, CreateRenderer, Renderer, View } from '#/src/render/renderer.ts';
import { FRAGMENT_SHADER, VERTEX_SHADER } from '#/src/render/shaders.ts';

/** Сколько длится вспышка удара, мс. */
const FLASH_MS = 700;
const MODES: Record<ColorMode, number> = { diet: 0, family: 1, energy: 2, age: 3 };

const UNIFORMS = [
  'uWorld',
  'uCanvas',
  'uScale',
  'uPixelRatio',
  'uCamera',
  'uSeaLevel',
  'uMode',
  'uNight',
  'uTarget',
  'uFlash',
] as const;

interface Texture {
  handle: WebGLTexture;
  width: number;
  height: number;
  format: number;
  type: number;
}

function compile(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  const shaders = [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const;
  for (const [kind, source] of shaders) {
    const shader = gl.createShader(kind);
    if (!shader) throw new Error('Видеокарта не отвечает: не удалось создать шейдер.');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    // Удалится вместе с программой
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const log = gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader));
    throw new Error(`Видеокарта не приняла шейдер. ${log?.join(' ')}`);
  }
  return program;
}

export const createRenderer: CreateRenderer = (canvas, terrain: Terrain): Renderer => {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
  if (!gl) {
    throw new Error(
      'Браузер не поддерживает WebGL2, поле нарисовать нечем. Обновите браузер или включите аппаратное ускорение.',
    );
  }
  const { width, height } = terrain;
  const program = compile(gl);
  gl.useProgram(program);
  const vertexArray = gl.createVertexArray();
  gl.bindVertexArray(vertexArray);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  const textures: Texture[] = [];
  const texture = (
    name: string,
    internal: number,
    format: number,
    type: number,
    rows = height,
  ): Texture => {
    const handle = gl.createTexture();
    const unit = textures.length;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.texStorage2D(gl.TEXTURE_2D, 1, internal, width, rows);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
    const result = { handle, width, height: rows, format, type };
    textures.push(result);
    return result;
  };

  const elevation = texture('uElevation', gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE);
  const cell = texture('uCell', gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE);
  const health = texture('uHealth', gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE);
  const energy = texture('uEnergy', gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT);
  const age = texture('uAge', gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT);
  const diet = texture('uDiet', gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
  const family = texture('uFamily', gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
  const daylight = texture('uDaylight', gl.R8, gl.RED, gl.UNSIGNED_BYTE, 1);

  const upload = (target: Texture, data: ArrayBufferView) => {
    gl.activeTexture(gl.TEXTURE0 + textures.indexOf(target));
    const { width: w, height: h, format, type } = target;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, type, data);
  };
  upload(elevation, terrain.elevation);

  const uniform = Object.fromEntries(
    UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
  ) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  gl.uniform2i(uniform.uWorld, width, height);

  let seaLevel: number | null = null;
  let cssWidth = canvas.width;
  let flash: { circle: Circle; start: number | null } | null = null;

  return {
    legend: LEGEND,

    update(snapshot: Snapshot) {
      seaLevel = snapshot.seaLevel;
      upload(cell, snapshot.cell);
      upload(health, snapshot.health);
      upload(energy, snapshot.energy);
      upload(age, snapshot.age);
      upload(diet, snapshot.diet);
      upload(family, snapshot.familyColor);
      upload(daylight, snapshot.daylight);
    },

    draw(view: View, now: number) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (seaLevel === null) {
        const [red, green, blue] = PALETTE.background;
        gl.clearColor(red / 255, green / 255, blue / 255, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }
      const ratio = canvas.width / cssWidth;
      const { camera, target } = view;
      gl.uniform2f(uniform.uCanvas, canvas.width, canvas.height);
      gl.uniform1f(uniform.uPixelRatio, ratio);
      gl.uniform1f(uniform.uScale, camera.scale * ratio);
      gl.uniform2f(uniform.uCamera, camera.x, camera.y);
      gl.uniform1i(uniform.uSeaLevel, seaLevel);
      gl.uniform1i(uniform.uMode, MODES[view.mode]);
      gl.uniform1i(uniform.uNight, view.night ? 1 : 0);
      if (target) gl.uniform3f(uniform.uTarget, target.x, target.y, target.radius);
      else gl.uniform3f(uniform.uTarget, 0, 0, -1);

      if (flash) flash.start ??= now;
      const passed = flash?.start == null ? 1 : (now - flash.start) / FLASH_MS;
      if (flash && passed < 1) {
        const { x, y, radius } = flash.circle;
        gl.uniform4f(uniform.uFlash, x, y, radius, Math.max(0, passed));
      } else {
        flash = null;
        gl.uniform4f(uniform.uFlash, 0, 0, -1, 0);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },

    strike(circle: Circle) {
      flash = { circle, start: null };
    },

    resize(newWidth: number, newHeight: number, pixelRatio: number) {
      cssWidth = Math.max(1, newWidth);
      canvas.width = Math.max(1, Math.round(newWidth * pixelRatio));
      canvas.height = Math.max(1, Math.round(newHeight * pixelRatio));
    },

    dispose() {
      for (const { handle } of textures) gl.deleteTexture(handle);
      gl.deleteProgram(program);
      gl.deleteVertexArray(vertexArray);
      // Холст убран со страницы: контекст освобождаем сразу, не дожидаясь сборщика мусора
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
};
