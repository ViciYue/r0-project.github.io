(() => {
  const root = document.querySelector('[data-pointcloud-viewer]');
  if (!root) return;

  const canvas = root.querySelector('[data-pointcloud-canvas]');
  const loading = root.querySelector('[data-pointcloud-loading]');
  const loadingText = loading?.querySelector('span');
  const error = root.querySelector('[data-pointcloud-error]');
  const resetButton = root.querySelector('[data-pointcloud-reset]');
  const manifestUrl = root.dataset.manifest;

  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    depth: true,
    powerPreference: 'high-performance',
  }) || canvas.getContext('webgl', {
    alpha: false,
    antialias: true,
    depth: true,
    powerPreference: 'high-performance',
  });

  if (!gl) {
    loading?.classList.add('is-complete');
    if (error) error.hidden = false;
    return;
  }

  const DEFAULT_CAMERA = Object.freeze({
    yaw: -0.72,
    pitch: -0.28,
    distance: 3.7,
    target: [0, 0, 0],
  });

  const camera = {
    yaw: DEFAULT_CAMERA.yaw,
    pitch: DEFAULT_CAMERA.pitch,
    distance: DEFAULT_CAMERA.distance,
    target: [...DEFAULT_CAMERA.target],
  };

  let program;
  let positionLocation;
  let colorLocation;
  let projectionLocation;
  let viewLocation;
  let pointSizeLocation;
  let clouds = [];
  let initialized = false;
  let loaded = false;
  let renderQueued = false;
  let drag = null;

  const vertexSource = `
    attribute vec3 aPosition;
    attribute vec4 aColor;
    uniform mat4 uProjection;
    uniform mat4 uView;
    uniform float uPointSize;
    varying vec3 vColor;

    void main() {
      gl_Position = uProjection * uView * vec4(aPosition, 1.0);
      gl_PointSize = uPointSize;
      vColor = mix(aColor.rgb, vec3(1.0), 0.035);
    }
  `;

  const fragmentSource = `
    precision mediump float;
    varying vec3 vColor;

    void main() {
      gl_FragColor = vec4(vColor, 1.0);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(message || 'Shader compilation failed.');
    }
    return shader;
  }

  function createProgram() {
    const vertex = compileShader(gl.VERTEX_SHADER, vertexSource);
    const fragment = compileShader(gl.FRAGMENT_SHADER, fragmentSource);
    const nextProgram = gl.createProgram();
    gl.attachShader(nextProgram, vertex);
    gl.attachShader(nextProgram, fragment);
    gl.linkProgram(nextProgram);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(nextProgram, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(nextProgram);
      gl.deleteProgram(nextProgram);
      throw new Error(message || 'Shader linking failed.');
    }
    return nextProgram;
  }

  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    const rangeInv = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (near + far) * rangeInv, -1,
      0, 0, near * far * rangeInv * 2, 0,
    ]);
  }

  function subtract(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function normalize(v) {
    const length = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / length, v[1] / length, v[2] / length];
  }

  function cameraEye() {
    const ring = Math.cos(camera.pitch) * camera.distance;
    return [
      camera.target[0] + Math.sin(camera.yaw) * ring,
      camera.target[1] + Math.sin(camera.pitch) * camera.distance,
      camera.target[2] + Math.cos(camera.yaw) * ring,
    ];
  }

  function lookAt(eye, target, up) {
    const z = normalize(subtract(eye, target));
    const x = normalize(cross(up, z));
    const y = cross(z, x);
    return new Float32Array([
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
    ]);
  }

  function resizeCanvas() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width === width && canvas.height === height) return false;
    canvas.width = width;
    canvas.height = height;
    return true;
  }

  function panelRects(width, height) {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    const gap = Math.round(14 * ratio);
    const leftWidth = Math.floor((width - gap) / 2);
    const rightWidth = width - gap - leftWidth;
    const bottomHeight = Math.floor((height - gap) / 2);
    const topHeight = height - gap - bottomHeight;
    return [
      [0, bottomHeight + gap, leftWidth, topHeight],
      [leftWidth + gap, bottomHeight + gap, rightWidth, topHeight],
      [0, 0, leftWidth, bottomHeight],
      [leftWidth + gap, 0, rightWidth, bottomHeight],
    ];
  }

  function draw() {
    renderQueued = false;
    if (!loaded) return;
    resizeCanvas();

    const width = canvas.width;
    const height = canvas.height;
    const rects = panelRects(width, height);
    const eye = cameraEye();
    const view = lookAt(eye, camera.target, [0, -1, 0]);
    const pointSize = Math.max(1.2, Math.min(window.devicePixelRatio || 1, 1.5) * 1.12);

    gl.enable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.clearColor(0.953, 0.957, 0.965, 1);
    gl.viewport(0, 0, width, height);
    gl.scissor(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniformMatrix4fv(viewLocation, false, view);
    gl.uniform1f(pointSizeLocation, pointSize);

    rects.forEach((rect, index) => {
      const [x, y, panelWidth, panelHeight] = rect;
      gl.viewport(x, y, panelWidth, panelHeight);
      gl.scissor(x, y, panelWidth, panelHeight);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const projection = perspective(43 * Math.PI / 180, panelWidth / panelHeight, 0.05, 80);
      gl.uniformMatrix4fv(projectionLocation, false, projection);
      gl.bindBuffer(gl.ARRAY_BUFFER, clouds[index].buffer);
      gl.enableVertexAttribArray(positionLocation);
      gl.vertexAttribPointer(positionLocation, 3, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(colorLocation);
      gl.vertexAttribPointer(colorLocation, 4, gl.UNSIGNED_BYTE, true, 16, 12);
      gl.drawArrays(gl.POINTS, 0, clouds[index].count);
    });

    gl.disable(gl.SCISSOR_TEST);
  }

  function requestDraw() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(draw);
  }

  function resetCamera() {
    camera.yaw = DEFAULT_CAMERA.yaw;
    camera.pitch = DEFAULT_CAMERA.pitch;
    camera.distance = DEFAULT_CAMERA.distance;
    camera.target = [...DEFAULT_CAMERA.target];
    requestDraw();
  }

  function updateLoading(completed, total) {
    if (loadingText) loadingText.textContent = `Loading Sun Temple · ${completed} / ${total}`;
  }

  async function fetchCloud(baseUrl, method, completed, total) {
    const cloudUrl = new URL(method.file, baseUrl);
    cloudUrl.search = baseUrl.search;
    const response = await fetch(cloudUrl);
    if (!response.ok) throw new Error(`${method.label}: HTTP ${response.status}`);
    const data = await response.arrayBuffer();
    if (data.byteLength !== method.pointCount * 16) {
      throw new Error(`${method.label}: invalid point-cloud payload.`);
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    completed.count += 1;
    updateLoading(completed.count, total);
    return { buffer, count: method.pointCount, label: method.label };
  }

  async function initialize() {
    if (initialized) return;
    initialized = true;

    try {
      program = createProgram();
      positionLocation = gl.getAttribLocation(program, 'aPosition');
      colorLocation = gl.getAttribLocation(program, 'aColor');
      projectionLocation = gl.getUniformLocation(program, 'uProjection');
      viewLocation = gl.getUniformLocation(program, 'uView');
      pointSizeLocation = gl.getUniformLocation(program, 'uPointSize');

      const manifestResponse = await fetch(manifestUrl);
      if (!manifestResponse.ok) throw new Error(`Manifest: HTTP ${manifestResponse.status}`);
      const manifest = await manifestResponse.json();
      const baseUrl = new URL(manifestUrl, window.location.href);
      const completed = { count: 0 };
      updateLoading(0, manifest.methods.length);
      clouds = await Promise.all(
        manifest.methods.map((method) => fetchCloud(baseUrl, method, completed, manifest.methods.length))
      );
      loaded = true;
      root.dataset.loaded = 'true';
      loading?.classList.add('is-complete');
      requestDraw();
    } catch (reason) {
      console.error('Point-cloud viewer failed:', reason);
      loading?.classList.add('is-complete');
      if (error) error.hidden = false;
      root.dataset.loaded = 'error';
    }
  }

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 2) return;
    canvas.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      mode: event.button === 2 || event.shiftKey ? 'pan' : 'rotate',
    };
    canvas.classList.add('is-dragging');
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;

    if (drag.mode === 'rotate') {
      camera.yaw -= dx * 0.006;
      camera.pitch = Math.max(-1.32, Math.min(1.32, camera.pitch - dy * 0.006));
    } else {
      const eye = cameraEye();
      const forward = normalize(subtract(camera.target, eye));
      const right = normalize(cross(forward, [0, -1, 0]));
      const screenUp = normalize(cross(right, forward));
      const amount = camera.distance * 0.00125;
      for (let axis = 0; axis < 3; axis += 1) {
        camera.target[axis] += right[axis] * -dx * amount + screenUp[axis] * dy * amount;
      }
    }
    requestDraw();
  });

  function endDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    drag = null;
    canvas.classList.remove('is-dragging');
  }

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    camera.distance *= Math.exp(event.deltaY * 0.0011);
    camera.distance = Math.max(1.35, Math.min(11, camera.distance));
    requestDraw();
  }, { passive: false });

  canvas.addEventListener('dblclick', resetCamera);
  resetButton?.addEventListener('click', resetCamera);

  const resizeObserver = new ResizeObserver(() => requestDraw());
  resizeObserver.observe(canvas);

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      initialize();
    }, { rootMargin: '320px 0px' });
    observer.observe(root);
  } else {
    initialize();
  }

  window.__r0PointCloudViewer = {
    get loaded() { return loaded; },
    get camera() { return { ...camera, target: [...camera.target] }; },
    reset: resetCamera,
  };
})();
