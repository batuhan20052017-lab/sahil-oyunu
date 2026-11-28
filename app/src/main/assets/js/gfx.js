// Rendering: renderer, sky, time of day, post-processing (bloom + grade), dynamic resolution
import * as THREE from 'three';
import { G, $, clamp, lerp, store } from './core.js';

export const canvas = $('c');
export const gfx = { quality: store.get('gfx', 'high'), scale: 1, post: null, hdr: false };
const DPR = window.devicePixelRatio || 1;
const maxScale = () => Math.min(DPR, gfx.quality === 'high' ? 1.5 : 1.6);

export const renderer = new THREE.WebGLRenderer({ canvas, antialias: gfx.quality !== 'high', powerPreference: 'high-performance', stencil: false });
gfx.scale = maxScale();
renderer.setPixelRatio(gfx.scale);
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
export const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.15, 600);

// ---------------- lights ----------------
export const hemi = new THREE.HemisphereLight(0xbfe3ff, 0xd9b98a, 1);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xfff0d6, 2.5);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
scene.fog = new THREE.Fog(0xa8dcff, 70, 330);

// shared environment values other shaders read (sea, windows, rim light)
export const env = {
  sunDir: new THREE.Vector3(0.5, 1, 0.3).normalize(), sunColor: new THREE.Color(1, 1, 1), top: new THREE.Color(), mid: new THREE.Color(), bot: new THREE.Color(),
  light: 1, night: 0, time: { value: 0 }, rim: { value: new THREE.Color(0, 0, 0) }, winGlow: { value: 0 },
};

// ---------------- sky ----------------
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {
    top: { value: env.top }, mid: { value: env.mid }, bot: { value: env.bot }, sunC: { value: new THREE.Color() }, sunP: { value: env.sunDir },
    cloudLit: { value: new THREE.Color() }, cloudShade: { value: new THREE.Color() }, cover: { value: 0.5 }, stars: { value: 0 }, t: env.time,
  },
  vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z = gl_Position.w; }`,
  fragmentShader: `
    uniform vec3 top,mid,bot,sunC,sunP,cloudLit,cloudShade; uniform float cover,stars,t; varying vec3 vP;
    float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
    float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.03+vec2(17.,3.); a*=.5; } return s; }
    void main(){
      vec3 d = normalize(vP); float y = d.y;
      vec3 c = mix(mid, top, smoothstep(0., .6, y));
      c = mix(c, bot, pow(1.-clamp(y,0.,1.), 7.));
      if (y < 0.) c = mix(bot, mid*.7, smoothstep(0., -.3, y));
      float s = max(dot(d, normalize(sunP)), 0.);
      c += sunC*(pow(s,900.)*12. + pow(s,60.)*.5 + pow(s,7.)*.16);
      if (y > 0.015) {
        vec2 uv = d.xz/(y+.14)*1.25 + t*vec2(.012,.005);
        float n = fbm(uv); float cov = smoothstep(cover, cover+.22, n);
        vec3 cc = mix(cloudShade, cloudLit, smoothstep(cover, cover+.5, n)) + sunC*pow(s,5.)*.35*cov;
        c = mix(c, cc, cov*smoothstep(.015,.22,y)*.92);
        if (stars > 0.) { vec2 g = d.xz/(y+.3)*90.; vec2 id = floor(g); float st = step(.985, hash(id))*smoothstep(.35,.0,length(fract(g)-.5)); c += vec3(st)*stars*(1.-cov)*(.6+.4*sin(t*3.+hash(id)*40.)); }
      }
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
export const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat);
sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

