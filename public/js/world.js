// Renderer, scene, sky, lights and the third-person camera rig.
import * as THREE from 'three';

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
    this.renderer.toneMappingExposure = 1.05;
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
    });
  }
  // Shift the rendered image sideways (px) without changing where the camera looks.
  setShift(px) {
    if (px === this.shift) return;
    this.shift = px;
    if (px) this.camera.setViewOffset(innerWidth, innerHeight, px, 0, innerWidth, innerHeight);
    else this.camera.clearViewOffset();
  }
  // Graphics quality: 'auto' | 'high' | 'low' (battery saver)
  setQuality(q) {
    const dpr = devicePixelRatio || 1;
    const pr = q === 'high' ? Math.min(dpr, 2) : q === 'low' ? 1 : Math.min(dpr, this.mobile ? 1.5 : 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(innerWidth, innerHeight);
    this.sun.castShadow = q !== 'low';
    this.clouds.visible = q !== 'low';
    this.quality = q;
  }
  setTheme(top, mid, bot) {
    this.skyUniforms.top.value.set(top); this.skyUniforms.mid.value.set(mid); this.skyUniforms.bot.value.set(bot);
    this.scene.fog.color.set(mid);
  }
  // Orbit camera around a target point.
  follow(target, yaw, pitch, dist, dt, levelColliders = null) {
    this.camTarget.lerp(new THREE.Vector3(target.x, target.y + 1.4, target.z), 1 - Math.exp(-dt * 10));
    this.camDist += (dist - this.camDist) * Math.min(1, dt * 5);
    const d = this.camDist;
    const off = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d + 1, Math.cos(yaw) * Math.cos(pitch) * d);
    this.camera.position.copy(this.camTarget).add(off);
    this.camera.lookAt(this.camTarget);
    this.sun.position.set(target.x + 30, target.y + 60, target.z + 20);
    this.sun.target.position.set(target.x, target.y, target.z);
    void levelColliders;
  }
  update(dt) {
    for (const c of this.clouds.children) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 320) c.position.x = -320;
    }
  }
  render() { this.renderer.render(this.scene, this.camera); }
}
