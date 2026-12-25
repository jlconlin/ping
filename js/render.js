// WebGL2 renderer. Nothing in the world is lit: everything visible is a sonar
// return (a persistent point), a passing wavefront, or something that glows.
export const MAX_POINTS = 1100000;
const STRIDE = 20;

const QUAD = `#version 300 es
out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0,1); }`;

// Low resolution march through the cave volume. Writes glow in rgb, distance in a.
const CAVE = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler3D vol; uniform vec3 lo, size, eye, fwd, right, up; uniform vec2 tanf;
uniform float time, lamp, body, touching; uniform vec4 waves[6]; uniform vec4 waveCol[6];
uniform vec3 sub, sr, su, sf;
float map(vec3 p){ return texture(vol,(p-lo)/size).r; }
float egg(vec3 p, vec3 r){ float a=length(p/r), b=length(p/(r*r)); return a*(a-1.)/max(b,.001); }
float hull(vec3 p){ p-=sub; vec3 q=vec3(dot(p,sr),dot(p,su),dot(p,sf));
  float v=min(egg(q,vec3(.74,.7,1.85)),egg(q-vec3(0,.72,.25),vec3(.2,.42,.6)));
  q.x=abs(q.x); return min(v,egg(q-vec3(.95,-.3,-.45),vec3(.2,.2,.95))); }
