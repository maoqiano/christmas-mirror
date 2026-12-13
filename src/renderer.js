import { cover } from './mask.js';
import { dropletTexture, frostTexture } from './textures.js';
import { WaterFilm } from './water.js';
import { blur, glass, vertex } from './shaders.js';

function sourceSize(source) {
  return [
    source.videoWidth || source.naturalWidth || source.width,
    source.videoHeight || source.naturalHeight || source.height,
  ];
}

function compile(gl, type, text) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, text);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

function pipeline(gl, vertexShader, text, names) {
  const fragment = compile(gl, gl.FRAGMENT_SHADER, text);
  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  return {
    program,
    uniforms: Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])),
  };
}

function texture(gl) {
  const handle = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, handle);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { handle, width: 0, height: 0 };
}

function target(gl) {
  const image = texture(gl);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image.handle, 0);
  return { image, framebuffer };
}

export class GlassRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = (this.gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    }));
    if (!gl) throw new Error('WebGL2 is unavailable');

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const vertexShader = compile(gl, gl.VERTEX_SHADER, vertex);
    this.blur = pipeline(gl, vertexShader, blur, ['image', 'stepSize', 'crop', 'mirror']);
    this.glass = pipeline(gl, vertexShader, glass, [
      'image',
      'fogImage',
      'wipe',
      'frost',
      'waterHeight',
      'size',
      'crop',
      'mirror',
      'material',
      'elapsed',
      'breath',
      'breathStrength',
    ]);
    gl.deleteShader(vertexShader);

    this.image = texture(gl);
    this.mask = texture(gl);
    this.crystals = texture(gl);
    this.water = new WaterFilm();
    this.waterHeight = texture(gl);
    this.horizontal = target(gl);
    this.fog = target(gl);
  }

  bind(image, unit, location) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, image.handle);
    gl.uniform1i(location, unit);
  }

  upload(image, source) {
    const { gl } = this;
    const [width, height] = sourceSize(source);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, image.handle);
    if (width === image.width && height === image.height) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      image.width = width;
      image.height = height;
    }
  }

  resize(width, height) {
    const { gl } = this;
    this.width = this.canvas.width = width;
    this.height = this.canvas.height = height;
    this.blurWidth = Math.max(1, Math.round(width / 4));
    this.blurHeight = Math.max(1, Math.round(height / 4));
    for (const pass of [this.horizontal, this.fog]) {
      gl.bindTexture(gl.TEXTURE_2D, pass.image.handle);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        this.blurWidth,
        this.blurHeight,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
    }
    this.needsIce = true;
    if (!this.crystals.width) this.upload(this.crystals, document.createElement('canvas'));
    this.water.resize(width, height);
    this.upload(this.waterHeight, this.water.canvas);
    this.fogNeedsUpdate = true;
  }

  blurPass(input, output, stepX, stepY, cropX, cropY, mirrored) {
    const {
      gl,
      blur: { program, uniforms },
    } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, output.framebuffer);
    gl.viewport(0, 0, this.blurWidth, this.blurHeight);
    gl.useProgram(program);
    this.bind(input, 0, uniforms.image);
    gl.uniform2f(uniforms.stepSize, stepX, stepY);
    gl.uniform2f(uniforms.crop, cropX, cropY);
    gl.uniform1f(uniforms.mirror, Number(mirrored));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  draw(source, mirrored, mode, mask, time, breath) {
    const { gl, width, height } = this;
    const [sourceWidth, sourceHeight] = sourceSize(source);
    const fit = cover(sourceWidth, sourceHeight, width, height);
    const cropX = width / fit.width;
    const cropY = height / fit.height;
    const frame = source.currentTime ?? 0;
    if (
      this.source !== source ||
      this.frame !== frame ||
      this.image.width !== sourceWidth ||
      this.image.height !== sourceHeight
    ) {
      this.upload(this.image, source);
      this.source = source;
      this.frame = frame;
      this.fogNeedsUpdate = true;
    }
    if (this.fogNeedsUpdate || this.blurMode !== mode) {
      const radius = Math.min(width, height) * (mode === 'mist' ? 0.029 : mode === 'rain' ? 0.0138 : 0.014);
      this.blurPass(this.image, this.horizontal, radius / width, 0, cropX, cropY, mirrored);
      this.blurPass(this.horizontal.image, this.fog, 0, radius / height, 1, 1, false);
      this.fogNeedsUpdate = false;
      this.blurMode = mode;
    }
    if (mode === 'frost' && this.needsIce) {
      this.upload(this.crystals, frostTexture(width, height));
      this.needsIce = false;
    }
    if (this.maskRevision !== mask.revision) {
      this.upload(this.mask, mask.canvas);
      this.maskRevision = mask.revision;
    }

    if (this.water.draw(mode, time)) this.upload(this.waterHeight, this.water.canvas);

    const { program, uniforms } = this.glass;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    this.bind(this.image, 0, uniforms.image);
    this.bind(this.fog.image, 1, uniforms.fogImage);
    this.bind(this.mask, 2, uniforms.wipe);
    this.bind(this.crystals, 3, uniforms.frost);
    this.bind(this.waterHeight, 4, uniforms.waterHeight);
    gl.uniform2f(uniforms.size, width, height);
    gl.uniform2f(uniforms.crop, cropX, cropY);
    gl.uniform1f(uniforms.mirror, Number(mirrored));
    gl.uniform1f(uniforms.material, mode === 'frost' ? 1 : mode === 'rain' ? 2 : 0);
    gl.uniform1f(uniforms.elapsed, time);
    gl.uniform1f(uniforms.breathStrength, breath?.strength ?? 0);
    if (breath)
      gl.uniform4f(
        uniforms.breath,
        breath.origin.x,
        1 - breath.origin.y,
        breath.direction.x,
        -breath.direction.y,
      );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

function drawCover(ctx, source, width, height, mirrored) {
  const [sourceWidth, sourceHeight] = sourceSize(source);
  const fit = cover(sourceWidth, sourceHeight, width, height);
  ctx.save();
  if (mirrored) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, fit.x, fit.y, fit.width, fit.height);
  ctx.restore();
}

