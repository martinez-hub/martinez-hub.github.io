// The study: a small WebGL 2 room with no libraries. Its light was computed ahead
// of time in Blender, once for day and once for night, and stored in two pictures;
// this file draws the room, blends between them with the theme, and walks the robot.
// assets/study/study.bin (gzip) holds a JSON header, then for each group of
// triangles: delta-coded positions, normals, material ids, light and picture
// coordinates, and indices; then the living part of the potted tree, which is the
// trained network of the Yggdrasil project: strands of light, leaves and neurons.
// Without WebGL 2 or JavaScript, the still image and the
// list of links stay in place.
(function () {
  var stage = document.getElementById('study');
  var list = document.getElementById('studyList');
  if (!stage || !list || !window.DecompressionStream || !window.WebGL2RenderingContext) return;
  var canvas = stage.querySelector('canvas');
  var pause = stage.querySelector('.hero-pause'), back = stage.querySelector('.study-back'), say = stage.querySelector('.study-say');
  var root = document.documentElement;
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  var gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return;
  var DEG = Math.PI / 180, FOV = 26 * DEG, FILES = 'assets/study/', V = '?v=6'; // raise V with any file in there

  // Where each object is, where the camera looks from (azimuth, elevation, metres
  // to fit across and up) and where the robot stands, by way of `via` where it is
  // tight. Numbers match data-spot in study.html.
  var SPOTS = {
    1: { mark: [-2.70, 0.86, 2.44], at: [-2.75, 0.95, 1.16], az: 62, el: 10, w: 2.0, h: 2.7, stand: [-1.95, 1.05] },
    2: { mark: [1.80, -0.90, 1.32], at: [1.62, -0.95, 0.66], az: 20, el: 26, w: 2.0, h: 1.75, stand: [0.98, -1.20] },
    3: { mark: [-2.66, -1.22, 2.22], at: [-2.75, -0.95, 1.10], az: 66, el: 9, w: 1.9, h: 2.6, stand: [-1.95, -0.80] },
    4: { mark: [-1.79, 1.80, 2.72], at: [-1.75, 2.05, 1.26], az: 26, el: 10, w: 2.3, h: 3.0, stand: [-1.10, 1.45] },
    5: { mark: [0.27, 1.80, 1.22], at: [0.27, 1.75, 0.58], az: 22, el: 26, w: 2.0, h: 1.95, stand: [0.86, 1.18] },
    6: { mark: [2.12, 2.05, 2.90], at: [1.62, 1.45, 1.38], az: 37, el: 10, w: 2.2, h: 3.1, stand: [1.47, 1.06] },
    7: { mark: [-2.36, -0.30, 0.92], at: [-2.25, -0.15, 0.48], az: 52, el: 20, w: 1.35, h: 1.3, stand: [-1.80, -0.02] },
    8: { mark: [-2.53, 0.86, 1.62], at: [-2.45, 0.72, 0.66], az: 56, el: 20, w: 1.6, h: 1.9, stand: [-2.22, 0.09], via: [-1.80, 0.12] },
    9: { mark: [-2.32, -1.85, 1.30], at: [-2.24, -1.80, 0.70], az: 47, el: 13, w: 1.55, h: 1.62, stand: [-1.76, -1.40] }
  };
  var REST = [1.60, 1.22, 0.12], RIM = [2.12, 1.86, 2.30], PULL = 8; // the ball on the floor, the hoop, gravity
  var HOME = { az: 40, el: 21 };
  var ROOM = [[-2.97, -2.32, -0.22], [2.82, 2.47, 3.06]];

  // --- Matrices: column-major 4x4 ---
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function perspective(fov, aspect, n, f) {
    var t = 1 / Math.tan(fov / 2);
    return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  }
  function move(x, y, z) { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]); }
  // Turn by an angle about an axis through a point
  function turn(p, a, angle) {
    var c = Math.cos(angle), s = Math.sin(angle), k = 1 - c, x = a[0], y = a[1], z = a[2];
    var m = [k * x * x + c, k * x * y + s * z, k * x * z - s * y, 0, k * x * y - s * z, k * y * y + c, k * y * z + s * x, 0,
      k * x * z + s * y, k * y * z - s * x, k * z * z + c, 0, 0, 0, 0, 1];
    for (var r = 0; r < 3; r++) m[12 + r] = p[r] - (m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2]);
    return new Float32Array(m);
  }
  var UP = [0, 0, 1], ZERO = [0, 0, 0], STILL = move(0, 0, 0);
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2; }

  // --- Shaders ---
  var VERT = '#version 300 es\n' +
    'layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in float aMat; layout(location=3) in vec2 aLit; layout(location=4) in vec2 aPic;' +
    'uniform mat4 uModel,uView; uniform vec3 uLo; uniform float uStep;' +
    'out vec3 vP,vN; out vec2 vL,vU; flat out int vM;' +
    'void main(){ vec4 w=uModel*vec4(aPos*uStep+uLo,1.); vP=w.xyz; vN=mat3(uModel)*aNor; vL=aLit/16384.; vU=aPic/8192.; vM=int(aMat+.5); gl_Position=uView*w; }';
  var COMMON = 'precision highp float; uniform float uNight; uniform sampler2D uEnvD,uEnvN; uniform vec4 uRange;' +
    'vec3 open(vec3 t,float r){ return pow(t,vec3(2.6))*r; }' +
    'vec3 env(vec3 d,float lod){ vec2 u=vec2(.5+atan(d.x,d.y)/6.2831853,.5-asin(clamp(d.z,-1.,1.))/3.1415927);' +
    ' return mix(open(textureLod(uEnvD,u,lod).rgb,uRange.z),open(textureLod(uEnvN,u,lod).rgb,uRange.w),uNight); }' +
    'float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }' +
    // Keep colours true and roll off only the highlights
    'vec3 tone(vec3 c){ float p=max(c.r,max(c.g,c.b)); if(p<.76) return c;' +
    ' float n=1.-.0576/(p-.52); c*=n/p; float g=1.-1./(.15*(p-n)+1.); return mix(c,vec3(n),g); }' +
    'vec3 screen(vec3 c){ c=tone(max(c,0.)); return mix(c*12.92,1.055*pow(max(c,vec3(.0031)),vec3(1./2.4))-.055,step(.0031308,c))+(hash(gl_FragCoord.xy)-.5)/200.; }';
  var FRAG = '#version 300 es\n' + COMMON +
    'in vec3 vP,vN; in vec2 vL,vU; flat in int vM; out vec4 oC;' +
    'uniform vec3 uEye,uProbe,uKey; uniform vec4 uPal[48]; uniform float uKind[48]; uniform sampler2D uDay,uDark,uPics; uniform float uLit,uHot,uClock; uniform vec3 uTrunk; uniform vec2 uSide; uniform float uGlow;' +
    'float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }' +
    'float grain(vec2 p){ float a=noise(p*vec2(2.2,34.)+7.),b=noise(p*vec2(6.,120.)+3.); return .80+.26*a+.14*b; }' +
    'float line(float d,float w){ float a=fwidth(d)*.75; return smoothstep(w+a,w-a,abs(d)); }' +
    'void main(){' +
    ' vec4 pal=uPal[vM]; vec3 base=pal.rgb; float ro=pal.a; int kind=int(uKind[vM]+.5);' +
    ' vec3 n=normalize(vN),v=normalize(uEye-vP); if(dot(n,v)<0.) n=normalize(n-1.02*dot(n,v)*v);' +
    ' if(kind==8){ vec2 p=vec2(vP.x-.25,vP.z-1.02)/1.6; vec3 day=mix(vec3(.80,.90,1.),vec3(.30,.55,.92),smoothstep(-.1,1.05,p.y));' +
    '  float cl=noise(p*vec2(3.,7.)+vec2(uClock*.012,2.))*.6+noise(p*vec2(7.,15.)+vec2(uClock*.02,0.))*.4; day=mix(day,vec3(1.),smoothstep(.50,.80,cl)*.85);' +
    '  vec3 dark=mix(vec3(.040,.055,.13),vec3(.008,.012,.035),p.y); vec2 g=floor(p*34.),f=fract(p*34.)-.5; float h=hash(g); vec2 o=(vec2(hash(g+3.),hash(g+9.))-.5)*.6;' +
    '  dark+=vec3(1.,.95,.85)*step(.90,h)*smoothstep(.16,.02,length(f-o))*(.5+.5*sin(uClock*(1.+h*2.)+h*60.))*1.1; float m=length(p-vec2(.17,.78)); dark+=vec3(1.,.95,.82)*(smoothstep(.075,.066,m)*1.1+.10*smoothstep(.30,.05,m));' +
    '  oC=vec4(screen(mix(day*1.15,dark,uNight)),1.); return; }' +
    ' vec3 pic=vec3(1.); if(kind==9||kind==10) pic=pow(texture(uPics,vec2(vU.x,1.-vU.y)).rgb,vec3(2.2));' +
    ' vec3 r=reflect(-v,n); float f=pow(1.-max(dot(n,v),0.),5.);' +
    ' if(kind==10){ vec3 c=pic*mix(1.12,1.5,uNight)+env(r,2.)*(.02+.4*f); oC=vec4(screen(c*(1.+uHot*.12)),1.); return; }' +
    ' if(kind==9) base=pic;' +
    ' if(kind==2){ base*=abs(n.z)>.7?grain(vP.x<-2.3?vP.yx:vP.xy):grain(vec2(vP.z,vP.x+vP.y)); }' +
    ' if(kind==6){ float row=floor(vP.y/.145),x=vP.x/1.35+hash(vec2(row,4.))*3.,b=floor(x); base*=(.86+.24*hash(vec2(row,b)))*grain(vec2(vP.x+b*3.,vP.y+row)*.8);' +
    '  float e=min(fract(vP.y/.145),1.-fract(vP.y/.145))*.145,q=min(fract(x),1.-fract(x))*1.35;' +
    '  float a=fwidth(vP.y)+fwidth(vP.x); base*=1.-.55*(1.-smoothstep(.0012,.0012+a,min(e,q)))*min(1.,.004/a); }' +
    ' if(kind==7){ vec2 p=vP.xy-vec2(.05,-.45); float d=length(p); vec3 cream=vec3(.80,.70,.52),gold=vec3(.52,.33,.10); float k=line(d-1.05,.016)+line(d-.985,.005); base=mix(base,cream,min(k,1.));' +
    '  for(int i=0;i<3;i++){ float t=float(i)*1.0472+.35; vec2 q=mat2(cos(t),sin(t),-sin(t),cos(t))*p; float z=length(q*vec2(1.,2.55))-.86; base=mix(base,i==1?gold:cream,line(z/length(vec2(q.x,q.y*6.5)/length(q*vec2(1.,2.55))),.007)); }' +
    '  base=mix(base,gold,smoothstep(.085+fwidth(d),.085,d)); base=mix(base,cream,line(d-.125,.006)); base*=.90+.18*noise(vP.xy*190.); }' +
    ' vec3 irr; if(uLit>.5){ vec2 u=vec2(vL.x,1.-vL.y); irr=mix(open(texture(uDay,u).rgb,uRange.x),open(texture(uDark,u).rgb,uRange.y),uNight); }' +
    ' else { vec3 k=normalize(uKey-vP); irr=uProbe*(.52+.36*n.z*.5+.75*max(dot(n,k)*.6+.4,0.)); }' +
    ' float seen=clamp(dot(irr,vec3(.3,.55,.15))/mix(.50,.16,uNight),.12,1.15); vec3 c;' +
    ' if(kind==1){ vec3 F=base+(1.-base)*f*.6; c=env(r,ro*7.)*F*seen*1.15+base*irr*.22; }' +
    ' else if(kind==4){ c=ro>1.5?base*(mix(.45,2.6,uNight)+irr*mix(.6,.1,uNight)):base*mix(.95,3.2,uNight); }' +
    ' else { float F0=kind==3?.05:kind==2||kind==6?.04:.025,amt=kind==5||kind==7||kind==11?0.:1.; c=base*irr+env(r,ro*7.)*(F0+(kind==3?.6:.32)*f*(1.-ro*.6))*seen*amt;' +
    '  if(kind==11) c*=1.+.5*step(.985,hash(floor(vP.xy*900.)))*(.5+.5*sin(uClock*2.+vP.x*400.)); }' +
    ' if(kind==12){ vec2 q=vP.xy-uTrunk.xy; float a=dot(q,uSide),bark=.55+.9*noise(vec2(atan(q.x,q.y)*24.,vP.z*42.)),near=dot(q,q); vec3 side=mix(vec3(.42,.66,.06),vec3(.03,.60,.40),smoothstep(-.15,.15,a));' +
    '  vec3 core=normalize(vec3(-q,.10)); float rim=pow(1.-max(dot(n,v),0.),2.6); c=c*(.7+.4*bark)+side*bark*uGlow*(rim*.30+max(dot(n,core)*.75+.25,0.)*.55/(1.+near/.010)); }' +
    ' c+=uHot*(base*(.05+.10*mix(1.,.5,uNight))+vec3(1.,.80,.50)*pow(1.-max(dot(n,v),0.),2.5)*.35);' +
    ' oC=vec4(screen(c),1.); }';
  // Soft dark patches under the room, the robot and the ball
  var PATCH_V = '#version 300 es\nuniform mat4 uView; uniform vec4 uBox; uniform float uZ; out vec2 vU; void main(){ vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.; vU=p; gl_Position=uView*vec4(uBox.xy+p*uBox.zw,uZ,1.); }';
  var PATCH_F = '#version 300 es\nprecision highp float; in vec2 vU; out vec4 oC; uniform float uDark,uSquare; void main(){ vec2 q=abs(vU); float d=uSquare>.5?length(max(q-.76,0.))/.24:length(vU); float a=1.-smoothstep(0.,1.,d); oC=vec4(0.,0.,0.,a*a*uDark); }';
  // The glass of the snow case, and the flakes inside it
  var GLASS_V = '#version 300 es\nlayout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; uniform mat4 uView; out vec3 vP,vN; void main(){ vP=aPos; vN=aNor; gl_Position=uView*vec4(aPos,1.); }';
  var GLASS_F = '#version 300 es\n' + COMMON + 'in vec3 vP,vN; out vec4 oC; uniform vec3 uEye; void main(){ vec3 v=normalize(uEye-vP),n=normalize(vN); if(dot(n,v)<0.) n=-n; float f=.05+.75*pow(1.-dot(n,v),4.); vec3 c=env(reflect(-v,n),1.2)*f; oC=vec4(screen(c)*min(1.,f*1.7),f*.55); }';
  var FLAKE_V = '#version 300 es\nuniform mat4 uView; uniform float uClock,uSize; out float vA; float h(float n){ return fract(sin(n*91.345)*47453.5453); }' +
    'void main(){ float i=float(gl_VertexID),s=.05+.05*h(i+.3),z=fract(h(i+.7)-uClock*s); vec3 p=vec3(1.80+(h(i)-.5)*1.0+.012*sin(uClock*.9+i),-.90+(h(i+.5)-.5)*.62+.012*cos(uClock*.7+i*2.),.755+z*.42); vA=smoothstep(0.,.08,z)*smoothstep(1.,.9,z); gl_Position=uView*vec4(p,1.); gl_PointSize=uSize*(.006+.006*h(i+.9))/gl_Position.w; }';
  var FLAKE_F = '#version 300 es\nprecision highp float; in float vA; out vec4 oC; void main(){ float a=smoothstep(.5,.2,length(gl_PointCoord-.5))*vA*.9; oC=vec4(a); }';
  // The tree's light. uRise is how far it has climbed, from the roots at 0 to the leaves at 1
  var TREE = '#version 300 es\nuniform mat4 uView; uniform vec3 uLo; uniform vec2 uRes; uniform float uStep,uClock,uNight,uRise,uHot;' +
    'float lit(float at){ return mix(.10,1.,smoothstep(uRise,uRise-.10,at))+1.6*smoothstep(.10,0.,abs(uRise-.05-at))*step(uRise,1.25); }' +
    'vec3 sway(vec3 p,float seed){ float k=clamp(p.z-.45,0.,1.); return vec3(sin(uClock*.7+p.z*9.+seed*1.7),cos(uClock*.6+p.x*9.+seed*2.9),.4*sin(uClock*.55+p.y*9.+seed))*.011*k; }' +
    'vec3 side(float s){ return s>0.?mix(vec3(.60,.84,.04),vec3(.74,.95,.10),uNight):mix(vec3(.02,.62,.46),vec3(.12,.90,.66),uNight); }';
  var STRAND_V = TREE + 'layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec4 c; layout(location=3) in float aSign; layout(location=4) in vec4 aPath; out float vA; out vec4 vC;' +
    'vec3 curve(float t){ float u=1.-t; return uLo+uStep*(u*u*u*a.xyz+3.*u*u*t*vec3(a.w,b.xy)+3.*u*t*t*vec3(b.zw,c.x)+t*t*t*c.yzw); }' +
    'void main(){ float t=float(gl_VertexID/2)/16.,y=float(gl_VertexID%2)*2.-1.,seed=aPath.z,at=mix(aPath.x,aPath.y,t),m=abs(aSign); bool thin=aPath.w>.002;' +
    ' vec3 off=sway(curve(t),seed); vec4 P=uView*vec4(curve(t)+off,1.),Q=uView*vec4(curve(t+.02)+off,1.); vec2 d=(Q.xy/Q.w-P.xy/P.w)*uRes+1e-5,n=normalize(vec2(-d.y,d.x));' +
    ' float wave=pow(.5+.5*cos(6.28318*(at*1.25-uClock*.3)+seed*1.1),4.),g=thin?.14+1.05*pow(m,1.2):.05+1.10*pow(m,1.5); g*=(.55+.75*wave)*lit(at)*(1.+.6*uHot); if(thin) g*=mix(1.25,.15,smoothstep(.35,1.,t));' +
    ' float w=(thin?mix(.0030,.0010,t):.0019)*uRes.y/P.w*SCALE,least=1.2*max(uRes.y/900.,1.); g*=min(w/least,1.)*mix(.80,.62,uNight); w=clamp(w,least,40.);' +
    ' P.xy+=n*y*w*2./uRes*P.w; vA=y; vC=vec4(side(aSign),g); gl_Position=P; }';
  STRAND_V = STRAND_V.replace('SCALE', (0.5 / Math.tan(FOV / 2)).toFixed(4));
  var STRAND_F = '#version 300 es\nprecision highp float; in float vA; in vec4 vC; out vec4 oC; uniform float uNight; void main(){ float a=vC.a*(exp(-vA*vA*3.6)-.027); oC=vec4(vC.rgb*a,min(a,1.)*(1.-uNight*.85)); }';
  var LEAF_V = TREE + 'layout(location=0) in vec3 a; layout(location=1) in float aSign; layout(location=2) in float aWrong; uniform vec3 uX,uY,uProbe; out vec2 vU; out vec4 vC; float h(float n){ return fract(sin(n*91.345)*47453.5453); }' +
    'void main(){ float i=float(gl_InstanceID),s=h(i),m=abs(aSign),r=s*6.2832+.35*sin(uClock*.8+s*20.),l=(.0135+.0060*h(i+.4))*mix(1.,1.3,aWrong); vec2 q=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.; vU=q; q=vec2(q.x*l,q.y*l*.46); q=vec2(q.x*cos(r)-q.y*sin(r),q.x*sin(r)+q.y*cos(r));' +
    ' vec3 p=a*uStep+uLo; p+=sway(p,s*6.)+uX*q.x+uY*q.y; vec3 day=side(aSign)*(.50+.42*h(i+.7))*min(uProbe*.42+.52,vec3(1.05)),dark=side(aSign)*(.12+.50*m*m)*(.55+.75*h(i+.7))*(.80+.20*sin(uClock*(1.+s)+s*50.));' +
    ' vC=vec4(mix(mix(day,dark,uNight),vec3(1.,.98,.92),aWrong)*mix(1.,min(lit(.96+.05*s),1.6),mix(.45,.9,uNight))*(1.+.25*uHot),1.); gl_Position=uView*vec4(p,1.); }';
  var LEAF_F = '#version 300 es\nprecision highp float; in vec2 vU; in vec4 vC; out vec4 oC; uniform float uNight; void main(){ float e=abs(vU.y)-(1.-vU.x*vU.x),f=fwidth(e),a=smoothstep(f*.5,-f*.8,e); if(a<.02) discard; float rib=smoothstep(.16,.02,abs(vU.y)); oC=vec4(vC.rgb*(1.-.22*(1.-uNight)*rib+.35*uNight*rib)*a,a*mix(1.,.55,uNight)); }';
  var NODE_V = TREE + 'layout(location=0) in vec3 a; layout(location=1) in float aOn; layout(location=2) in float aAt; out float vK; void main(){ gl_Position=uView*vec4(a*uStep+uLo,1.); vK=(.35+.65*aOn)*min(lit(aAt),1.7); gl_PointSize=max((.010+.012*aOn)*uRes.y/gl_Position.w*' + (0.5 / Math.tan(FOV / 2)).toFixed(4) + ',2.5); }';
  var NODE_F = '#version 300 es\nprecision highp float; in float vK; out vec4 oC; uniform float uNight; void main(){ float d=length(gl_PointCoord-.5)*2.,a=min((smoothstep(.45,.28,d)+.35*exp(-d*d*7.)*smoothstep(1.,.8,d))*vK,1.); oC=vec4(vec3(.95,1.,.78)*a,a*(1.-uNight*.7)); }';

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

  // --- Files ---
  function unpack(buf) {
    var bytes = new Uint8Array(buf), len = new DataView(buf).getUint32(0, true), at = 4 + len;
    var head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, at)));
    function take(n) { at += n; return bytes.subarray(at - n, at); }
    function deltas(n, out, step, off) {
      var lo = take(n), hi = take(n), prev = 0;
      for (var i = 0; i < n; i++) { var z = lo[i] | hi[i] << 8; prev = (prev + ((z >> 1) ^ -(z & 1))) & 65535; out[i * step + off] = prev; }
    }
    function attribute(slot, data, size, type, normal) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, size, type, normal, 0, 0);
    }
    head.groups.forEach(function (g) {
      var n = g.verts, i, k, lo, hi;
      var pos = new Uint16Array(n * 4), nor = new Int8Array(n * 4), idx = new Uint16Array(g.index);
      for (k = 0; k < 3; k++) deltas(n, pos, 4, k);
      for (k = 0; k < 3; k++) { lo = take(n); for (i = 0; i < n; i++) nor[i * 4 + k] = lo[i]; }
      g.vao = gl.createVertexArray(); gl.bindVertexArray(g.vao);
      attribute(0, pos, 4, gl.UNSIGNED_SHORT, false); attribute(1, nor, 4, gl.BYTE, true); attribute(2, take(n).slice(), 1, gl.UNSIGNED_BYTE, false);
      if (g.lit) { var l = new Uint16Array(n * 2); deltas(n, l, 2, 0); deltas(n, l, 2, 1); attribute(3, l, 2, gl.UNSIGNED_SHORT, false); }
      if (g.pic) { var u = new Uint16Array(n * 2); deltas(n, u, 2, 0); deltas(n, u, 2, 1); attribute(4, u, 2, gl.UNSIGNED_SHORT, false); }
      lo = take(g.index); hi = take(g.index);
      for (i = 0, k = 0; i < g.index; i++) { idx[i] = k - ((lo[i] | hi[i] << 8) << 16 >> 16); if (idx[i] === k) k++; }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
    });
    // The tree: Bézier strands (each point relative to the one before), leaves, neurons
    function each(slot, data, size, type, normal) { attribute(slot, data, size, type, normal); gl.vertexAttribDivisor(slot, 1); }
    function points(n) { var p = new Uint16Array(n * 4); for (var k = 0; k < 3; k++) deltas(n, p, 4, k); return p; }
    var T = head.tree, n = T.strands, p = new Uint16Array(n * 12), path = new Uint8Array(n * 4), i, k, col;
    for (k = 0; k < 12; k++) { deltas(n, p, 12, k); if (k > 2) for (i = 0; i < n; i++) p[i * 12 + k] += p[i * 12 + k - 3]; }
    T.strandVao = gl.createVertexArray(); gl.bindVertexArray(T.strandVao); each(0, p, 4, gl.UNSIGNED_SHORT, false);
    [0, 1, 2].forEach(function (k) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.UNSIGNED_SHORT, false, 24, k * 8); gl.vertexAttribDivisor(k, 1); });
    each(3, take(n).slice(), 1, gl.BYTE, true);
    for (k = 0; k < 4; k++) { col = take(n); for (i = 0; i < n; i++) path[i * 4 + k] = col[i]; }
    each(4, path, 4, gl.UNSIGNED_BYTE, true);
    T.leafVao = gl.createVertexArray(); gl.bindVertexArray(T.leafVao); each(0, points(T.leaves), 4, gl.UNSIGNED_SHORT, false); each(1, take(T.leaves).slice(), 1, gl.BYTE, true); each(2, take(T.leaves).slice(), 1, gl.UNSIGNED_BYTE, false);
    T.nodeVao = gl.createVertexArray(); gl.bindVertexArray(T.nodeVao); attribute(0, points(T.nodes), 4, gl.UNSIGNED_SHORT, false); attribute(1, take(T.nodes).slice(), 1, gl.UNSIGNED_BYTE, true); attribute(2, take(T.nodes).slice(), 1, gl.UNSIGNED_BYTE, true);
    gl.bindVertexArray(null);
    return head;
  }
  function texture(name, mips, wrap) {
    var img = new Image(); img.src = FILES + name + V;
    return img.decode().then(function () {
      var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img);
      if (mips) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
  }
  function isNight() { return root.getAttribute('data-theme') === 'dark'; }

  function start(room, tex) {
    var main = program(VERT, FRAG), patch = program(PATCH_V, PATCH_F), glass = program(GLASS_V, GLASS_F), flake = program(FLAKE_V, FLAKE_F);
    var strand = program(STRAND_V, STRAND_F), leaf = program(LEAF_V, LEAF_F), node = program(NODE_V, NODE_F), tree = room.tree, rise = 2; // rise: light climbing the tree
    var pal = new Float32Array(48 * 4), kinds = new Float32Array(48);
    room.palette.forEach(function (c, i) {
      for (var k = 0; k < 3; k++) pal[i * 4 + k] = Math.pow(parseInt(c[0].substr(1 + k * 2, 2), 16) / 255, 2.2);
      pal[i * 4 + 3] = c[2]; kinds[i] = c[1];
    });
    var none = gl.createVertexArray(), box = gl.createVertexArray();
    (function () { // four sides and the top of the snow case
      var x0 = 1.275, x1 = 2.325, y0 = -1.235, y1 = -0.565, z0 = 0.735, z1 = 1.185, d = [];
      [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]],
        [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [0, 1, 0]], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [-1, 0, 0]],
        [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]]].forEach(function (q) { [0, 1, 2, 0, 2, 3].forEach(function (i) { d = d.concat(q[i], q[4]); }); });
      gl.bindVertexArray(box); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.bindVertexArray(null);
    })();
    gl.enable(gl.DEPTH_TEST);

    // --- State ---
    var view = { at: [0, 0, 1.3], az: HOME.az * DEG, el: HOME.el * DEG, far: 0 }, glide = null;
    var spot = 0, hot = 0, heat = {}, night = isNight() ? 1 : 0;
    var playing = !calm.matches, seen = false, dirty = true, last = 0, frame = 0, clock = 0, drag = null, spin = 0, zoom = 1;
    var bot = { x: 0.0, y: -0.55, face: 40 * DEG, path: [], stride: 0, speed: 0, wave: 2.6, look: 0, nod: 0, lean: 0, up: 0, squash: 0, grip: 0, reach: 0, aim: null };
    var ball = { x: REST[0], y: REST[1], z: REST[2], roll: 0, mode: 'rest', t: 0, from: null, by: null };
    var shot = { t: -1, want: false };
    var needle = 92, eye = [0, 0, 0], proj = STILL, base = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], size = [1, 1];

    function axes(az, el) {
      var z = [Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el), Math.sin(el)], x = norm(cross(UP, z));
      return [x, cross(z, x), z];
    }
    // Where to stand and what to look at so the whole room fills the stage
    function fitRoom(az, el) {
      var b = axes(az, el), tx = Math.tan(FOV / 2) * 0.94 * size[0] / size[1], ty = Math.tan(FOV / 2) * 0.90, at = [-0.08, 0.08, 1.3], far = 0, i, k;
      for (k = 0; k < 6; k++) {
        var lo = [1e9, 1e9], hi = [-1e9, -1e9]; far = 0;
        for (var pass = 0; pass < 2; pass++) for (i = 0; i < 8; i++) {
          var p = sub([ROOM[i & 1][0], ROOM[i >> 1 & 1][1], ROOM[i >> 2 & 1][2]], at), z = dot(p, b[2]), x = dot(p, b[0]), y = dot(p, b[1]);
          if (!pass) far = Math.max(far, z + Math.abs(x) / tx, z + Math.abs(y) / ty);
          else { lo = [Math.min(lo[0], x / (far - z)), Math.min(lo[1], y / (far - z))]; hi = [Math.max(hi[0], x / (far - z)), Math.max(hi[1], y / (far - z))]; }
        }
        var mx = (lo[0] + hi[0]) / 2 * far, my = (lo[1] + hi[1]) / 2 * far;
        at = [0, 1, 2].map(function (j) { return at[j] + b[0][j] * mx + b[1][j] * my; });
      }
      return { at: at, az: az, el: el, far: far };
    }
    function goal(s) {
      var aspect = size[0] / size[1];
      if (!s) return fitRoom(HOME.az * DEG, HOME.el * DEG);
      var o = SPOTS[s], t = Math.tan(FOV / 2);
      return { at: o.at, az: o.az * DEG, el: o.el * DEG, far: Math.max(o.h / 2 / t, o.w / 2 / (t * aspect)) + 0.35 };
    }
    function fly(s) {
      var to = goal(s); zoom = 1; spin = 0;
      if (calm.matches || !view.far) { view = { at: to.at.slice(), az: to.az, el: to.el, far: to.far }; glide = null; }
      else glide = { from: { at: view.at.slice(), az: view.az, el: view.el, far: view.far }, to: to, t: 0 };
      redraw();
    }

    // --- The robot's walk: by way of the rug, so it never crosses the furniture ---
    function walkTo(x, y, via) {
      var hub = [-0.35, 0.05], far = Math.hypot(x - bot.x, y - bot.y); bot.path = [];
      if (far < 0.05) return;
      if (bot.via) bot.path.push(bot.via);
      if (far > 1.3 && Math.hypot(bot.x - hub[0], bot.y - hub[1]) > 0.5) bot.path.push(hub);
      if (via) bot.path.push(via);
      bot.path.push([x, y]); bot.via = via;
      if (calm.matches) { bot.x = x; bot.y = y; bot.path = []; bot.face = view.az; }
    }
    function angle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
    function stepBot(dt) {
      var to = bot.path[0], want;
      if (to) {
        var dx = to[0] - bot.x, dy = to[1] - bot.y, d = Math.hypot(dx, dy); want = Math.atan2(dx, -dy);
        var off = Math.abs(angle(want - bot.face)), cap = bot.path.length > 1 ? 1.15 : Math.min(1.15, 0.12 + d * 2.6);
        bot.speed += (cap * Math.max(0, 1 - off * 1.4) - bot.speed) * Math.min(1, dt * 7);
        var s = Math.min(d, bot.speed * dt); bot.x += dx / (d || 1) * s; bot.y += dy / (d || 1) * s; bot.stride += s / 0.085;
        if (d < (bot.path.length > 1 ? 0.12 : 0.012)) { bot.path.shift(); if (!bot.path.length) bot.wave = 2.4; }
      } else { bot.speed *= Math.exp(-dt * 10); want = bot.aim === null ? view.az : bot.aim; bot.stride += (Math.round(bot.stride / Math.PI) * Math.PI - bot.stride) * Math.min(1, dt * 8); }
      bot.face += angle(want - bot.face) * Math.min(1, dt * (to ? 8 : 4)); bot.wave = Math.max(0, bot.wave - dt);
      var h = bot.aim !== null ? 0 : hot && SPOTS[hot] ? angle(Math.atan2(SPOTS[hot].mark[0] - bot.x, -(SPOTS[hot].mark[1] - bot.y)) - bot.face) : 0.22 * Math.sin(clock * 0.6);
      bot.look += (clamp(h, -1.1, 1.1) - bot.look) * Math.min(1, dt * 5);
    }
    // --- The shot: the robot bends down, picks up the ball, jumps and throws ---
    function part(t, a, b) { t = clamp((t - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
    function mix(a, b, u) { return a + (b - a) * u; }
    // A point in front of the robot, `ahead` of its middle and `high` above its feet
    function before(ahead, high) {
      var c = Math.cos(bot.lean), s = Math.sin(bot.lean), y = ahead * c + (high - 0.12) * s, z = 0.12 - ahead * s + (high - 0.12) * c;
      return [bot.x + Math.sin(bot.face) * y, bot.y - Math.cos(bot.face) * y, z * (1 - bot.squash) + bot.up];
    }
    function send(mode) { ball.mode = mode; ball.t = 0; ball.from = [ball.x, ball.y, ball.z]; }
    function stepShot(dt) {
      if (shot.t < 0) {
        if (!shot.want || spot !== 6 || bot.path.length || ball.mode !== 'rest') return;
        bot.aim = Math.atan2(RIM[0] - bot.x, bot.y - RIM[1]); bot.wave = 0;
        if (bot.speed > 0.05 || Math.abs(angle(bot.aim - bot.face)) > 0.08) return;
        shot.t = 0; shot.want = false;
      }
      var was = shot.t, t = shot.t += dt, go = 1.75, p, u;
      // Bend down, lift, crouch, jump and throw, then hop when the ball drops in
      bot.lean = (25 * part(t, 0, 0.35) - 25 * part(t, 0.5, 0.95) - 9 * part(t, 1.1, 1.45) + 9 * part(t, 1.55, go)) * DEG;
      bot.squash = 0.10 * part(t, 1.1, 1.45) * (1 - part(t, 1.52, 1.66)) + 0.07 * part(t, 2.02, 2.1) * (1 - part(t, 2.12, 2.35));
      bot.grip = part(t, 0, 0.35) * (1 - part(t, 3.0, 3.35));
      bot.reach = (35 + 25 * part(t, 0.5, 0.95) + 78 * part(t, 1.55, go) + 20 * part(t, go, 2.0)) * DEG;
      bot.nod = (14 * part(t, 0, 0.35) - 14 * part(t, 0.5, 0.95) - 24 * part(t, 0.95, 1.3) + 24 * part(t, 2.7, 3.2)) * DEG;
      u = (t - 1.58) / 0.48; bot.up = u > 0 && u < 1 ? 0.30 * u * (1 - u) : 0;
      [2.95, 3.27].forEach(function (a) { u = (t - a) / 0.3; if (u > 0 && u < 1) bot.up = 0.24 * u * (1 - u); });
      if (t < go) {
        if (was < 0.42 && t >= 0.42) send('held');
        if (ball.mode === 'held') {
          u = part(t, 1.55, go); p = before(mix(0.19, 0.205, u), mix(0.17, 0.42, u) - 0.02 * part(t, 1.1, 1.45) * (1 - u)); u = part(t, 0.42, 0.95);
          ball.x = mix(ball.from[0], p[0], u); ball.y = mix(ball.from[1], p[1], u); ball.z = Math.max(0.12, mix(ball.from[2], p[2], u));
        }
      } else if (was < go) {
        p = before(0.205, 0.42); ball.x = p[0]; ball.y = p[1]; ball.z = p[2]; send('air');
        var peak = RIM[2] + 0.42, rise = Math.sqrt(2 * PULL * (peak - ball.z)); u = rise / PULL + Math.sqrt(2 * (peak - RIM[2]) / PULL);
        ball.by = [(RIM[0] - ball.x) / u, (RIM[1] - ball.y) / u, rise, u];
      }
      if (t > 3.5) bot.aim = null;
      if (t > 3.6 && !bot.wave) bot.wave = 2.4;
      if (t > 4.6) stopShot();
    }
    function stopShot() { // also when the visitor moves on: a ball still in hand drops and rolls back
      if (ball.mode === 'held') send('drop');
      shot.t = -1; bot.aim = null; bot.lean = bot.up = bot.squash = bot.grip = bot.nod = 0;
    }
    function stepBall(dt) {
      var t = ball.t += dt, f = ball.from, u, z = 0;
      if (ball.mode === 'air') {
        ball.x = f[0] + ball.by[0] * t; ball.y = f[1] + ball.by[1] * t; ball.z = f[2] + ball.by[2] * t - PULL / 2 * t * t; ball.roll -= dt * 7;
        if (t >= ball.by[3]) { ball.x = RIM[0]; ball.y = RIM[1]; ball.z = RIM[2]; send('net'); }
      } else if (ball.mode === 'net') { // the net slows it, then it falls
        ball.z = f[2] - 1.3 * t - PULL / 2 * t * t; if (ball.z <= 0.12) { ball.z = 0.12; send('roll'); }
      } else { // bounce and roll back to its place by the robot's feet
        var drop = ball.mode === 'drop', h = drop ? 0.05 : 0.75, k = t; u = Math.min(1, t / (drop ? 0.9 : 2.4));
        for (var i = 0; i < 5; i++) { var w = Math.sqrt(8 * h / PULL); if (k < w) { z = 4 * h * (k / w) * (1 - k / w); break; } k -= w; h *= 0.42; }
        u = u * (2 - u); ball.x = mix(f[0], REST[0], u); ball.y = mix(f[1], REST[1], u); ball.z = 0.12 + z + (drop ? (f[2] - 0.12) * Math.max(0, 1 - t / 0.2) : 0); ball.roll += dt * 6 * (1 - u);
        if (t >= (drop ? 0.9 : 2.4)) { ball.mode = 'rest'; ball.x = REST[0]; ball.y = REST[1]; ball.z = REST[2]; }
      }
    }

    function probe(x, y) { // light on the floor at a point, for things that move
      var p = room.probe, i = clamp((x - p.x[0]) / (p.x[1] - p.x[0]) * p.n[0] - 0.5, 0, p.n[0] - 1), j = clamp((y - p.y[0]) / (p.y[1] - p.y[0]) * p.n[1] - 0.5, 0, p.n[1] - 1);
      var i0 = Math.floor(i), j0 = Math.floor(j), fi = i - i0, fj = j - j0, o = [0, 0, 0];
      for (var a = 0; a < 2; a++) for (var b = 0; b < 2; b++) {
        var k = 3 * (Math.min(p.n[1] - 1, j0 + b) * p.n[0] + Math.min(p.n[0] - 1, i0 + a)), w = (a ? fi : 1 - fi) * (b ? fj : 1 - fj);
        for (var c = 0; c < 3; c++) o[c] += w * (p.day[k + c] * (1 - night) + p.night[k + c] * night) / 100;
      }
      return o;
    }
    function fixed(name) { var a = room.amb[name]; return [0, 1, 2].map(function (c) { return a[0][c] * (1 - night) + a[1][c] * night; }); }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3.4e6 / (canvas.clientWidth * canvas.clientHeight || 1))), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      if (size[0] !== w || size[1] !== h) { size = [w, h]; if (glide) glide.to = goal(spot); else if (spot) view.far = goal(spot).far; else view = fitRoom(view.az, view.el); }
      base = axes(view.az, view.el); var far = view.far / zoom;
      eye = [view.at[0] + base[2][0] * far, view.at[1] + base[2][1] * far, view.at[2] + base[2][2] * far];
      var x = base[0], y = base[1], z = base[2];
      proj = mul(perspective(FOV, w / h, Math.max(0.2, far - 6), far + 9), new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]));
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      [tex.day || tex.night, tex.night || tex.day, tex.envDay, tex.envNight, tex.pics].forEach(function (t, i) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
      function shade(px, py, rx, ry, z0, dark, square) {
        gl.uniform4f(patch.u.uBox, px, py, rx, ry); gl.uniform1f(patch.u.uZ, z0); gl.uniform1f(patch.u.uDark, dark); gl.uniform1f(patch.u.uSquare, square); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.useProgram(patch.p); gl.uniformMatrix4fv(patch.u.uView, false, proj); gl.bindVertexArray(none);
      shade(-0.05, -0.05, 3.55, 3.05, -0.24, 0.20 + 0.45 * night, 1);
      gl.depthMask(true); gl.disable(gl.BLEND);

      gl.useProgram(main.p); var u = main.u;
      gl.uniformMatrix4fv(u.uView, false, proj); gl.uniform3fv(u.uLo, room.lo); gl.uniform1f(u.uStep, room.step); gl.uniform3fv(u.uEye, eye);
      gl.uniform4fv(u.uPal, pal); gl.uniform1fv(u.uKind, kinds); gl.uniform1f(u.uNight, night); gl.uniform1f(u.uClock, clock); gl.uniform4fv(u.uRange, room.range);
      gl.uniform3fv(u.uTrunk, tree.at); gl.uniform2fv(u.uSide, tree.side); gl.uniform1f(u.uGlow, (0.16 + 0.84 * night) * clamp(rise + 0.15, 0.2, 1));
      gl.uniform3f(u.uKey, 5.5 + (1.42 - 5.5) * night, -5.5 + (1.98 + 5.5) * night, 5.2 + (1.5 - 5.2) * night);
      gl.uniform1i(u.uDay, 0); gl.uniform1i(u.uDark, 1); gl.uniform1i(u.uEnvD, 2); gl.uniform1i(u.uEnvN, 3); gl.uniform1i(u.uPics, 4);
      var swing = Math.sin(bot.stride) * clamp(bot.speed * 2.2, 0, 1), bob = Math.abs(Math.cos(bot.stride)) * 0.010 * clamp(bot.speed * 2, 0, 1);
      var onRug = Math.hypot(bot.x - 0.05, bot.y + 0.45) < 1.18 ? 0.012 : 0;
      var body = mul(move(bot.x, bot.y, onRug + bob + bot.up), turn(ZERO, UP, bot.face)), lit = probe(bot.x, bot.y), SIDE = [1, 0, 0];
      if (bot.squash) body = mul(body, new Float32Array([1 + bot.squash / 2, 0, 0, 0, 0, 1 + bot.squash / 2, 0, 0, 0, 0, 1 - bot.squash, 0, 0, 0, 0, 1]));
      var chest = bot.lean ? mul(body, turn([0, 0, 0.12], SIDE, bot.lean)) : body;
      var wave = clamp(bot.wave * 2, 0, 1), dial = mul(move(-2.8 + 0.046, 0.86, 1.98), new Float32Array([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1]));
      room.groups.forEach(function (g) {
        var m = STILL, p = null, to;
        if (g.robot) {
          to = g.name === 'rb_head' ? bot.look : g.name === 'rb_key' ? clock * 1.6 : g.name === 'rb_legR' ? 26 * DEG * swing : g.name === 'rb_legL' ? -26 * DEG * swing :
            g.name === 'rb_swing' ? mix(24 * DEG * swing, -bot.reach, bot.grip) : g.name === 'rb_wave' ? mix((wave * (24 + 20 * Math.sin(clock * 9)) - (1 - wave) * 8) * DEG, 62 * DEG, bot.grip) : null;
          m = g.name === 'rb_legR' || g.name === 'rb_legL' ? body : chest; p = lit;
          if (g.name === 'rb_head' && bot.nod) m = mul(m, turn(g.pivot, SIDE, bot.nod));
          if (g.name === 'rb_wave' && bot.grip) m = mul(m, turn(g.pivot, SIDE, (Math.PI - bot.reach) * bot.grip)); // this arm is modeled pointing up
          if (to !== null) m = mul(m, turn(g.pivot, g.axis, to - (g.rest || 0) * DEG));
        } else if (g.move === 'needle') { m = mul(dial, turn(ZERO, UP, -(-120 + 240 * needle / 100) * DEG)); p = fixed('dial'); }
        else if (g.move === 'ball') { m = mul(move(ball.x, ball.y, ball.z), turn(ZERO, norm([1, 0.4, 0.3]), ball.roll + 0.5)); p = probe(ball.x, ball.y); }
        else if (g.move === 'rings') { m = turn(g.pivot, g.axis, clock * 0.12); p = fixed('globe'); }
        else if (g.move === 'globe') { m = turn(g.pivot, g.axis, -clock * 0.2); p = fixed('globe'); }
        else if (g.move === 'tree') p = probe(-1.9, -1.5);
        gl.uniformMatrix4fv(u.uModel, false, m); gl.uniform1f(u.uLit, p ? 0 : 1); if (p) gl.uniform3fv(u.uProbe, p);
        gl.uniform1f(u.uHot, g.spot ? heat[g.spot] || 0 : 0);
        gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.index, gl.UNSIGNED_SHORT, 0);
      });

      gl.enable(gl.BLEND); gl.depthMask(false);
      gl.useProgram(patch.p); gl.bindVertexArray(none); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -2);
      shade(bot.x, bot.y, 0.21, 0.18, onRug + 0.003, 0.55, 0); shade(ball.x, ball.y, 0.17 + ball.z * 0.06, 0.17 + ball.z * 0.06, 0.003, 0.6 * clamp(1.15 - ball.z * 0.55, 0.05, 1), 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      [[strand, tree.strandVao], [leaf, tree.leafVao], [node, tree.nodeVao]].forEach(function (a, i) {
        var v = a[0].u; gl.useProgram(a[0].p); gl.bindVertexArray(a[1]); gl.uniformMatrix4fv(v.uView, false, proj); gl.uniform3fv(v.uLo, room.lo); gl.uniform1f(v.uStep, room.step); gl.uniform2f(v.uRes, w, h);
        gl.uniform1f(v.uClock, clock); gl.uniform1f(v.uNight, night); gl.uniform1f(v.uRise, rise); gl.uniform1f(v.uHot, heat[9] || 0);
        if (i === 1) { gl.uniform3fv(v.uX, x); gl.uniform3fv(v.uY, y); gl.uniform3fv(v.uProbe, probe(-1.9, -1.5)); }
        if (i === 2) gl.drawArrays(gl.POINTS, 0, tree.nodes); else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, i ? 4 : 34, i ? tree.leaves : tree.strands);
      });
      gl.bindVertexArray(none); gl.useProgram(flake.p); gl.uniformMatrix4fv(flake.u.uView, false, proj); gl.uniform1f(flake.u.uClock, clock + 20); gl.uniform1f(flake.u.uSize, h / Math.tan(FOV / 2)); gl.drawArrays(gl.POINTS, 0, 170);
      gl.useProgram(glass.p); gl.uniformMatrix4fv(glass.u.uView, false, proj); gl.uniform3fv(glass.u.uEye, eye); gl.uniform1f(glass.u.uNight, night); gl.uniform4fv(glass.u.uRange, room.range);
      gl.uniform1i(glass.u.uEnvD, 2); gl.uniform1i(glass.u.uEnvN, 3); gl.bindVertexArray(box); gl.drawArrays(gl.TRIANGLES, 0, 30);
      gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
      place();
    }

    // --- Labels over the scene ---
    function project(p) {
      var q = [0, 1, 3].map(function (r) { return proj[r] * p[0] + proj[4 + r] * p[1] + proj[8 + r] * p[2] + proj[12 + r]; });
      return [(q[0] / q[2] * 0.5 + 0.5) * canvas.clientWidth, (0.5 - q[1] / q[2] * 0.5) * canvas.clientHeight];
    }
    var marks = {}, items = {};
    list.querySelectorAll('details').forEach(function (d) {
      var n = +d.getAttribute('data-spot'), b = document.createElement('button'), t = document.createElement('span');
      b.type = 'button'; b.className = 'study-mark'; b.tabIndex = -1; b.setAttribute('aria-hidden', 'true');
      t.textContent = d.querySelector('summary').textContent; b.appendChild(t); stage.appendChild(b); marks[n] = b; items[n] = d;
      b.addEventListener('click', function () { choose(n); });
      b.addEventListener('pointerenter', function () { warm(n); }); b.addEventListener('pointerleave', function () { warm(0); });
      d.addEventListener('pointerenter', function () { warm(n); }); d.addEventListener('pointerleave', function () { warm(0); });
      d.addEventListener('toggle', function () { if (d.open && spot !== n) show(n); else if (!d.open && spot === n) show(0); });
    });
    function place() {
      for (var n in marks) {
        var p = project(SPOTS[n].mark); marks[n].style.transform = 'translate(' + p[0].toFixed(1) + 'px,' + p[1].toFixed(1) + 'px)';
      }
      if (!say.hidden) { var s = project([bot.x, bot.y, 0.60]); say.style.transform = 'translate(' + clamp(s[0], 110, canvas.clientWidth - 110).toFixed(1) + 'px,' + s[1].toFixed(1) + 'px)'; }
    }
    function warm(n) {
      if (hot === n) return;
      if (marks[hot]) marks[hot].classList.remove('on');
      hot = n; canvas.style.cursor = n ? 'pointer' : ''; if (marks[n]) marks[n].classList.add('on'); redraw();
    }

    // --- Choosing an object: from the list, a label or the object itself ---
    function choose(n) {
      if (n && !items[n].open) { for (var k in items) if (+k !== n) items[k].open = false; items[n].open = true; }
      else if (!n) for (var j in items) items[j].open = false;
      else if (n === 6 && shot.t < 0) { shot.want = true; redraw(); }
      else if (n === 9) { rise = 0; redraw(); }
    }
    function show(n, first) {
      if (n && spot) for (var k in items) if (+k !== n && items[k].open) items[k].open = false;
      stopShot(); shot.want = n === 6 && playing; if (n === 9 && playing) rise = -0.35;
      spot = n; say.hidden = true; back.hidden = !n; stage.classList.toggle('near', !!n);
      fly(n);
      if (n) walkTo(SPOTS[n].stand[0], SPOTS[n].stand[1], SPOTS[n].via);
      else walkTo(0.0, -0.55);
      if (n && !first) items[n].scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'nearest' });
    }
    back.addEventListener('click', function () { choose(0); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && spot) choose(0); });

    // Which object is under the pointer: the nearest box the ray meets
    function pick(e) {
      var r = canvas.getBoundingClientRect(), t = Math.tan(FOV / 2), nx = ((e.clientX - r.left) / r.width * 2 - 1) * t * r.width / r.height, ny = (1 - (e.clientY - r.top) / r.height * 2) * t;
      var d = [0, 1, 2].map(function (k) { return base[0][k] * nx + base[1][k] * ny - base[2][k]; }), best = 0, near = 1e9;
      for (var n in room.boxes) {
        var b = room.boxes[n], lo = 0, hi = 1e9;
        for (var k = 0; k < 3; k++) { var p = (b[0][k] - 0.04 - eye[k]) / d[k], q = (b[1][k] + 0.04 - eye[k]) / d[k]; lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q)); }
        if (lo <= hi && lo < near) { near = lo; best = +n; }
      }
      var c = sub([ball.x, ball.y, ball.z], eye), along = dot(c, d) / dot(d, d); // the ball counts as the hoop
      return along < near && Math.hypot(c[0] - d[0] * along, c[1] - d[1] * along, c[2] - d[2] * along) < 0.17 ? 6 : best;
    }
    canvas.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp, moved: false }; spin = 0; canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag) { if (e.pointerType === 'mouse') warm(pick(e)); return; }
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y, dt = Math.max(8, e.timeStamp - drag.t) / 1000;
      if (!drag.moved) { drag.moved = true; if (glide) { glide = null; } canvas.style.cursor = 'grabbing'; dx = dy = 0; }
      orbit(-dx * 0.0045, e.pointerType === 'mouse' ? dy * 0.0035 : 0); spin = 0.6 * spin - 0.4 * clamp(dx * 0.0045 / dt, -3, 3);
      drag.x = e.clientX; drag.y = e.clientY; drag.t = e.timeStamp; redraw();
    });
    function orbit(a, b) { view.az = clamp(view.az + a, 6 * DEG, 84 * DEG); view.el = clamp(view.el + b, 5 * DEG, 58 * DEG); if (!spot && !glide) view = fitRoom(view.az, view.el); }
    function drop(e) {
      if (!drag) return;
      if (e.type === 'pointerup' && !drag.moved) { var n = pick(e); if (n) choose(n); }
      if (e.timeStamp - drag.t > 90) spin = 0;
      canvas.style.cursor = ''; drag = null; redraw();
    }
    canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
    canvas.addEventListener('pointerleave', function () { if (!drag) warm(0); });
    canvas.addEventListener('keydown', function (e) {
      var k = { ArrowLeft: [-0.08, 0], ArrowRight: [0.08, 0], ArrowUp: [0, 0.06], ArrowDown: [0, -0.06] }[e.key];
      if (k) { e.preventDefault(); glide = null; orbit(k[0], k[1]); redraw(); }
    });

    // --- Time ---
    function tick(now) {
      frame = 0; var dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016), busy = false; last = now;
      if (glide) {
        glide.t = Math.min(1, glide.t + dt / 1.25); var k = ease(glide.t), a = glide.from, b = glide.to;
        view.at = [0, 1, 2].map(function (i) { return a.at[i] + (b.at[i] - a.at[i]) * k; }); view.az = a.az + (b.az - a.az) * k; view.el = a.el + (b.el - a.el) * k;
        view.far = Math.exp(Math.log(a.far) + (Math.log(b.far) - Math.log(a.far)) * k); busy = true; if (glide.t === 1) glide = null;
      } else if (!drag && Math.abs(spin) > 0.004) { orbit(spin * dt, 0); spin *= Math.exp(-dt * 4); busy = true; } else if (!drag) spin = 0;
      var want = isNight() ? 1 : 0;
      if (night !== want && (want ? tex.night : tex.day)) { night = calm.matches ? want : clamp(night + (want - night > 0 ? 1 : -1) * dt / 0.9, 0, 1); busy = true; }
      for (var n in SPOTS) { var h = +n === hot && +n !== spot ? 1 : 0, c = heat[n] || 0; if (Math.abs(h - c) > 0.01) { heat[n] = c + (h - c) * Math.min(1, dt * 12); busy = true; } else if (c !== h) { heat[n] = h; busy = true; } }
      if (playing) {
        clock += dt;
        var beat = clock % 9, aim = beat > 4.5 && beat < 7.2 ? 38 : 92; needle += (aim + 1.2 * Math.sin(clock * 6) - needle) * Math.min(1, dt * (aim < 50 ? 6 : 2.2));
      }
      if (rise < 2) { rise += dt * 0.55; if (rise > 1.25) rise = 2; busy = true; }
      if (shot.want || shot.t >= 0) { stepShot(dt); busy = true; }
      if (ball.mode !== 'rest' && ball.mode !== 'held') { stepBall(dt); busy = true; }
      if (playing || bot.path.length || bot.speed > 0.01 || shot.want || shot.t >= 0) { stepBot(dt); busy = busy || bot.path.length > 0; }
      if (playing || busy || dirty) { dirty = false; draw(); }
      if (seen && (playing || busy || dirty || drag)) wake(); else last = 0;
    }
    function wake() { if (!frame && seen) frame = requestAnimationFrame(tick); }
    function redraw() { dirty = true; wake(); }
    function label() { pause.textContent = playing ? 'Pause' : 'Play'; pause.setAttribute('aria-label', (playing ? 'Pause' : 'Play') + ' the room\u2019s motion'); }
    pause.addEventListener('click', function () { playing = !playing; label(); redraw(); });
    calm.addEventListener('change', function () { playing = !calm.matches; label(); redraw(); });
    label(); pause.hidden = false;

    // The other time of day loads once the room is up
    function other() {
      var k = tex.night ? 'day' : 'night';
      if (!tex.day || !tex.night) texture('light-' + k + '.webp').then(function (t) { tex[k] = t; redraw(); }, function () {});
    }
    new IntersectionObserver(function (es) { seen = es[es.length - 1].isIntersecting; if (seen) redraw(); }).observe(canvas);
    new ResizeObserver(redraw).observe(canvas);
    new MutationObserver(redraw).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    canvas.addEventListener('webglcontextlost', function () { seen = false; pause.hidden = back.hidden = say.hidden = true; stage.classList.remove('live'); });

    say.hidden = false; draw(); stage.classList.add('live');
    var open = list.querySelector('details[open]'); if (open) show(+open.getAttribute('data-spot'), true);
    setTimeout(other, 600);
  }

  var tex = {}, first = isNight() ? 'night' : 'day';
  Promise.all([
    fetch(FILES + 'study.bin' + V).then(function (r) {
      if (!r.ok) throw new Error('room ' + r.status);
      return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }),
    texture('light-' + first + '.webp').then(function (t) { tex[first] = t; }),
    texture('reflect-day.webp', true, true).then(function (t) { tex.envDay = t; }),
    texture('reflect-night.webp', true, true).then(function (t) { tex.envNight = t; }),
    texture('pictures.webp', true).then(function (t) { tex.pics = t; })
  ]).then(function (r) { start(unpack(r[0]), tex); }).catch(function (e) { stage.classList.add('off'); if (window.console) console.warn('3D study not shown:', e.message); });
})();
