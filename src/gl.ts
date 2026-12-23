// Plain WebGL2: programs, a block of noise, and textures to draw into.

type Program = { use: () => void; at: (name: string) => WebGLUniformLocation | null };

// All at once and, where the browser can, without holding up the page
export const programs = async (gl: WebGL2RenderingContext, vertex: string, fragments: string[]): Promise<Program[]> => {
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const begun = fragments.map((fragment) => {
    const made = gl.createProgram();
    const shaders = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
      const shader = gl.createShader(type) as WebGLShader;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
      return shader;
    });
    gl.linkProgram(made);
    return { made, shaders };
  });
  while (parallel && !gl.isContextLost() && !begun.every(({ made }) => gl.getProgramParameter(made, parallel.COMPLETION_STATUS_KHR) as boolean))
    await new Promise((done) => setTimeout(done, 40));
  return begun.map(({ made, shaders }) => {
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error([...shaders.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(made)].filter(Boolean).join('\n') || 'Link');
    for (const shader of shaders) gl.deleteShader(shader);
    const places = new Map<string, WebGLUniformLocation | null>();
    const at = (name: string): WebGLUniformLocation | null => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(made, name));
      return places.get(name) ?? null;
    };
    return { use: () => gl.useProgram(made), at };
  });
};

// Smooth noise that repeats, four different channels, each stretched to fill 0 to 1.
export const noise = (gl: WebGL2RenderingContext): WebGLTexture => {
  const size = 64;
  const data = new Float32Array(size ** 3 * 4);
  let state = 23122026;
  // Well mixed: a plain congruential one repeats itself every power of two, which are the sizes of these grids
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  for (let channel = 0; channel < 4; channel++) {
    const sum = new Float32Array(size ** 3);
    let weight = 1;
    for (const grid of [4, 8, 16, 32]) {
      const values = Float32Array.from({ length: grid ** 3 }, random);
      const v = (x: number, y: number, z: number): number =>
        values[(x % grid) + (y % grid) * grid + (z % grid) * grid * grid] ?? 0;
      const steps = Array.from({ length: size }, (_, i) => {
        const f = (i / size) * grid;
        return [Math.floor(f), smooth(f % 1)] as const;
      });
      let i = 0;
      for (const [z, c] of steps)
        for (const [y, b] of steps)
          for (const [x, a] of steps) {
            const line = (yy: number, zz: number): number => v(x, yy, zz) * (1 - a) + v(x + 1, yy, zz) * a;
            const near = line(y, z) * (1 - b) + line(y + 1, z) * b;
            const far = line(y, z + 1) * (1 - b) + line(y + 1, z + 1) * b;
            sum[i] = (sum[i] ?? 0) + weight * (near * (1 - c) + far * c);
            i++;
          }
      weight *= 0.42;
    }
    let low = Infinity;
    let high = -Infinity;
    for (const s of sum) {
      low = Math.min(low, s);
      high = Math.max(high, s);
    }
    sum.forEach((s, i) => (data[i * 4 + channel] = (s - low) / (high - low)));
  }
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, size, size, size, 0, gl.RGBA, gl.FLOAT, data);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return texture;
};

export type Target = { texture: WebGLTexture; textures: WebGLTexture[]; buffer: WebGLFramebuffer; width: number; height: number };

export const target = (gl: WebGL2RenderingContext, width: number, height: number, count = 1): Target => {
  const buffer = gl.createFramebuffer();
  const float = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  const textures = Array.from({ length: count }, (_, i) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, float ? gl.RGBA16F : gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
    return texture;
  });
  gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { texture: textures[0] as WebGLTexture, textures, buffer, width, height };
};

export const drop = (gl: WebGL2RenderingContext, { textures, buffer }: Target): void => {
  for (const texture of textures) gl.deleteTexture(texture);
  gl.deleteFramebuffer(buffer);
};