export class CanvasRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: false });
    this.layer = document.createElement('canvas');
    this.fog = document.createElement('canvas');
    this.water = new WaterFilm();
  }

  resize(width, height) {
    this.width = this.canvas.width = this.layer.width = width;
    this.height = this.canvas.height = this.layer.height = height;
    this.fog.width = Math.max(10, Math.round(width / 37));
    this.fog.height = Math.max(10, Math.round(height / 37));
    this.frost = null;
    this.droplets = dropletTexture(width, height);
    this.water.resize(width, height);
  }

  draw(source, mirrored, mode, mask, time, breath) {
    const { width, height } = this.canvas;
    const layer = this.layer.getContext('2d');
    const fog = this.fog.getContext('2d');
    const frozen = mode === 'frost';
    const rain = mode === 'rain';
    if (this.blurMode !== mode || this.fogSize !== width) {
      this.fogSize = width;
      const scale = rain ? 18 : 37;
      this.fog.width = Math.max(10, Math.round(width / scale));
      this.fog.height = Math.max(10, Math.round(height / scale));
      this.blurMode = mode;
    }
    drawCover(this.context, source, width, height, mirrored);
    drawCover(fog, source, this.fog.width, this.fog.height, mirrored);
    layer.globalCompositeOperation = 'source-over';
    layer.drawImage(this.fog, 0, 0, width, height);
    layer.fillStyle = frozen ? '#9fc2df85' : rain ? '#47687742' : '#afbec4a5';
    layer.fillRect(0, 0, width, height);
    if (mode === 'mist') {
      const vaporX = width * (0.54 + 0.29 * Math.sin(time * 0.29));
      const vaporY = height * (0.51 + 0.36 * Math.cos(time * 0.34));
      const vapor = layer.createRadialGradient(
        vaporX,
        vaporY,
        0,
        vaporX,
        vaporY,
        Math.min(width, height) * 0.66,
      );
      vapor.addColorStop(0, '#e3e8e54c');
      vapor.addColorStop(1, '#e3e8e500');
      layer.fillStyle = vapor;
      layer.fillRect(0, 0, width, height);
      layer.globalAlpha = 0.48;
    }
    if (frozen) this.frost ??= frostTexture(width, height);
    if (!rain) layer.drawImage(frozen ? this.frost : this.droplets, 0, 0, width, height);
    if (!frozen) {
      this.water.draw(mode, time);
      layer.globalAlpha = rain ? 0.43 : 0.27;
      layer.drawImage(this.water.canvas, 0, 0, width, height);
    }
    layer.globalAlpha = 1;
    if (breath && !frozen) {
      const radius = Math.min(width, height) * 0.24;
      const x = breath.origin.x * width + breath.direction.x * radius;
      const y = breath.origin.y * height + breath.direction.y * radius;
      const mist = layer.createRadialGradient(x, y, 0, x, y, radius);
      mist.addColorStop(0, '#e9edeb80');
      mist.addColorStop(1, '#e9edeb00');
      layer.globalAlpha = breath.strength;
      layer.fillStyle = mist;
      layer.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      layer.globalAlpha = 1;
    }
    layer.globalCompositeOperation = 'destination-out';
    layer.drawImage(mask.canvas, 0, 0, width, height);
    this.context.drawImage(this.layer, 0, 0);
  }
}