// ---------------- time of day ----------------
export const TOD = {
  morning: { top: 0x1f7fe0, mid: 0x8fd0ff, bot: 0xfff0d2, sun: 0xfff1d8, sunI: 2.7, hemiS: 0xb8dcff, hemiG: 0xf2d6a2, hemiI: 1.05, fog: 0xbfe6ff, fogN: 90, fogF: 380, dir: [0.55, 0.78, -0.3], stars: 0, exp: 0.92, cloudLit: 0xffffff, cloudShade: 0xb9cfe6, cover: 0.52, bloom: 0.45, th: 1.35, sat: 1.18, tint: [1.02, 1.0, 0.97], rim: 0x334455, win: 0, vig: 0.55 },
  sunset: { top: 0x2a2f7a, mid: 0xff7a55, bot: 0xffc46b, sun: 0xff9a55, sunI: 2.4, hemiS: 0xff9a7a, hemiG: 0x7a4a6a, hemiI: 0.95, fog: 0xf5946e, fogN: 60, fogF: 320, dir: [-0.75, 0.2, -0.62], stars: 0.15, exp: 0.95, cloudLit: 0xffb07a, cloudShade: 0x7a4a78, cover: 0.48, bloom: 0.6, th: 1.1, sat: 1.25, tint: [1.05, 0.98, 0.95], rim: 0x7a3a22, win: 0.6, vig: 0.7 },
  night: { top: 0x04071a, mid: 0x111a44, bot: 0x2a2a5c, sun: 0x9db4ff, sunI: 1.0, hemiS: 0x5566b0, hemiG: 0x2a2444, hemiI: 1.0, fog: 0x0e1430, fogN: 50, fogF: 260, dir: [0.35, 0.8, -0.45], stars: 1, exp: 1.25, cloudLit: 0x2a3466, cloudShade: 0x0a0e24, cover: 0.58, bloom: 0.6, th: 1.0, sat: 1.15, tint: [0.95, 1.0, 1.1], rim: 0x223366, win: 1, vig: 0.9 },
  dawn: { top: 0x3b5fb4, mid: 0xff9d6e, bot: 0xffd9a0, sun: 0xffb27a, sunI: 2.5, hemiS: 0xffc4a4, hemiG: 0x8a6c80, hemiI: 1.35, fog: 0xffb48c, fogN: 60, fogF: 330, dir: [0.35, 0.16, -0.92], stars: 0, exp: 0.95, cloudLit: 0xffc79a, cloudShade: 0x8a6a8c, cover: 0.46, bloom: 0.6, th: 1.1, sat: 1.25, tint: [1.05, 0.99, 0.95], rim: 0x804428, win: 0.35, vig: 0.7 },
};
const COLS = ['top', 'mid', 'bot', 'sun', 'hemiS', 'hemiG', 'fog', 'cloudLit', 'cloudShade', 'rim'];
const NUMS = ['sunI', 'hemiI', 'fogN', 'fogF', 'stars', 'exp', 'cover', 'bloom', 'th', 'sat', 'win', 'vig'];
function resolve(p) { const o = {}; for (const k of COLS) o[k] = new THREE.Color(p[k]); for (const k of NUMS) o[k] = p[k]; o.dir = p.dir.slice(); o.tint = p.tint.slice(); return o; }
function mix(a, b, t) { const o = {}; for (const k of COLS) o[k] = a[k].clone().lerp(b[k], t); for (const k of NUMS) o[k] = lerp(a[k], b[k], t); o.dir = a.dir.map((v, i) => lerp(v, b.dir[i], t)); o.tint = a.tint.map((v, i) => lerp(v, b.tint[i], t)); return o; }
let cur = resolve(TOD.morning), from = cur, to = cur, tt = 1, tdur = 1, dirty = true;
export function setTOD(name, dur = 0) { from = cur; to = resolve(TOD[name]); tt = 0; tdur = Math.max(dur, 0.0001); dirty = true; }
export const grade = { exp: 1, bloom: 0.6, th: 1, sat: 1.2, tint: new THREE.Vector3(1, 1, 1), vig: 0.6 };
function applyTOD(dt) {
  if (tt >= 1 && !dirty) return;
  tt = Math.min(1, tt + dt / tdur); dirty = false;
  const s = tt * tt * (3 - 2 * tt); cur = mix(from, to, s);
  const u = skyMat.uniforms;
  env.top.copy(cur.top); env.mid.copy(cur.mid); env.bot.copy(cur.bot); u.sunC.value.copy(cur.sun); u.stars.value = cur.stars; u.cloudLit.value.copy(cur.cloudLit); u.cloudShade.value.copy(cur.cloudShade); u.cover.value = cur.cover;
  sun.color.copy(cur.sun); sun.intensity = cur.sunI; env.sunColor.copy(cur.sun);
  hemi.color.copy(cur.hemiS); hemi.groundColor.copy(cur.hemiG); hemi.intensity = cur.hemiI;
  scene.fog.color.copy(cur.fog); scene.fog.near = cur.fogN; scene.fog.far = cur.fogF;
  env.sunDir.set(...cur.dir).normalize(); env.rim.value.copy(cur.rim); env.winGlow.value = cur.win;
  env.light = clamp(cur.sunI / 3, 0, 1); env.night = cur.stars;
  grade.exp = cur.exp; grade.bloom = cur.bloom; grade.th = cur.th; grade.sat = cur.sat; grade.tint.set(...cur.tint); grade.vig = cur.vig;
  if (!gfx.post) renderer.toneMappingExposure = cur.exp * 0.82;
}