void main(){
  vec2 q=(uv*2.-1.)*tanf; vec3 d=normalize(fwd+right*q.x+up*q.y);
  float t=.3; bool hit=false;
  for(int i=0;i<72;i++){ float v=map(eye+d*t); if(v<.08){hit=true;break;} t+=max(v*.75,.12); if(t>170.)break; }
  vec3 c=vec3(0);
  if(body>.5){
    // The hull blocks what is behind it, so she reads as solid.
    float k=dot(sub-eye,d), m=length(sub-eye-d*k);
    if(m<2.3&&k>0.){ float h=max(k-2.3,.05);
      for(int i=0;i<28;i++){ float v=hull(eye+d*h); if(v<.02||h>k+2.3)break; h+=max(v*.8,.02); }
      if(h<k+2.3&&h<t){ vec3 p=eye+d*h; vec2 e=vec2(.05,0);
        vec3 n=normalize(vec3(hull(p+e.xyy)-hull(p-e.xyy),hull(p+e.yxy)-hull(p-e.yxy),hull(p+e.yyx)-hull(p-e.yyx)));
        o=vec4(vec3(.07,.12,.11)*(.08+1.3*pow(1.-max(dot(n,-d),0.),3.)+.25*max(n.y,0.)),h); return; } }
  }
  if(hit){
    vec3 p=eye+d*t; vec2 e=vec2(.9,0);
    vec3 n=normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));
    float face=max(dot(n,-d),0.);
    // Light comes from the submarine, wherever the camera is.
    vec3 q3=p-sub; float ds=max(length(q3),.01), cone=smoothstep(.55,1.,dot(q3/ds,sf));
    c+=vec3(.10,.17,.16)*lamp*(.25+face)*cone*exp(-ds*.17);
    // Rock within a few metres of the hull shows on every side, brighter on contact.
    c+=vec3(.15,.21,.19)*(.45+.75*touching)*(.35+face)*exp(-max(ds-1.7,0.)*1.1);
    for(int i=0;i<6;i++){
      float r=waves[i].w; if(r<=0.) continue;
      float w=distance(p,waves[i].xyz);
      float band=exp(-abs(w-r)*1.5)+.5*exp(-max(r-w,0.)*.055)*step(w,r);
      float s=mix(.75+.25*sin(w*5.),.35+.65*smoothstep(.75,1.,abs(fract(p.y/3.2)*2.-1.)<.5?0.:abs(fract(p.y/3.2+.5)*2.-1.)),step(w,r)*.6);
      c+=waveCol[i].rgb*band*s*waveCol[i].a*(.35+.65*face)*2.;
    }
  }
  o=vec4(c,hit?t:400.);
}`;

const POINT_V = `#version 300 es
layout(location=0) in vec3 pos; layout(location=1) in float birth; layout(location=2) in vec4 col;
uniform mat4 vp; uniform vec3 eye; uniform float time, px, life; uniform sampler2D depth;
out vec4 c;
void main(){
  float age=time-birth; gl_Position=vec4(2,2,2,1); gl_PointSize=0.; c=vec4(0);
  if(age<0.||age>life) return;
  vec4 h=vp*vec4(pos,1); if(h.w<.2) return;
  float dist=distance(pos,eye); vec2 suv=h.xy/h.w*.5+.5;
  if(suv.x<-.05||suv.x>1.05||suv.y<-.05||suv.y>1.05) return;
  float wall=textureLod(depth,suv,0.).a;
  float vis=1.-smoothstep(1.2,4.,dist-wall-dist*.05);
  if(vis<=.01) return;
  float flash=exp(-age*3.2); float fade=pow(1.-age/life,1.7);
  float k=(fade*2.5+flash*1.1)*col.a*vis*exp(-dist*.011);
  c=vec4(mix(col.rgb,vec3(1),flash*.3)*k,1);
  gl_PointSize=clamp(px*(.11+flash*.06)/h.w,1.8,7.); gl_Position=h;
}`;
const POINT_F = `#version 300 es
precision highp float; in vec4 c; out vec4 o;
void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); if(r>1.)discard; o=vec4(c.rgb*(1.-r*.6),1); }`;

const GLOW_V = `#version 300 es
layout(location=0) in vec4 ps; layout(location=1) in vec4 col;
uniform mat4 vp; uniform vec3 eye; uniform float px; uniform sampler2D depth; out vec4 c;
void main(){ vec4 h=vp*vec4(ps.xyz,1); c=vec4(0); gl_PointSize=0.; gl_Position=vec4(2,2,2,1); if(h.w<.2)return;
  float dist=distance(ps.xyz,eye), wall=textureLod(depth,h.xy/h.w*.5+.5,0.).a;
  float vis=1.-smoothstep(1.,3.5,dist-wall-dist*.05);
  c=vec4(col.rgb*col.a*vis*exp(-dist*.022),1); gl_Position=h; gl_PointSize=clamp(px*ps.w/h.w,2.,220.); }`;
const GLOW_F = `#version 300 es
precision highp float; in vec4 c; out vec4 o;
void main(){ vec2 p=gl_PointCoord*2.-1.; float r=length(p); if(r>1.)discard; float a=pow(1.-r,2.6)+.8*smoothstep(.16,.04,r); o=vec4(c.rgb*a,1); }`;

const SNOW_V = `#version 300 es
uniform mat4 vp; uniform vec3 eye; uniform float time, px, lamp; uniform vec4 waves[6]; uniform vec4 waveCol[6]; out vec4 c;
float h(float n){ return fract(sin(n)*43758.5453); }
void main(){ float i=float(gl_VertexID); vec3 b=vec3(h(i*1.31),h(i*2.17+4.),h(i*3.71+9.))*28.;
  b+=vec3(sin(time*.2+i),-time*.22,cos(time*.17+i)); vec3 p=mod(b-eye,28.)-14.; float d=length(p); vec3 w=p+eye;
  vec3 g=vec3(.11,.16,.15)*lamp*exp(-d*.28);
  for(int k=0;k<6;k++) if(waves[k].w>0.) g+=waveCol[k].rgb*waveCol[k].a*exp(-abs(distance(w,waves[k].xyz)-waves[k].w)*1.1)*.7;
  vec4 q=vp*vec4(w,1); gl_Position=q; gl_PointSize=clamp(px*.035/max(q.w,.1),1.,5.); c=vec4(g*smoothstep(.4,1.6,d),1); }`;

const DOWN = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; uniform vec2 texel; uniform float first;
void main(){ vec3 s=vec3(0); for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){ float w=float((2-abs(x))*(2-abs(y))); s+=min(texture(tex,uv+vec2(x,y)*texel).rgb,vec3(12))*w; }
  s/=16.; o=vec4(first>.5?s*smoothstep(.15,1.1,max(s.r,max(s.g,s.b))):s,1); }`;
