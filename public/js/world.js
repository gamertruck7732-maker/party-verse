// Renderer, scene, sky, lights and the third-person camera rig.
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Sky } from 'three/addons/objects/Sky.js';

// Final colour grade: gentle S-curve, a touch more saturation, vignette, a hint of lens fringing and film grain.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, vig: { value: 0.32 }, fringe: { value: 0.0015 }, grain: { value: 0.025 }, sat: { value: 1.08 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, vig, fringe, grain, sat; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
    void main(){
      vec2 d = vUv - .5; float r = dot(d, d);
      vec3 c = vec3(texture2D(tDiffuse, vUv - d * fringe * r * 8.).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + d * fringe * r * 8.).b);
      float l = dot(c, vec3(.2126, .7152, .0722));
      c = mix(vec3(l), c, sat);
      c = mix(c, c * c * (3. - 2. * c), .18);            // soft contrast curve
      c *= 1. - vig * smoothstep(.12, .75, r * 1.6);
      c += (hash(vUv * 917.) - .5) * grain;
      gl_FragColor = vec4(c, 1.);
    }`,
};
// Quality presets. 'auto' becomes high on computers and balanced on phones and tablets.
export const PRESETS = {
  ultra:    { label: 'Ultra',    pr: 2,    msaa: 4, bloom: 0.6,  grade: true,  shadow: 4096, span: 70, env: true,  clouds: true,  fps: 0 },
  high:     { label: 'High',     pr: 1.5,  msaa: 4, bloom: 0.5,  grade: true,  shadow: 2048, span: 55, env: true,  clouds: true,  fps: 0 },
  balanced: { label: 'Balanced', pr: 1.25, msaa: 2, bloom: 0,    grade: false, shadow: 1024, span: 42, env: true,  clouds: true,  fps: 0 },
  saver:    { label: 'Battery saver', pr: 0.85, msaa: 0, bloom: 0, grade: false, shadow: 0, span: 0, env: false, clouds: false, fps: 30 },
};

export class World {
  constructor(container) {
    // Phones/tablets: cap resolution and shadow detail so the game stays smooth and cool.
    this.mobile = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.mobile || devicePixelRatio < 2, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.mobile ? 1.5 : 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xbfe3ff, 90, 320);
    this.camera = new THREE.PerspectiveCamera(innerWidth < innerHeight ? 72 : 62, innerWidth / innerHeight, 0.1, 900);
    this.camera.position.set(0, 6, 12);

    // sky dome with vertical gradient
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x5aa9ff) }, mid: { value: new THREE.Color(0xbfe3ff) }, bot: { value: new THREE.Color(0xffd6f0) } },
      vertexShader: 'varying vec3 vp; void main(){ vp = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vp;
        void main(){ float h = vp.y; vec3 c = h > 0. ? mix(mid, top, pow(h, .6)) : mix(mid, bot, pow(-h, .5)); gl_FragColor = vec4(c,1.); }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), skyMat);
    this.scene.add(this.sky);
    this.skyUniforms = skyMat.uniforms;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xb08cff, 1.25);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 2.1);
    this.sun.position.set(30, 60, 20);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 160;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);

    this.clouds = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.92 });
    const puff = new THREE.SphereGeometry(1, 12, 8);
    for (let i = 0; i < (this.mobile ? 24 : 46); i++) {
      const c = new THREE.Group();
      const n = 3 + Math.floor(Math.random() * 4);
      for (let j = 0; j < n; j++) {
        const m = new THREE.Mesh(puff, cloudMat);
        const s = 3 + Math.random() * 5;
        m.scale.set(s, s * 0.6, s);
        m.position.set(j * 4 - n * 2, Math.random() * 2, Math.random() * 4);
        c.add(m);
      }
      const a = Math.random() * Math.PI * 2, r = 90 + Math.random() * 220;
      c.position.set(Math.cos(a) * r, -40 - Math.random() * 60 + (Math.random() < 0.4 ? 90 : 0), Math.sin(a) * r);
      c.userData.speed = 0.5 + Math.random();
      this.clouds.add(c);
    }
    this.scene.add(this.clouds);

    this.camTarget = new THREE.Vector3();
    this.camDist = 9;
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.fov = innerWidth < innerHeight ? 72 : 62;   // wider view when the phone is upright
      if (this.shift) { const px = this.shift; this.shift = null; this.setShift(px); }
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
      this.composer?.setSize(innerWidth, innerHeight);
      this.bloom?.resolution.set(innerWidth / 2, innerHeight / 2);
    });
  }
  // Shift the rendered image sideways (px) without changing where the camera looks.
  setShift(px) {
    if (px === this.shift) return;
    this.shift = px;
    if (px) this.camera.setViewOffset(innerWidth, innerHeight, px, 0, innerWidth, innerHeight);
    else this.camera.clearViewOffset();
  }
  // Graphics quality: 'auto' | 'ultra' | 'high' | 'balanced' | 'saver'
  setQuality(q) {
    if (q === 'low') q = 'saver';
    const key = q === 'auto' || !PRESETS[q] ? (this.autoKey || (this.mobile ? 'balanced' : 'high')) : q;
    const P = this.preset = PRESETS[key];
    this.quality = q; this.qualityKey = key;
    const dpr = devicePixelRatio || 1;
    const scale = q === 'auto' ? (this.prScale || 1) : 1;      // Auto also lowers the resolution a little when frames are slow
    this.renderer.setPixelRatio((key === 'saver' ? Math.min(1, dpr * 0.85) : Math.min(dpr, P.pr)) * scale);
    this.renderer.setSize(innerWidth, innerHeight);
    // shadows
    this.sun.castShadow = P.shadow > 0;
    if (P.shadow) {
      if (this.sun.shadow.mapSize.x !== P.shadow) { this.sun.shadow.mapSize.set(P.shadow, P.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
      const span = this.cityMode ? P.span * 1.35 : P.span;
      const sc = this.sun.shadow.camera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.far = this.cityMode ? 520 : 220; sc.updateProjectionMatrix();
      this.sun.shadow.bias = this.cityMode ? -0.0003 : -0.0005; this.sun.shadow.normalBias = this.cityMode ? 0.04 : 0;
      this.sun.shadow.radius = key === 'ultra' ? 3 : 2;
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.clouds.visible = P.clouds && !this.cityMode;
    if (this.cityMode) { const F = { ultra: [150, 740], high: [130, 615], balanced: this.mobile ? [85, 400] : [100, 480], saver: [60, 320] }[key]; this.scene.fog.near = F[0]; this.scene.fog.far = F[1]; }
    else { this.scene.fog.near = key === 'saver' ? 60 : 90; this.scene.fog.far = key === 'saver' ? 220 : key === 'ultra' ? 420 : 320; }
    // reflections from the sky
    this.useEnv = P.env; this.refreshEnv();
    // post-processing chain
    if (this.composer) { this.composer.dispose?.(); this.composer = null; }
    if (P.bloom || P.grade) {
      const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: P.msaa });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(innerWidth, innerHeight);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      // ambient occlusion: soft contact shadows where walls meet pavements and cars meet roads (Ultra, in the city)
      this.ao = null;
      if (this.cityMode && key === 'ultra') { try { this.ao = new GTAOPass(this.scene, this.camera, innerWidth, innerHeight); this.ao.blendIntensity = 0.85; this.ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 2, scale: 1 }); this.composer.addPass(this.ao); } catch (e) { this.ao = null; } }
      if (P.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), this.cityMode ? P.bloom * 0.35 : P.bloom, 0.55, this.cityMode ? 0.95 : 0.88); this.composer.addPass(this.bloom); }
      this.composer.addPass(new OutputPass());
      if (P.grade) { this.grade = new ShaderPass(GradeShader); if (key !== 'ultra') this.grade.uniforms.fringe.value = 0; this.composer.addPass(this.grade); }
    }
    this.frameGap = P.fps ? 1000 / P.fps : 0; this.lastFrame = 0;
  }
  // Battery saver caps the frame rate: returns true when this animation frame should be skipped.
  skipFrame(now = performance.now()) {
    if (!this.frameGap) return false;
    if (now - this.lastFrame < this.frameGap - 2) return true;
    this.lastFrame = now; return false;
  }
  // Image-based lighting: bake the current sky into an environment map so paint and glass reflect it.
  refreshEnv() {
    if (!this.useEnv) { this.scene.environment = null; return; }
    if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const s = new THREE.Scene(); const src = this.cityMode && this.realSky ? this.realSky : this.sky; const sky = src.clone(); sky.material = src.material; s.add(sky);
    const rt = this.pmrem.fromScene(s, 0.02, 0.1, 900);
    this.envRT?.dispose(); this.envRT = rt;
    this.scene.environment = rt.texture; this.scene.environmentIntensity = 0.7;
  }
  // City Drive: a physical sky (Rayleigh and Mie scattering), a real sun angle, and haze into the distance
  setCityMode(on) {
    if (!!on === !!this.cityMode) return;
    this.cityMode = !!on;
    if (on) {
      if (!this.realSky) {
        const s = new Sky(); s.scale.setScalar(20000); s.frustumCulled = false;
        const u = s.material.uniforms; u.turbidity.value = 4.5; u.rayleigh.value = 1.25; u.mieCoefficient.value = 0.0045; u.mieDirectionalG.value = 0.82;
        this.realSky = s;
      }
      const elev = 34 * Math.PI / 180, az = 205 * Math.PI / 180;
      this.sunDir = new THREE.Vector3(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az));
      this.realSky.material.uniforms.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
      this.saved = { fog: this.scene.fog.color.clone(), hemi: [this.hemi.color.clone(), this.hemi.groundColor.clone(), this.hemi.intensity], sun: [this.sun.color.clone(), this.sun.intensity], exp: this.renderer.toneMappingExposure };
      this.scene.add(this.realSky); this.sky.visible = false; this.clouds.visible = false;
      this.scene.fog.color.set('#bccadb');
      this.hemi.color.set('#cfe0f3'); this.hemi.groundColor.set('#6f675e'); this.hemi.intensity = 0.8;
      this.sun.color.set('#fff1de'); this.sun.intensity = 3.6;
      this.renderer.toneMappingExposure = 0.6;
      this.camera.far = 3000;
    } else {
      this.realSky?.removeFromParent(); this.sky.visible = true;
      if (this.saved) { this.scene.fog.color.copy(this.saved.fog); this.hemi.color.copy(this.saved.hemi[0]); this.hemi.groundColor.copy(this.saved.hemi[1]); this.hemi.intensity = this.saved.hemi[2]; this.sun.color.copy(this.saved.sun[0]); this.sun.intensity = this.saved.sun[1]; this.renderer.toneMappingExposure = this.saved.exp; }
      this.camera.far = 900; this.sunDir = null;
    }
    this.camera.updateProjectionMatrix();
    this.setQuality(this.quality || 'auto');
  }
  setTheme(top, mid, bot) {
    if (this.cityMode) return;
    this.skyUniforms.top.value.set(top); this.skyUniforms.mid.value.set(mid); this.skyUniforms.bot.value.set(bot);
    this.scene.fog.color.set(mid);
    if (this.useEnv) this.refreshEnv();
  }
  // Orbit camera around a target point.
  follow(target, yaw, pitch, dist, dt, levelColliders = null) {
    this.camTarget.lerp(new THREE.Vector3(target.x, target.y + 1.4, target.z), 1 - Math.exp(-dt * 10));
    this.camDist += (dist - this.camDist) * Math.min(1, dt * 5);
    const d = this.camDist;
    const off = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d + 1, Math.cos(yaw) * Math.cos(pitch) * d);
    this.camera.position.copy(this.camTarget).add(off);
    this.camera.lookAt(this.camTarget);
    if (this.sunDir) { this.sun.position.set(target.x + this.sunDir.x * 260, target.y + this.sunDir.y * 260, target.z + this.sunDir.z * 260); this.realSky?.position.copy(this.camera.position); }
    else this.sun.position.set(target.x + 30, target.y + 60, target.z + 20);
    this.sun.target.position.set(target.x, target.y, target.z);
    void levelColliders;
  }
  update(dt) {
    if (this.grade) this.grade.uniforms.time.value = (this.grade.uniforms.time.value + dt) % 100;
    for (const c of this.clouds.children) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 320) c.position.x = -320;
    }
  }
  // Auto graphics: watch how fast frames really are and step down when the device can't keep up —
  // first a slightly lower resolution, then a lower preset (High → Balanced → Battery saver). Never steps back up a preset.
  adapt(now = performance.now()) {
    if (this.quality !== 'auto') return;
    const dt = now - (this.lastR || now); this.lastR = now;
    if (dt <= 0 || dt > 400) return;                         // the tab was hidden or a big load just happened
    this.ft = this.ft ? this.ft * 0.94 + dt * 0.06 : dt;
    this.adaptT = (this.adaptT || 0) + dt; if (this.adaptT < 2500 || (this.adaptGrace || 0) > now) return; this.adaptT = 0;
    const target = this.frameGap ? 30 : 60, fps = 1000 / this.ft, s = this.prScale || 1;
    const settle = () => { this.adaptGrace = now + 3000; this.ft = 0; };
    if (fps < target * 0.68) {
      if (s > 0.78) { this.prScale = +(s - 0.1).toFixed(2); this.applyScale(); }
      else if (this.qualityKey !== 'saver') { this.autoKey = this.qualityKey === 'ultra' || this.qualityKey === 'high' ? 'balanced' : 'saver'; this.prScale = 0.88; this.setQuality('auto'); console.info('[graphics] auto ->', this.autoKey); }
      settle();
    } else if (fps > target * 0.95 && s < 1) { this.prScale = Math.min(1, +(s + 0.08).toFixed(2)); this.applyScale(); settle(); }
  }
  applyScale() {   // just the resolution: cheap, no rebuilding of effects
    const P = this.preset, dpr = devicePixelRatio || 1;
    this.renderer.setPixelRatio((this.qualityKey === 'saver' ? Math.min(1, dpr * 0.85) : Math.min(dpr, P.pr)) * (this.prScale || 1));
    this.renderer.setSize(innerWidth, innerHeight);
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(innerWidth, innerHeight); }
  }
  render() {
    this.adapt();
    if (this.beforeRender) this.beforeRender();
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    if (this.extraViews) this.extraViews();
  }
  // extra camera views drawn on top of the frame (car cameras). rects are CSS pixels from the top-left.
  renderViews(views) {
    const R = this.renderer, el = R.domElement, H = el.clientHeight, auto = R.shadowMap.autoUpdate;
    R.shadowMap.autoUpdate = false; R.setScissorTest(true);
    for (const { cam, x, y, w, h } of views) { const vy = H - y - h; R.setViewport(x, vy, w, h); R.setScissor(x, vy, w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); R.render(this.scene, cam); }
    R.setScissorTest(false); R.setViewport(0, 0, el.clientWidth, H); R.shadowMap.autoUpdate = auto;
  }
  // draw a camera's view into a 2D canvas (used by the phone's live car cameras). Call before the main frame.
  snapshotTo(cam, canvas) {
    const R = this.renderer, el = R.domElement, pr = R.getPixelRatio(), w = canvas.width, h = canvas.height;
    this.renderViews([{ cam, x: 0, y: el.clientHeight - h, w, h }]);
    canvas.getContext('2d').drawImage(el, 0, el.height - h * pr, w * pr, h * pr, 0, 0, w, h);
  }
  // soft studio lighting for reflections indoors (instead of the sky)
  roomEnv() {
    if (!this.roomEnvRT) { if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(this.renderer); this.roomEnvRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04); }
    return this.roomEnvRT.texture;
  }
  // a still from a camera, as a JPEG data URL (drawn before the main frame, so it never flashes on screen)
  snapshot(cam, w = 320, h = 180) {
    const R = this.renderer, el = R.domElement, pr = R.getPixelRatio();
    this.renderViews([{ cam, x: 0, y: el.clientHeight - h, w, h }]);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(el, 0, el.height - h * pr, w * pr, h * pr, 0, 0, w, h);
    return cv.toDataURL('image/jpeg', 0.72);
  }
}
