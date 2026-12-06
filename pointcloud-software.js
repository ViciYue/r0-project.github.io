// Render the same 3D scene when WebGL cannot start or its context is lost.
(() => {
  class SoftwarePointCloudRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.context = canvas.getContext('2d', { alpha: false });
      if (!this.context) throw new Error('Canvas rendering is unavailable.');
    }

    prepare(cloud) {
      if (cloud.software) return cloud.software;
      const input = new Float32Array(cloud.data);
      const color = new Uint8Array(cloud.data);
      const stride = Math.max(1, Math.ceil(cloud.count / 70000));
      const count = Math.ceil(cloud.count / stride);
      const positions = new Float32Array(count * 3);
      const colors = new Uint32Array(count);
      const cp = Math.cos(cloud.pitchRadians), sp = Math.sin(cloud.pitchRadians);
      const cy = Math.cos(cloud.yawRadians), sy = Math.sin(cloud.yawRadians);
      const cr = Math.cos(cloud.rollRadians), sr = Math.sin(cloud.rollRadians);
      for (let i = 0, j = 0; i < cloud.count; i += stride, j += 1) {
        const x = input[i * 4], y = input[i * 4 + 1] * cloud.verticalFlip, z = input[i * 4 + 2];
        const xx = x * cy + z * sy, zz = -x * sy + z * cy;
        const yy = y * cp - zz * sp, zzz = y * sp + zz * cp;
        positions[j * 3] = (xx * cr - yy * sr) * cloud.displayScale;
        positions[j * 3 + 1] = (xx * sr + yy * cr) * cloud.displayScale;
        positions[j * 3 + 2] = zzz * cloud.displayScale;
        const r = Math.round(color[i * 16 + 12] * .965 + 255 * .035);
        const g = Math.round(color[i * 16 + 13] * .965 + 255 * .035);
        const b = Math.round(color[i * 16 + 14] * .965 + 255 * .035);
        colors[j] = (255 << 24) | (b << 16) | (g << 8) | r;
      }
      cloud.software = { positions, colors, count };
      return cloud.software;
    }

    draw(clouds, view, rects) {
      const width = this.canvas.width, height = this.canvas.height;
      if (!this.frame || this.frame.width !== width || this.frame.height !== height) {
        this.frame = this.context.createImageData(width, height);
        this.pixels = new Uint32Array(this.frame.data.buffer);
        this.depth = new Float32Array(width * height);
      }
      const pixels = this.pixels, depth = this.depth;
      pixels.fill(0xfff6f4f3);
      depth.fill(Infinity);
      rects.forEach(([left, bottom, panelWidth, panelHeight], panel) => {
        const top = height - bottom - panelHeight;
        const right = left + panelWidth, lower = top + panelHeight;
        for (let y = top; y < lower; y += 1) pixels.fill(0xffffffff, y * width + left, y * width + right);
        const aspect = panelWidth / panelHeight;
        const f = 1 / (Math.tan(43 * Math.PI / 360) * Math.max(1, 1.18 / aspect));
        const fx = f / aspect;
        const { positions, colors, count } = this.prepare(clouds[panel]);
        for (let i = 0; i < count; i += 1) {
          const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
          const vx = view[0] * x + view[4] * y + view[8] * z + view[12];
          const vy = view[1] * x + view[5] * y + view[9] * z + view[13];
          const distance = -(view[2] * x + view[6] * y + view[10] * z + view[14]);
          if (distance <= .05 || distance >= 80) continue;
          const px = left + Math.floor((fx * vx / distance + 1) * panelWidth * .5);
          const py = top + Math.floor((1 - f * vy / distance) * panelHeight * .5);
          if (px < left || px >= right || py < top || py >= lower) continue;
          for (let dy = 0; dy < 2 && py + dy < lower; dy += 1) {
            for (let dx = 0; dx < 2 && px + dx < right; dx += 1) {
              const offset = (py + dy) * width + px + dx;
              if (distance < depth[offset]) {
                depth[offset] = distance;
                pixels[offset] = colors[i];
              }
            }
          }
        }
      });
      this.context.putImageData(this.frame, 0, 0);
    }
  }
  window.R0SoftwarePointCloudRenderer = SoftwarePointCloudRenderer;
})();