const FINAL = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D scene, cave, b0, b1, b2; uniform float time, hurt, warp, aspect, dark, calm; uniform vec3 tint, press;
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 p=uv*2.-1.; float r2=dot(p,p);
  vec2 q=uv-p*r2*.012; q+=vec2(sin(uv.y*30.+time*4.),cos(uv.x*24.+time*3.))*warp*.006;
  vec2 ca=p*r2*(.0004+warp*.004);
  vec3 c=vec3(texture(scene,q-ca).r,texture(scene,q).g,texture(scene,q-ca*2.).b)+texture(cave,q).rgb;
  c+=texture(b0,q).rgb*.55+texture(b1,q).rgb*.5+texture(b2,q).rgb*.55;
  c+=vec3(.0025,.007,.009)*(1.-uv.y*.6);
  float edge=length(p*vec2(.86,.92)); c*=1.-smoothstep(.72,1.42,edge)*.88;
  c+=vec3(.55,.03,.02)*hurt*smoothstep(.35,1.3,edge);
  // Contact glow on the side the wall is; all round when it is dead ahead.
  c+=vec3(.34,.46,.42)*press.z*smoothstep(.45,1.3,edge)*mix(1.,smoothstep(.1,.95,dot(p/max(length(p),.01),press.xy/max(length(press.xy),.01))),smoothstep(.15,.6,length(press.xy)));
  c*=tint*dark; c=1.-exp(-c*1.35);
  c+=(h(uv*917.+fract(time)*calm)-.5)*.022;
  o=vec4(pow(max(c,0.),vec3(.88)),1);
}`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas; this.quality = 1; this.life = 75; this.head = 0; this.count = 0;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This game needs WebGL 2.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This graphics device cannot draw to floating point textures.');
    this.prog = {
      cave: this.program(QUAD, CAVE), point: this.program(POINT_V, POINT_F), glow: this.program(GLOW_V, GLOW_F),
      snow: this.program(SNOW_V, POINT_F), down: this.program(QUAD, DOWN), final: this.program(QUAD, FINAL),
    };
    this.empty = gl.createVertexArray();
    this.pvao = gl.createVertexArray(); this.pbuf = gl.createBuffer();
    gl.bindVertexArray(this.pvao); gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_POINTS * STRIDE, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, STRIDE, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 16);
    this.gvao = gl.createVertexArray(); this.gbuf = gl.createBuffer(); this.gdata = new Float32Array(2048 * 8);
    gl.bindVertexArray(this.gvao); gl.bindBuffer(gl.ARRAY_BUFFER, this.gbuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.gdata.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
    gl.bindVertexArray(null);
    this.stage = new ArrayBuffer(65536 * STRIDE); this.sf = new Float32Array(this.stage); this.sb = new Uint8Array(this.stage); this.staged = 0;
  }

  program(v, f) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }

  target(w, h) {
    const gl = this.gl, tex = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * this.quality;
    const w = Math.max(2, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    if (this.w === w && this.h === h) return;
    this.w = this.canvas.width = w; this.h = this.canvas.height = h;
    for (const t of this.targets || []) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fb); }
    const s = (k) => [Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k))];
    this.scene = this.target(w, h); this.cave = this.target(...s(3));
    this.bloom = [4, 10, 24].map((k) => this.target(...s(k)));
    this.targets = [this.scene, this.cave, ...this.bloom];
  }

  setWorld(world) {
    const gl = this.gl; if (this.vol) gl.deleteTexture(this.vol);
    this.vol = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, this.vol);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, ...world.n, 0, gl.RED, gl.FLOAT, world.grid);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
    // Texel centres sit on grid nodes, so shift the box by half a cell.
    this.lo = world.lo.map((v) => v - 1); this.size = world.n.map((v) => v * 2);
    this.clearPoints();
  }

  clearPoints() { this.head = this.count = this.staged = 0; }

  point(x, y, z, birth, r, g, b, a) {
    if (this.staged >= 65536) this.flush();
    const i = this.staged++, f = i * 5, c = i * 20 + 16;
    this.sf[f] = x; this.sf[f + 1] = y; this.sf[f + 2] = z; this.sf[f + 3] = birth;
    this.sb[c] = r * 255; this.sb[c + 1] = g * 255; this.sb[c + 2] = b * 255; this.sb[c + 3] = Math.min(a, 1) * 255;
  }

  append(buf, n) { const own = this.sb; this.flush(); this.sb = new Uint8Array(buf); this.staged = n; this.flush(); this.sb = own; }

  flush() {
    if (!this.staged) return;
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf);
    let from = 0;
    while (from < this.staged) {
      const n = Math.min(this.staged - from, MAX_POINTS - this.head);
      gl.bufferSubData(gl.ARRAY_BUFFER, this.head * STRIDE, this.sb, from * STRIDE, n * STRIDE);
      from += n; this.head = (this.head + n) % MAX_POINTS; this.count = Math.min(MAX_POINTS, this.count + n);
    }
    this.staged = 0;
  }

  // cam: { eye, fwd, right, up, fov }  waves: [{ p, r, col, a }]  glows: [{ p, s, col, a }]
  draw(cam, time, { waves = [], glows = [], lamp = 1, hurt = 0, warp = 0, dark = 1, tint = [1, 1, 1], calm = false, sub = null, body = false, touching = 0, press = [0, 0, 0] }) {
    const gl = this.gl; this.resize(); this.flush();
    if (!this.vol) return;
    const aspect = this.w / this.h, ty = Math.tan(cam.fov / 2), tx = ty * aspect;
    const { eye: e, fwd: f, right: r, up: u } = cam, near = 0.1, far = 400;
    const A = 1 / tx, B = 1 / ty, C = -(far + near) / (far - near), D = -2 * far * near / (far - near);
    const dt = (a) => a[0] * e[0] + a[1] * e[1] + a[2] * e[2];
    const vp = new Float32Array([
      A * r[0], B * u[0], -C * f[0], f[0], A * r[1], B * u[1], -C * f[1], f[1],
      A * r[2], B * u[2], -C * f[2], f[2], -A * dt(r), -B * dt(u), C * dt(f) + D, -dt(f)]);
    const wv = new Float32Array(24), wc = new Float32Array(24);
    waves.slice(-6).forEach((w, i) => { wv.set([...w.p, w.r], i * 4); wc.set([...w.col, w.a], i * 4); });
    const px = this.h / (2 * ty);
    const bind = (unit, tex, type = gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(type, tex); };
    const into = (t) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : this.w, t ? t.h : this.h); };
    const tri = () => { gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };

    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    let P = this.prog.cave; gl.useProgram(P.p); into(this.cave); bind(1, null); bind(0, this.vol, gl.TEXTURE_3D);
    gl.uniform1i(P.u.vol, 0); gl.uniform3fv(P.u.lo, this.lo); gl.uniform3fv(P.u.size, this.size);
    gl.uniform3fv(P.u.eye, e); gl.uniform3fv(P.u.fwd, f); gl.uniform3fv(P.u.right, r); gl.uniform3fv(P.u.up, u);
    const S = sub || { p: e, right: r, up: u, fwd: f };
    gl.uniform3fv(P.u.sub, S.p); gl.uniform3fv(P.u.sr, S.right); gl.uniform3fv(P.u.su, S.up); gl.uniform3fv(P.u.sf, S.fwd); gl.uniform1f(P.u.body, body ? 1 : 0); gl.uniform1f(P.u.touching, touching);
    gl.uniform2f(P.u.tanf, tx, ty); gl.uniform1f(P.u.lamp, lamp); gl.uniform4fv(P.u.waves, wv); gl.uniform4fv(P.u.waveCol, wc); tri();

    into(this.scene); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); bind(1, this.cave.tex);
    P = this.prog.point; gl.useProgram(P.p); gl.uniform1i(P.u.depth, 1); gl.uniformMatrix4fv(P.u.vp, false, vp); gl.uniform3fv(P.u.eye, e);
    gl.uniform1f(P.u.time, time); gl.uniform1f(P.u.px, px); gl.uniform1f(P.u.life, this.life);
    gl.bindVertexArray(this.pvao); if (this.count) gl.drawArrays(gl.POINTS, 0, this.count);

    P = this.prog.snow; gl.useProgram(P.p); gl.uniformMatrix4fv(P.u.vp, false, vp); gl.uniform3fv(P.u.eye, e);
    gl.uniform1f(P.u.time, time); gl.uniform1f(P.u.px, px); gl.uniform1f(P.u.lamp, lamp);
    gl.uniform4fv(P.u.waves, wv); gl.uniform4fv(P.u.waveCol, wc); gl.bindVertexArray(this.empty); gl.drawArrays(gl.POINTS, 0, 1400);

    const n = Math.min(glows.length, 2048);
    if (n) {
      for (let i = 0; i < n; i++) { const g = glows[i]; this.gdata.set([g.p[0], g.p[1], g.p[2], g.s, g.col[0], g.col[1], g.col[2], g.a], i * 8); }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.gbuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.gdata, 0, n * 8);
      P = this.prog.glow; gl.useProgram(P.p); gl.uniform1i(P.u.depth, 1); gl.uniformMatrix4fv(P.u.vp, false, vp);
      gl.uniform3fv(P.u.eye, e); gl.uniform1f(P.u.px, px); gl.bindVertexArray(this.gvao); gl.drawArrays(gl.POINTS, 0, n);
    }

    gl.disable(gl.BLEND); P = this.prog.down; gl.useProgram(P.p); gl.uniform1i(P.u.tex, 2);
    let src = this.scene;
    this.bloom.forEach((b, i) => {
      into(b); bind(2, src.tex); gl.uniform2f(P.u.texel, 1.3 / src.w * (i ? 1.4 : 1.6), 1.3 / src.h * (i ? 1.4 : 1.6)); gl.uniform1f(P.u.first, i ? 0 : 1); tri(); src = b;
    });
    P = this.prog.final; gl.useProgram(P.p); into(null);
    [['scene', this.scene], ['cave', this.cave], ['b0', this.bloom[0]], ['b1', this.bloom[1]], ['b2', this.bloom[2]]].forEach(([k, t], i) => { bind(i + 1, t.tex); gl.uniform1i(P.u[k], i + 1); });
    gl.uniform1f(P.u.time, time % 1000); gl.uniform1f(P.u.hurt, hurt); gl.uniform1f(P.u.warp, warp); gl.uniform1f(P.u.dark, dark);
    gl.uniform1f(P.u.calm, calm ? 0 : 1); gl.uniform3fv(P.u.tint, tint); gl.uniform3fv(P.u.press, press); tri();
  }
}