// ---------------- post-processing ----------------
function testHDR() {
  const gl = renderer.getContext();
  if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) return false;
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return false;
  let ok = false;
  try {
    const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.RGBA16F, 8, 8);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE && gl.getError() === gl.NO_ERROR;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindRenderbuffer(gl.RENDERBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb);
  } catch (e) { ok = false; }
  renderer.resetState();
  return ok;
}
function makePost() {
  if (!renderer.capabilities.isWebGL2) return null;
  const hdr = gfx.hdr = !/[?&]ldr/.test(location.search) && testHDR();
  const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const main = new THREE.WebGLRenderTarget(4, 4, { type, samples: 4, depthBuffer: true });
  if (!hdr) main.texture.colorSpace = THREE.SRGBColorSpace;
  const mk = () => new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false });
  const a4 = mk(), b4 = mk(), a8 = mk(), b8 = mk();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const vs = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
  const mat = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const bright = mat(`uniform sampler2D t; uniform vec2 px; uniform float th; varying vec2 vUv;
    void main(){ vec3 c = (texture2D(t,vUv+px*vec2(-1.,-1.)).rgb + texture2D(t,vUv+px*vec2(1.,-1.)).rgb + texture2D(t,vUv+px*vec2(-1.,1.)).rgb + texture2D(t,vUv+px*vec2(1.,1.)).rgb)*.25;
      float l = max(c.r, max(c.g, c.b)); c *= smoothstep(th, th*1.6+.1, l); gl_FragColor = vec4(min(c, vec3(12.)), 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, th: { value: 1 } });
  const blur = mat(`uniform sampler2D t; uniform vec2 dir; varying vec2 vUv;
    void main(){ vec3 c = texture2D(t,vUv).rgb*.227027; c += (texture2D(t,vUv+dir*1.384615).rgb + texture2D(t,vUv-dir*1.384615).rgb)*.316216; c += (texture2D(t,vUv+dir*3.230769).rgb + texture2D(t,vUv-dir*3.230769).rgb)*.070270; gl_FragColor = vec4(c,1.); }`, { t: { value: null }, dir: { value: new THREE.Vector2() } });
  const comp = mat(`uniform sampler2D tMain,tA,tB; uniform float bloom,exposure,sat,vig,tm; uniform vec3 tint; varying vec2 vUv;
    float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    void main(){ vec3 c = texture2D(tMain, vUv).rgb; c += (texture2D(tA,vUv).rgb*.6 + texture2D(tB,vUv).rgb*.9)*bloom;
      c *= exposure;
      if (tm > .5) c = (c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
      c = clamp(c, 0., 1.);
      float l = dot(c, vec3(.2126,.7152,.0722)); c = mix(vec3(l), c, sat); c *= tint;
      c = mix(c, c*c*(3.-2.*c), .35);
      vec2 q = vUv-.5; c *= 1. - vig*dot(q,q)*1.15;
      c = pow(clamp(c,0.,1.), vec3(1./2.2)); c += (hash(gl_FragCoord.xy)-.5)/255.;
      gl_FragColor = vec4(c, 1.); }`, { tMain: { value: main.texture }, tA: { value: a4.texture }, tB: { value: a8.texture }, bloom: { value: 1 }, exposure: { value: 1 }, sat: { value: 1 }, vig: { value: 0.5 }, tm: { value: 1 }, tint: { value: grade.tint } });
  const quad = new THREE.Mesh(geo, bright); quad.frustumCulled = false;
  const fsScene = new THREE.Scene(); fsScene.add(quad); const fsCam = new THREE.Camera();
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(fsScene, fsCam); };
  let W = 0, H = 0;
  return {
    hdr,
    resize() { const v = renderer.getDrawingBufferSize(new THREE.Vector2()); W = v.x; H = v.y; main.setSize(W, H); const w4 = Math.max(2, W >> 2), h4 = Math.max(2, H >> 2); a4.setSize(w4, h4); b4.setSize(w4, h4); a8.setSize(w4 >> 1, h4 >> 1); b8.setSize(w4 >> 1, h4 >> 1); },
    render() {
      renderer.setRenderTarget(main); renderer.render(scene, camera);
      bright.uniforms.t.value = main.texture; bright.uniforms.px.value.set(1 / W, 1 / H); bright.uniforms.th.value = hdr ? grade.th : Math.min(0.8, grade.th * 0.75); pass(bright, a4);
      blur.uniforms.t.value = a4.texture; blur.uniforms.dir.value.set(1 / a4.width, 0); pass(blur, b4);
      blur.uniforms.t.value = b4.texture; blur.uniforms.dir.value.set(0, 1 / a4.height); pass(blur, a4);
      blur.uniforms.t.value = a4.texture; blur.uniforms.dir.value.set(1 / a8.width, 0); pass(blur, b8);
      blur.uniforms.t.value = b8.texture; blur.uniforms.dir.value.set(0, 1 / a8.height); pass(blur, a8);
      const u = comp.uniforms; u.bloom.value = grade.bloom; u.exposure.value = hdr ? grade.exp : 1; u.sat.value = grade.sat; u.vig.value = grade.vig; u.tm.value = hdr ? 1 : 0;
      pass(comp, null);
    },
  };
}
export function setQuality(q) {
  gfx.quality = q; store.set('gfx', q);
  if (q === 'high') { if (!gfx._post) gfx._post = makePost(); gfx.post = gfx._post; } else gfx.post = null;
  renderer.toneMapping = gfx.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  sun.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  gfx.scale = Math.min(gfx.scale, maxScale()); applySize(); dirty = true;
  const b = $('gfx'); if (b) b.textContent = 'GFX: ' + (gfx.post ? (gfx.hdr ? 'HIGH' : 'MED') : 'LOW');
}
function applySize() { renderer.setPixelRatio(gfx.scale); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (gfx.post) gfx.post.resize(); }
addEventListener('resize', applySize);
setQuality(gfx.quality);

// ---------------- frame ----------------
let fN = 0, fT = 0, lowT = 0, highT = 0;
export function frame(raw) {
  env.time.value += raw;
  applyTOD(raw);
  sky.position.copy(camera.position);
  if (gfx.post) gfx.post.render(); else renderer.render(scene, camera);
  // fps + dynamic resolution
  fN++; fT += raw;
  if (fT >= 0.5) {
    const fps = Math.round(fN / fT), e = $('fps'); e.textContent = `${fps} FPS`; e.style.color = fps >= 50 ? '#7f7' : fps >= 30 ? '#ff7' : '#f77';
    if (fps < 45) { lowT += fT; highT = 0; } else if (fps >= 57) { highT += fT; lowT = 0; } else lowT = highT = 0;
    if (lowT > 1.5 && gfx.scale > 0.8) { gfx.scale = Math.max(0.8, gfx.scale - 0.15); applySize(); lowT = 0; }
    if (highT > 6 && gfx.scale < maxScale()) { gfx.scale = Math.min(maxScale(), gfx.scale + 0.1); applySize(); highT = 0; }
    fN = 0; fT = 0;
  }
}

// ---------------- material helpers ----------------
export const M = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
export function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
// soft rim light for characters (reads the time-of-day rim colour)
export function addRim(mat, k = 1) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.rimC = env.rim;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 rimC;')
      .replace('#include <envmap_fragment>', `outgoingLight += rimC * pow(1. - saturate(dot(normalize(vNormal), normalize(vViewPosition))), 2.5) * ${k.toFixed(2)};\n#include <envmap_fragment>`);
  };
  mat.customProgramCacheKey = () => 'rim' + k;
  return mat;
}
