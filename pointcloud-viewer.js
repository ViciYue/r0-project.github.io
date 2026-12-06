(() => {
  const root = document.querySelector('[data-pointcloud-viewer]');
  if (!root) return;

  let canvas = root.querySelector('[data-pointcloud-canvas]');
  const loading = root.querySelector('[data-pointcloud-loading]');
  const loadingText = loading?.querySelector('span');
  const error = root.querySelector('[data-pointcloud-error]');
  const resetButton = root.querySelector('[data-pointcloud-reset]');
  const sceneButtons = [...document.querySelectorAll('[data-pointcloud-scene]')];
  const panelLabels = [...root.querySelectorAll('.pointcloud-labels span')];
  const inputStrip = root.querySelector('[data-pointcloud-input-strip]');
  const inputCount = root.querySelector('[data-pointcloud-input-count]');
  const sceneCaption = root.querySelector('[data-pointcloud-scene-caption]');
  let manifestUrl = root.dataset.manifest;
  let currentScene = root.dataset.scene || 'Sun Temple';
  const requestedScene = new URLSearchParams(window.location.search).get('scene');
  const sceneKey = ['sun-temple', 'pool-terrace'].includes(requestedScene) ? 'panoramic-courtyard' : requestedScene === 'eth3d-office' ? '7scenes-office' : requestedScene;
  const requestedSceneButton = sceneButtons.find((button) => button.dataset.sceneKey === sceneKey);
  if (requestedSceneButton) {
    manifestUrl = requestedSceneButton.dataset.manifest || manifestUrl;
    currentScene = requestedSceneButton.dataset.scene || currentScene;
    sceneButtons.forEach((button) => button.setAttribute('aria-pressed', String(button === requestedSceneButton)));
  }

  let gl = canvas.getContext('webgl2', {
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

  let software = null;
  if (!gl) {
    try {
      software = new window.R0SoftwarePointCloudRenderer(canvas);
    } catch (reason) {
      loading?.classList.add('is-complete');
      if (error) { error.hidden = false; error.title = String(reason); }
      root.dataset.loaded = 'error';
      return;
    }
  }
  root.dataset.renderer = gl ? 'webgl' : 'canvas2d';

  const DEFAULT_CAMERA = Object.freeze({
    yaw: -0.72,
    pitch: -0.28,
    distance: 3.7,
    target: [0, 0, 0],
  });

  let homeCamera = DEFAULT_CAMERA;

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
  let pitchLocation;
  let yawLocation;
  let scaleLocation;
  let rollLocation;
  let verticalFlipLocation;
  let clouds = [];
  let initialized = false;
  let loaded = false;
  let renderQueued = false;
  let drag = null;
  let sceneRequest = 0;

  const vertexSource = `
    attribute vec3 aPosition;
    attribute vec4 aColor;
    uniform mat4 uProjection;
    uniform mat4 uView;
    uniform float uPointSize;
    uniform float uPitchRadians;
    uniform float uYawRadians;
    uniform float uModelScale;
    uniform float uRollRadians;
    uniform float uVerticalFlip;
    varying vec3 vColor;

    void main() {
      float pitchCosine = cos(uPitchRadians);
      float pitchSine = sin(uPitchRadians);
      float yawCosine = cos(uYawRadians);
      float yawSine = sin(uYawRadians);
      vec3 correctedPosition = vec3(aPosition.x, aPosition.y * uVerticalFlip, aPosition.z);
      vec3 yawedPosition = vec3(
        correctedPosition.x * yawCosine + correctedPosition.z * yawSine,
        correctedPosition.y,
        -correctedPosition.x * yawSine + correctedPosition.z * yawCosine
      );
      vec3 pitchedPosition = vec3(
        yawedPosition.x,
        yawedPosition.y * pitchCosine - yawedPosition.z * pitchSine,
        yawedPosition.y * pitchSine + yawedPosition.z * pitchCosine
      );
      float rollCosine = cos(uRollRadians);
      float rollSine = sin(uRollRadians);
      vec3 orientedPosition = vec3(
        pitchedPosition.x * rollCosine - pitchedPosition.y * rollSine,
        pitchedPosition.x * rollSine + pitchedPosition.y * rollCosine,
        pitchedPosition.z
      );
      gl_Position = uProjection * uView * vec4(orientedPosition * uModelScale, 1.0);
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
    if (software) {
      software.draw(clouds, view, rects);
      return;
    }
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

      const aspect = panelWidth / panelHeight;
      const fov = 2 * Math.atan(Math.tan(43 * Math.PI / 360) * Math.max(1, 1.18 / aspect));
      const projection = perspective(fov, aspect, 0.05, 80);
      gl.uniformMatrix4fv(projectionLocation, false, projection);
      gl.uniform1f(pitchLocation, clouds[index].pitchRadians);
      gl.uniform1f(yawLocation, clouds[index].yawRadians);
      gl.uniform1f(scaleLocation, clouds[index].displayScale);
      gl.uniform1f(rollLocation, clouds[index].rollRadians);
      gl.uniform1f(verticalFlipLocation, clouds[index].verticalFlip);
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
    camera.yaw = homeCamera.yaw;
    camera.pitch = homeCamera.pitch;
    camera.distance = homeCamera.distance;
    camera.target = [...homeCamera.target];
    requestDraw();
  }

  function updateLoading(completed, total) {
    if (loadingText) loadingText.textContent = `Loading ${currentScene} · ${completed} / ${total}`;
  }

  function updateSceneMetadata(manifest, baseUrl) {
    panelLabels.forEach((label, index) => {
      label.textContent = manifest.methods[index]?.label || '';
    });
    if (sceneCaption) sceneCaption.textContent = `${manifest.scene} · ${manifest.dataset || ''}`.replace(/ · $/, '');
    if (inputCount) inputCount.textContent = manifest.sourceViewCount > manifest.inputViews.length
      ? `${manifest.inputViews.length} of ${manifest.sourceViewCount} ${manifest.inputLabel || 'input views'}`
      : `${manifest.inputViews.length} ${manifest.inputLabel || 'input views'}`;
    if (!inputStrip) return;
    inputStrip.replaceChildren(...manifest.inputViews.map((view, index) => {
      const figure = document.createElement('figure');
      const image = document.createElement('img');
      image.src = new URL(view, baseUrl).href;
      image.alt = `${manifest.scene} input view ${index + 1}`;
      image.loading = 'lazy';
      image.decoding = 'async';
      figure.append(image);
      return figure;
    }));
  }

  async function fetchCloud(baseUrl, method, completed, total) {
    const cloudUrl = new URL(method.file, baseUrl);
    cloudUrl.search = baseUrl.search;
    const response = await fetch(cloudUrl, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${method.label}: HTTP ${response.status}`);
    const data = await response.arrayBuffer();
    if (data.byteLength !== method.pointCount * 16) {
      throw new Error(`${method.label}: invalid point-cloud payload.`);
    }
    let buffer = null;
    if (gl) {
      buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    }
    completed.count += 1;
    updateLoading(completed.count, total);
    return {
      buffer,
      data,
      count: method.pointCount,
      label: method.label,
      pitchRadians: (Number(method.pitchDegrees) || 0) * Math.PI / 180,
      yawRadians: (Number(method.yawDegrees) || 0) * Math.PI / 180,
      displayScale: Number(method.displayScale) || 1,
      rollRadians: (Number(method.rollDegrees) || 0) * Math.PI / 180,
      verticalFlip: method.verticalFlip ? -1 : 1,
    };
  }

  async function initialize() {
    if (initialized) return;
    initialized = true;

    try {
      if (gl) {
        try {
          program = createProgram();
          positionLocation = gl.getAttribLocation(program, 'aPosition');
          colorLocation = gl.getAttribLocation(program, 'aColor');
          projectionLocation = gl.getUniformLocation(program, 'uProjection');
          viewLocation = gl.getUniformLocation(program, 'uView');
          pointSizeLocation = gl.getUniformLocation(program, 'uPointSize');
          pitchLocation = gl.getUniformLocation(program, 'uPitchRadians');
          yawLocation = gl.getUniformLocation(program, 'uYawRadians');
          scaleLocation = gl.getUniformLocation(program, 'uModelScale');
          rollLocation = gl.getUniformLocation(program, 'uRollRadians');
          verticalFlipLocation = gl.getUniformLocation(program, 'uVerticalFlip');
        } catch (reason) {
          console.warn('Using software point-cloud rendering:', reason);
          activateSoftware();
        }
      }

      await loadScene(manifestUrl, currentScene);
    } catch (reason) {
      console.error('Point-cloud viewer failed:', reason);
      loading?.classList.add('is-complete');
      showSceneError(reason);
      root.dataset.loaded = 'error';
    }
  }

  async function loadScene(nextManifestUrl, sceneName) {
    const request = ++sceneRequest;
    currentScene = sceneName;
    loaded = false;
    root.dataset.loaded = 'loading';
    error?.setAttribute('hidden', '');
    loading?.classList.remove('is-complete');

    try {
      const manifestResponse = await fetch(nextManifestUrl, { cache: 'no-cache' });
      if (!manifestResponse.ok) throw new Error(`Manifest: HTTP ${manifestResponse.status}`);
      const manifest = await manifestResponse.json();
      const baseUrl = new URL(nextManifestUrl, window.location.href);
      const completed = { count: 0 };
      if (request !== sceneRequest) return;
      updateLoading(0, manifest.methods.length);
      const nextClouds = await Promise.all(
        manifest.methods.map((method) => fetchCloud(baseUrl, method, completed, manifest.methods.length))
      );
      if (request !== sceneRequest) {
        nextClouds.forEach((cloud) => gl?.deleteBuffer(cloud.buffer));
        return;
      }
      clouds.forEach((cloud) => gl?.deleteBuffer(cloud.buffer));
      clouds = nextClouds;
      manifestUrl = nextManifestUrl;
      root.dataset.scene = sceneName;
      homeCamera = manifest.camera || DEFAULT_CAMERA;
      canvas.setAttribute('aria-label', `Synchronized interactive comparison of four ${manifest.scene} point-cloud reconstructions`);
      updateSceneMetadata(manifest, baseUrl);
      loaded = true;
      root.dataset.loaded = 'true';
      loading?.classList.add('is-complete');
      resetCamera();
    } catch (reason) {
      if (request !== sceneRequest) return;
      console.error('Point-cloud scene failed:', reason);
      loading?.classList.add('is-complete');
      showSceneError(reason);
      root.dataset.loaded = 'error';
    }
  }

  function showSceneError(reason) {
    if (!error) return;
    error.hidden = false;
    error.textContent = window.location.protocol === 'file:'
      ? 'Open this page through a local web server to load the interactive scenes.'
      : 'This scene could not be loaded. Select the scene again to retry.';
    error.title = String(reason?.message || reason);
  }

  function activateSoftware() {
    if (software) return;
    const previous = canvas;
    canvas = previous.cloneNode(false);
    previous.replaceWith(canvas);
    gl = null;
    software = new window.R0SoftwarePointCloudRenderer(canvas);
    root.dataset.renderer = 'canvas2d';
    bindCanvasControls();
    resizeObserver.unobserve(previous);
    resizeObserver.observe(canvas);
    requestDraw();
  }

  function bindCanvasControls() {
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      activateSoftware();
    });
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
  }
  bindCanvasControls();
  resetButton?.addEventListener('click', resetCamera);

  sceneButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const nextManifest = button.dataset.manifest;
      const nextScene = button.dataset.scene;
      if (!nextManifest || !nextScene || (button.getAttribute('aria-pressed') === 'true' && root.dataset.loaded !== 'error')) return;
      sceneButtons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
      loadScene(nextManifest, nextScene);
    });
  });

  const resizeObserver = new ResizeObserver(() => requestDraw());
  resizeObserver.observe(canvas);

  if (requestedScene) {
    initialize();
  } else if ('IntersectionObserver' in window) {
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
