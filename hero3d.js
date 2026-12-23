// The homepage's armillary sphere: a small WebGL 2 viewer with no libraries.
// The mesh is baked from the CAD model into assets/armillary.bin (gzip): a JSON
// header, then delta-coded positions, normals, material ids and indices for each
// moving group. Without WebGL 2 or JavaScript, the still image stays in place.
(function () {
  var box = document.getElementById('heroModel');
  if (!box || !window.DecompressionStream || !window.WebGL2RenderingContext) return;
  var canvas = box.querySelector('canvas');
  var button = box.querySelector('button');
  var root = document.documentElement;
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  var gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return;

  // --- Matrices: column-major 4x4 ---
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function lookAt(eye, at) {
    var z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]), x = norm(cross([0, 0, 1], z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  }
  function perspective(fov, aspect, n, f) {
    var t = 1 / Math.tan(fov / 2);
    return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  }
  function ortho(s, n, f) {
    return new Float32Array([1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
  }
  // Turn by an angle about an axis through a point
  function turn(p, a, angle) {
    var c = Math.cos(angle), s = Math.sin(angle), k = 1 - c, x = a[0], y = a[1], z = a[2];
    var m = [k * x * x + c, k * x * y + s * z, k * x * z - s * y, 0, k * x * y - s * z, k * y * y + c, k * y * z + s * x, 0,
      k * x * z + s * y, k * y * z - s * x, k * z * z + c, 0, 0, 0, 0, 1];
    for (var r = 0; r < 3; r++) m[12 + r] = p[r] - (m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2]);
    return new Float32Array(m);
  }

  // --- Shaders ---
  var VERT = '#version 300 es\n' +
    'layout(location=0) in vec4 aPos; layout(location=1) in vec4 aNor;' +
    'uniform mat4 uModel,uView,uLight; uniform vec3 uMid; uniform float uScale;' +
    'out vec3 vP,vN,vO; out vec4 vS; flat out int vM;' +
    'void main(){ vO=aPos.xyz*uScale+uMid; vec4 w=uModel*vec4(vO,1.); vP=w.xyz; vN=mat3(uModel)*aNor.xyz;' +
    'vM=int(aPos.w); vS=uLight*w; gl_Position=uView*w; }';
  var FRAG = '#version 300 es\n' +
    'precision highp float; precision highp sampler2DShadow;' +
    'in vec3 vP,vN,vO; in vec4 vS; flat in int vM; out vec4 oC;' +
    'uniform vec3 uEye,uSun; uniform vec4 uPal[32]; uniform sampler2DShadow uShadow; uniform float uNight;' +
    // A made-up studio to reflect: warm room, one big softbox, a strip light and a dark floor
    'vec3 room(vec3 d,float r){' +
    ' float w=.06+r*.9;' +
    ' vec3 c=mix(vec3(.16,.105,.07),vec3(.80,.74,.66),smoothstep(-.35-w*.4,.45+w*.4,d.z));' +
    ' c*=mix(1.,.62,uNight);' +
    ' float key=smoothstep(.80-w,.93+w*.35,dot(d,uSun));' +
    ' float strip=smoothstep(.30+w*.5,.05,abs(dot(d,normalize(vec3(.75,.62,-.1)))-.86+.1))*smoothstep(-.3,.5,d.z+.2);' +
    ' float dark=smoothstep(.34+w*.3,.0,abs(d.z-.02));' +
    ' c*=1.-.45*dark*(1.-r);' +
    ' return c+vec3(1.,.95,.86)*key*(2.5-1.5*r)+vec3(.86,.92,1.)*strip*(.75-.4*r); }' +
    'float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }' +
    'float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);' +
    ' return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }' +
    'void main(){' +
    ' vec4 pal=uPal[vM]; int kind=int(pal.a+.5); vec3 base=pal.rgb;' +
    ' vec3 n=normalize(vN),v=normalize(uEye-vP); if(dot(n,v)<0.) n=normalize(n-1.02*dot(n,v)*v);' +
    ' vec3 q=vS.xyz/vS.w*.5+.5; float sh=0.; float bias=.0016;' +
    ' for(int i=0;i<9;i++){ vec2 o=vec2(float(i%3)-1.,float(i/3)-1.)/1024.*1.3; sh+=texture(uShadow,vec3(q.xy+o,q.z-bias)); } sh/=9.;' +
    ' float nl=max(dot(n,uSun),0.); vec3 r=reflect(-v,n); float f=pow(1.-max(dot(n,v),0.),5.);' +
    ' vec3 amb=mix(vec3(.20,.15,.12),vec3(.62,.59,.55),n.z*.5+.5)*mix(1.,.7,uNight);' +
    ' vec3 lit=amb+vec3(1.18,1.08,.94)*nl*sh; vec3 c;' +
    ' if(kind==1||kind==2){ float ro=kind==1?.26:.18; vec3 F=base+(1.-base)*f*.7;' +
    '  c=room(r,ro)*F*mix(.62,1.08,sh)+base*lit*.24; }' +
    ' else {' +
    '  if(kind==5){ float a=noise(vec2(vO.x*.045,vO.y*.55+vO.z*.3)),b=noise(vec2(vO.x*.16,vO.y*2.6+9.)); base*=.72+.46*a+.18*b; }' +
    '  float ro=kind==5?.45:kind==3?.08:.22; float F=.045+.75*f;' +
    '  c=base*lit*.92+room(r,ro)*F*mix(.55,1.,sh);' +
    '  if(kind==4) c=base*1.35; }' +
    ' c=c*(1.+c*.12)/(1.+c*.42);' +
    ' oC=vec4(pow(c,vec3(1./2.2)),1.); }';
  var DEPTH = '#version 300 es\nprecision mediump float; void main(){}';
  // The soft shadow where the stand meets the desk
  var FLOOR_V = '#version 300 es\nuniform mat4 uView; out vec2 vU; void main(){ vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.; vU=p; gl_Position=uView*vec4(p*132.+vec2(5.,4.),0.,1.); }';
  var FLOOR_F = '#version 300 es\nprecision highp float; in vec2 vU; out vec4 oC; uniform float uNight;' +
    'void main(){ float d=length(vU)*132.; float a=.48*smoothstep(102.,60.,d)+.22*smoothstep(130.,60.,d); oC=vec4(vec3(.13,.07,.04)*a*(1.-uNight),a*mix(.62,.85,uNight)); }';

  function program(vs, fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) {
      var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
      gl.attachShader(p, o);
    });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var name = gl.getActiveUniform(p, i).name; u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
    return { p: p, u: u };
  }

  // --- Mesh file ---
  function unpack(buf) {
    var bytes = new Uint8Array(buf), len = new DataView(buf).getUint32(0, true), at = 4 + len;
    var head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, at)));
    function take(n) { at += n; return bytes.subarray(at - n, at); }
    head.groups.forEach(function (g) {
      var n = g.verts, i, k, lo, hi, prev, z;
      var pos = new Int16Array(n * 4), nor = new Int8Array(n * 4), idx = new Uint16Array(g.index);
      for (k = 0; k < 3; k++) {
        lo = take(n); hi = take(n); prev = 0;
        for (i = 0; i < n; i++) { z = lo[i] | hi[i] << 8; prev += (z >> 1) ^ -(z & 1); pos[i * 4 + k] = prev; }
      }
      for (k = 0; k < 3; k++) { lo = take(n); for (i = 0; i < n; i++) nor[i * 4 + k] = lo[i]; }
      lo = take(n); for (i = 0; i < n; i++) pos[i * 4 + 3] = lo[i];
      lo = take(g.index); hi = take(g.index);
      var next = 0;
      for (i = 0; i < g.index; i++) { idx[i] = next - ((lo[i] | hi[i] << 8) << 16 >> 16); if (idx[i] === next) next++; }
      g.vao = gl.createVertexArray(); gl.bindVertexArray(g.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.SHORT, false, 8, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, nor, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 4, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
    });
    return head;
  }

  function start(model) {
    var main = program(VERT, FRAG), depth = program(VERT, DEPTH), floor = program(FLOOR_V, FLOOR_F);
    var pal = new Float32Array(32 * 4);
    model.palette.forEach(function (c, i) {
      for (var k = 0; k < 3; k++) pal[i * 4 + k] = Math.pow(parseInt(c[0].substr(1 + k * 2, 2), 16) / 255, 2.2);
      pal[i * 4 + 3] = c[1];
    });
    var sun = norm([-0.55, -0.62, 0.86]);
    var light = mul(ortho(190, 100, 900), lookAt([sun[0] * 500, sun[1] * 500, 165 + sun[2] * 500], [0, 0, 165]));
    var SHADOW = 1024, map = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    var none = gl.createVertexArray();

    // --- Motion ---
    var DEG = Math.PI / 180, HOME = 0.32, TILT = 0.24;
    var yaw = HOME, pitch = TILT, spin = 0;          // the view, and its glide after a drag
    var clock = 0, walk = -30 * DEG, globe = 0, rings = 0, moon = 0, ringGlide = 0;
    var playing = !calm.matches, seen = false, dirty = true, last = 0, frame = 0, drag = null;

    function pose(g) {
      // Five strides a lap keep the robot's boots from sliding on the globe
      var stride = Math.sin((walk - globe) * 5), to = 0;
      switch (g.name) {
        case 'heavens': to = rings; break;
        case 'globe': to = globe; break;
        case 'moon': to = moon; break;
        case 'walk': to = walk; break;
        case 'head': to = 16 * DEG * Math.sin(clock * 0.7); break;
        case 'key': to = clock * 1.6; break;
        case 'legR': to = 24 * DEG * stride; break;
        case 'legL': to = -24 * DEG * stride; break;
        case 'swing': to = 24 * DEG * stride; break;
        case 'wave': to = (20 + 17 * Math.sin(clock * 5) * Math.max(0, Math.min(1, 0.5 + 1.6 * Math.sin(clock * 0.55)))) * DEG; break;
        default: return null;
      }
      return turn(g.pivot, g.axis, to - (g.rest || 0) * DEG);
    }

    function draw() {
      var w = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2));
      var h = Math.round(canvas.clientHeight * Math.min(window.devicePixelRatio || 1, 2));
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      model.groups.forEach(function (g) {
        var local = pose(g), up = g.parent >= 0 ? model.groups[g.parent].m : null;
        g.m = local ? (up ? mul(up, local) : local) : turn([0, 0, 0], [0, 0, 1], 0);
      });
      function each(prog) {
        gl.uniform3fv(prog.u.uMid, model.mid); gl.uniform1f(prog.u.uScale, model.scale);
        model.groups.forEach(function (g) {
          gl.uniformMatrix4fv(prog.u.uModel, false, g.m); gl.bindVertexArray(g.vao);
          gl.drawElements(gl.TRIANGLES, g.index, gl.UNSIGNED_SHORT, 0);
        });
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, SHADOW, SHADOW);
      gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(depth.p);
      gl.uniformMatrix4fv(depth.u.uView, false, light);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); each(depth); gl.disable(gl.POLYGON_OFFSET_FILL);

      var night = root.getAttribute('data-theme') === 'dark' ? 1 : 0, aspect = w / h, fov = 0.42;
      var far = Math.max(178 / Math.tan(fov / 2), 143 / (Math.tan(fov / 2) * aspect)) * 1.0 + 40;
      var eye = [far * Math.sin(yaw) * Math.cos(pitch), -far * Math.cos(yaw) * Math.cos(pitch), 149 + far * Math.sin(pitch)];
      var view = mul(perspective(fov, aspect, far - 260, far + 300), lookAt(eye, [0, 0, 149]));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(floor.p); gl.uniformMatrix4fv(floor.u.uView, false, view); gl.uniform1f(floor.u.uNight, night);
      gl.enable(gl.BLEND); gl.depthMask(false); gl.bindVertexArray(none); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.depthMask(true); gl.disable(gl.BLEND);
      gl.useProgram(main.p);
      gl.uniformMatrix4fv(main.u.uView, false, view); gl.uniformMatrix4fv(main.u.uLight, false, light);
      gl.uniform3fv(main.u.uEye, eye); gl.uniform3fv(main.u.uSun, sun); gl.uniform4fv(main.u.uPal, pal);
      gl.uniform1f(main.u.uNight, night); gl.uniform1i(main.u.uShadow, 0); gl.bindTexture(gl.TEXTURE_2D, map);
      each(main); gl.bindVertexArray(null);
    }

    function tick(now) {
      frame = 0;
      var dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
      if (playing) {
        clock += dt; walk += dt * 0.19; globe -= dt * 0.04; rings -= dt * 0.045; moon -= dt * 0.12;
        if (!drag) yaw += (HOME + 0.10 * Math.sin(clock * 0.25) - yaw) * dt * 0.35;
      }
      if (!drag && (Math.abs(spin) > 0.002 || Math.abs(ringGlide) > 0.002)) {
        yaw += spin * dt; rings += ringGlide * dt;
        spin *= Math.exp(-dt * 3); ringGlide *= Math.exp(-dt * 1.1); dirty = true;
      } else if (!drag) { spin = ringGlide = 0; }
      if (playing || dirty) { dirty = false; draw(); }
      if (seen && (playing || spin || ringGlide || dirty)) wake(); else last = 0;
    }
    function wake() { if (!frame && seen) frame = requestAnimationFrame(tick); }
    function redraw() { dirty = true; wake(); }

    // Drag to turn it. The rings catch the push and coast to a stop.
    canvas.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      drag = { x: e.clientX, y: e.clientY, t: e.timeStamp }; spin = 0; canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y, dt = Math.max(8, e.timeStamp - drag.t) / 1000;
      yaw -= dx * 0.008; pitch = Math.max(0.02, Math.min(0.9, pitch + (e.pointerType === 'mouse' ? dy * 0.005 : 0)));
      spin = 0.6 * spin - 0.4 * Math.max(-4, Math.min(4, dx * 0.008 / dt)); ringGlide = -spin * 0.6;
      drag = { x: e.clientX, y: e.clientY, t: e.timeStamp }; redraw();
    });
    function drop(e) { if (drag && e.timeStamp - drag.t > 90) spin = ringGlide = 0; drag = null; redraw(); }
    canvas.addEventListener('pointerup', drop);
    canvas.addEventListener('pointercancel', drop);

    function label() { button.textContent = playing ? 'Pause' : 'Play'; button.setAttribute('aria-label', (playing ? 'Pause' : 'Play') + ' the model\u2019s motion'); }
    button.addEventListener('click', function () { playing = !playing; label(); redraw(); });
    calm.addEventListener('change', function () { playing = !calm.matches; label(); redraw(); });
    label(); button.hidden = false;

    new IntersectionObserver(function (es) { seen = es[es.length - 1].isIntersecting; if (seen) redraw(); }).observe(canvas);
    new ResizeObserver(redraw).observe(canvas);
    new MutationObserver(redraw).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    canvas.addEventListener('webglcontextlost', function () { seen = false; button.hidden = true; box.classList.remove('live'); });

    draw();
    box.classList.add('live');
  }

  fetch(box.getAttribute('data-model')).then(function (r) {
    if (!r.ok) throw new Error('model ' + r.status);
    return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }).then(function (buf) { start(unpack(buf)); }).catch(function (e) { if (window.console) console.warn('3D model not shown:', e.message); });
})();
