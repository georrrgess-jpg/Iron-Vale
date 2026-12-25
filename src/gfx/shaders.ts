/**
 * GLSL for the living stage. Conventions: world units are the arena's CSS px with y DOWN; textures are uploaded unflipped
 * (v = 0 is the top row) and premultiplied; every pass blends (ONE, ONE_MINUS_SRC_ALPHA), so a fragment picks its own mix
 * of normal and additive light by lowering its alpha.
 */
const HEAD = `#version 300 es
precision highp float;
`;
const NOISE = `uniform sampler2D uNoise;
float ns(vec2 p){return texture(uNoise,p/64.).r;}
float fbm(vec2 p){return ns(p)*.55+ns(p*2.1+7.3)*.3+ns(p*4.3+3.1)*.15;}
`;

export const QUAD_VS = HEAD + `out vec2 vS;
void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);vS=q;gl_Position=vec4(q.x*2.-1.,1.-q.y*2.,0.,1.);}`;

/** Painted backdrop: parallax, swaying parts, water, haze, lamps, god rays, fog, aurora, rain, impact light. */
export const BACK_FS = HEAD + NOISE + `in vec2 vS;out vec4 o;
uniform sampler2D uTex;uniform vec4 uView;uniform float uT,uPar,uHaze,uAur,uRain,uBolt,uDim,uQ,uFogY,uAsp;
uniform vec4 uSw[5],uSp[5];uniform int uSn;uniform vec4 uLi[6];uniform vec3 uLc[6];uniform int uLn;
uniform vec4 uFog;uniform vec3 uWater,uRays,uRaysC,uDimC;uniform vec4 uCm[3];uniform vec4 uFl[2];uniform vec3 uFc[2];
float rain(vec2 p,float s){p.x+=p.y*.16;vec2 g=vec2(p.x*s,p.y*s*.09+uT*(2.1+s*.01));vec2 id=floor(g),f=fract(g);float r=ns(id*3.7+.5);
 return step(.72,r)*smoothstep(.12,.0,abs(f.x-.5))*smoothstep(0.,.25,f.y)*smoothstep(1.,.4,f.y);}
void main(){
 vec2 p=uView.xy+vS*uView.zw;p.x+=uPar*(smoothstep(.25,.95,p.y)-.4);vec2 uv=p;
 for(int i=0;i<uSn;i++){vec2 d=(p-uSw[i].xy)/uSw[i].zw;float w=1.-dot(d,d);if(w>0.){w=w*w*(3.-2.*w);
  float ph=6.283*uSp[i].z*uT+uSw[i].x*23.,lev=clamp(abs(p.y-uSp[i].x)/(uSw[i].w*1.6),0.,1.);
  uv.x-=w*uSp[i].y*.001*lev*(sin(ph-uSp[i].w*p.y*6.)*.75+sin(ph*1.73+p.y*31.)*.35);}}
 float wb=uWater.z*smoothstep(uWater.x,uWater.x+.03,p.y)*(1.-smoothstep(uWater.y-.03,uWater.y,p.y));
 if(wb>0.){uv.x+=wb*.0032*sin(p.y*210.+uT*2.1+sin(p.x*17.)*2.);uv.y+=wb*.0022*sin(p.x*70.+uT*1.5);}
 if(uHaze>0.)uv.x+=uHaze*.0017*sin(p.y*80.-uT*5.2+sin(p.x*21.)*1.4)*smoothstep(.15,.6,p.y);
 vec4 q=vec4(texture(uTex,uv).rgb,1.);vec3 c=vec3(dot(q,uCm[0]),dot(q,uCm[1]),dot(q,uCm[2]));
 float lum=dot(c,vec3(.3,.59,.11));c=mix(vec3(lum),c,.93)*.965;
 if(wb>0.)c+=wb*vec3(.8,1.,.95)*pow(ns(vec2(p.x*50.,p.y*220.-uT*1.6)),5.)*.9;
 for(int i=0;i<uLn;i++){vec2 d=(p-uLi[i].xy)*vec2(uAsp,1.);float f=.72+.4*ns(vec2(uT*3.1+float(i)*9.,float(i)*5.));float g=max(0.,1.-length(d)/uLi[i].z);c+=uLc[i]*uLi[i].w*f*g*g*.46*max(vec3(0.),1.1-c);}
 if(uRays.z>0.){vec2 d=(p-uRays.xy)*vec2(uAsp,1.);float a=atan(d.x,d.y);float n=smoothstep(.32,.8,ns(vec2(a*9.+uT*.11,3.))*.6+ns(vec2(a*23.-uT*.17,9.))*.4);c+=uRaysC*uRays.z*n*smoothstep(1.2,.1,length(d))*.55*max(vec3(0.),1.05-c);}
 if(uAur>0.){float x=p.x*5.+uT*.05,h=.2+.09*sin(x*1.3+uT*.21)+.05*sin(x*2.9-uT*.3);float b=smoothstep(h+.02,h-.02,p.y)*smoothstep(h-.24,h,p.y);c+=mix(vec3(.1,.95,.7),vec3(.25,.55,1.),clamp((h-p.y)*5.,0.,1.))*b*(.35+.65*ns(vec2(p.x*46.+uT*.7,uT*.3)))*uAur*.42;}
 if(uFog.a>0.&&uQ>0.){float b=(p.y-uFogY)/.17;float n=fbm(vec2(p.x*9.+uT*.22,p.y*17.-uT*.05))*.7+ns(vec2(p.x*4.-uT*.13,p.y*8.))*.5;c=mix(c,uFog.rgb,uFog.a*exp(-b*b)*smoothstep(.3,1.,n)*.62);}
 for(int i=0;i<2;i++)if(uFl[i].w>0.){float g=max(0.,1.-length((vS-uFl[i].xy)*vec2(1.25,1.))/uFl[i].z);c+=uFc[i]*uFl[i].w*g*g*(.12+lum*.55)*max(vec3(0.),1.15-c);}
 if(uBolt>0.)c+=vec3(.55,.75,1.)*uBolt*(.25+lum)*smoothstep(.95,.1,p.y);
 if(uRain>0.)c+=vec3(.6,.78,1.)*(rain(vS,34.)*.16+rain(vS+.37,58.)*.1)*uRain;
 c=mix(c,c*uDimC,uDim);
 vec2 v=vS-vec2(.5,.56);c*=1.-dot(v,v)*.42;
 o=vec4(c,1.);}`;

/** Deformed sprite mesh into the actor's own layer. */
export const MESH_VS = HEAD + `layout(location=0) in vec4 a;uniform vec4 uBox;out vec2 vUv;
void main(){vUv=a.zw;gl_Position=vec4((a.xy-uBox.xy)/uBox.zw*2.-1.,0.,1.);}`;
export const MESH_FS = HEAD + `in vec2 vUv;out vec4 o;uniform sampler2D uTex,uMask;uniform vec4 uCm[3];uniform vec4 uFist[2];uniform int uFn;
uniform vec4 uCrack,uCore,uHalo;uniform vec3 uGlow;uniform vec2 uPx;
float al(vec2 u){vec2 s=step(vec2(0.),u)*step(u,vec2(1.));return texture(uTex,u).a*s.x*s.y;}
void main(){
 if(uHalo.a>0.){float a=0.;for(int i=0;i<12;i++){float t=float(i)*2.4,r=(.35+.65*fract(float(i)*.618));a+=al(vUv+vec2(cos(t),sin(t))*uPx*r);}
  a=a/12.;a=a*a*(3.-2.*a);o=vec4(uHalo.rgb*uHalo.a*a,uHalo.a*a*.55);return;}
 vec4 c=texture(uTex,vUv,-.45);
 if(uFn>0){float m=0.;for(int i=0;i<uFn;i++)m=max(m,1.-smoothstep(uFist[i].z-1.2,uFist[i].z,length((vUv-uFist[i].xy)*uPx)));c*=m;}
 if(c.a<.004)discard;
 vec4 q=vec4(c.rgb/c.a,1.);vec3 r=clamp(vec3(dot(q,uCm[0]),dot(q,uCm[1]),dot(q,uCm[2])),0.,1.);
 if(uCore.w>0.){float d=length((vUv-uCore.xy)*uPx)/uCore.z;float g=max(0.,1.-d);r+=uGlow*g*g*uCore.w;}
 if(uCrack.w>0.){vec3 k=texture(uMask,vUv).rgb;float m=clamp(dot(k,uCrack.xyz),0.,1.);r=mix(r,vec3(.03,.06,.1),smoothstep(.14,.4,m)*.7);r=mix(r,mix(uGlow,vec3(1.),smoothstep(.8,1.,m)*.7),smoothstep(.58,.86,m)*min(1.,uCrack.w)*.92);r+=uGlow*m*.16*uCrack.w;}
 o=vec4(clamp(r,0.,1.)*c.a,c.a);}`;

/** The finished actor layer onto the scene: light, rim, flash, smear, frost, glow, dissolve; also shadows and ghosts. */
export const ACT_VS = HEAD + `uniform vec4 uRect,uUv,uSk;uniform vec3 uCam;uniform vec2 uRes;out vec2 vUv,vW;out float vH;
void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);vUv=mix(uUv.xy,uUv.zw,q);vec2 w=uRect.xy+q*uRect.zw;
 if(uSk.w>0.){float up=uSk.z-w.y;w=vec2(w.x+up*uSk.x,uSk.z-up*uSk.y);}
 vW=w;vH=q.y;w=w*uCam.x+uCam.yz;gl_Position=vec4(w.x/uRes.x*2.-1.,1.-w.y/uRes.y*2.,0.,1.);}`;
export const ACT_FS = HEAD + NOISE + `in vec2 vUv,vW;in float vH;out vec4 o;uniform sampler2D uTex;uniform vec2 uPx,uRimD,uSmear;uniform vec3 uTop,uBot,uRim;
uniform vec4 uFlash,uOut,uFrost,uEdge,uSh;uniform vec4 uFl[2];uniform vec3 uFc[2];uniform float uA,uT,uHt;
float A(vec2 u){return texture(uTex,u).a;}
void main(){
 if(uSh.a>0.){float a=(A(vUv)*2.+A(vUv+uPx*vec2(3.,1.5))+A(vUv-uPx*vec2(3.,1.5))+A(vUv+uPx*vec2(-2.,3.)))/5.;o=vec4(uSh.rgb,1.)*a*uSh.a*smoothstep(-.1,.9,vH);return;}
 vec4 c=texture(uTex,vUv);
 if(dot(uSmear,uSmear)>0.){vec4 s=c*2.;for(int i=1;i<7;i++){float k=float(i)/6.;s+=texture(uTex,vUv+uSmear*k)*(1.-k*.55);}s/=6.075;c+=s*(1.-c.a);}
 float a=c.a;vec3 r=a>.004?c.rgb/a:vec3(0.);
 float lum=dot(r,vec3(.3,.59,.11));
 r*=mix(uTop,uBot,vH);
 if(a>.02){
  float e=1.-(A(vUv+uRimD)*.55+A(vUv+uRimD*2.)*.45);r+=uRim*e*(.35+lum*.65);
  for(int i=0;i<2;i++)if(uFl[i].w>0.){vec2 d=uFl[i].xy-vW;float l=length(d)+.001,at=max(0.,1.-l/uFl[i].z);vec2 u=d/l;at*=at;
   float k=1.-(A(vUv+u*uPx*3.)*.5+A(vUv+u*uPx*6.)*.5);r+=uFc[i]*uFl[i].w*at*(k*1.1+lum*.22)*max(vec3(0.),1.12-r);}
  if(uFrost.a>0.){float n=fbm(vUv*vec2(90.,60.));float f=smoothstep(1.05-uFrost.a,1.25-uFrost.a,n*.7+(1.-lum)*.12+vH*.35);r=mix(r,uFrost.rgb*(.42+lum*.85),clamp(f+uFrost.a*.28,0.,.86));}
  if(uHt>0.)r+=uFlash.rgb*0.+vec3(1.,.42,.12)*uHt*smoothstep(.55,.95,r.r-r.b*.7)*(.5+.5*ns(vec2(vUv.x*40.,vUv.y*30.+uT*3.)));
  r=mix(r,uFlash.rgb,uFlash.a);}
 vec4 p=vec4(r*a,a);
 if(uOut.a>0.){float g=0.;for(int i=0;i<10;i++){float t=float(i)*.628;g+=A(vUv+vec2(cos(t),sin(t))*uPx*(i%2==0?4.:8.));}g=g/10.*(1.-a);p+=vec4(uOut.rgb*g*uOut.a,g*uOut.a*.35);}
 if(uEdge.a>0.){float n=clamp((fbm(vUv*vec2(34.,24.))-.2)*1.5,0.,1.)*.6+(1.-vH)*.36+ns(vUv*110.)*.04;float k=uEdge.a*1.14-.12,d=n-k;float m=smoothstep(0.,.014,d);
  p.rgb*=mix(.25,1.,smoothstep(.0,.2,d));float g=smoothstep(.12,.0,d)*m*a;p*=m;p.rgb+=(uEdge.rgb*1.25+vec3(1.,.75,.5)*smoothstep(.035,.0,d))*g;}
 o=p*uA;}`;

/** Weapon trails: a ribbon with a hot leading edge. */
export const RIB_VS = HEAD + `layout(location=0) in vec4 a;uniform vec3 uCam;uniform vec2 uRes;out vec2 v;
void main(){v=a.zw;vec2 w=a.xy*uCam.x+uCam.yz;gl_Position=vec4(w.x/uRes.x*2.-1.,1.-w.y/uRes.y*2.,0.,1.);}`;
export const RIB_FS = HEAD + `in vec2 v;out vec4 o;uniform vec4 uC;
void main(){float e=v.y*v.y,t=v.x*v.x,g=smoothstep(.74,.92,v.y)*smoothstep(1.,.95,v.y);vec3 c=mix(uC.rgb,vec3(1.),g*(.35+.6*t));float a=(e*.6+g*.5)*t*uC.a*smoothstep(1.,.95,v.y);o=vec4(c*a,a*.7);}`;

/** One instanced draw for every spark, shard, slash, ring, flame, leaf and flake. Shapes are analytic. */
export const PART_VS = HEAD + `layout(location=0) in vec4 a;layout(location=1) in vec4 b;layout(location=2) in vec4 c;layout(location=3) in float d;
uniform vec3 uCam;uniform vec2 uRes;out vec2 q;flat out int k;out float p,s,ad;out vec4 col;
void main(){q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vec2 e=q*a.zw;float S=sin(b.x),C=cos(b.x);vec2 w=a.xy+vec2(e.x*C-e.y*S,e.x*S+e.y*C);
 k=int(b.y+.5);p=b.z;s=b.w;col=c;ad=d;w=w*uCam.x+uCam.yz;gl_Position=vec4(w.x/uRes.x*2.-1.,1.-w.y/uRes.y*2.,0.,1.);}`;
export const PART_FS = HEAD + NOISE + `in vec2 q;flat in int k;in float p,s,ad;in vec4 col;out vec4 o;
float hexl(vec2 u){u*=vec2(1.,1.1547);vec2 a=mod(u,vec2(1.,2.))-vec2(.5,1.),b=mod(u-vec2(.5,1.),vec2(1.,2.))-vec2(.5,1.);vec2 g=dot(a,a)<dot(b,b)?a:b;g=abs(g*vec2(1.,.866));return max(g.x,g.x*.5+g.y*.866);}
void main(){float r=length(q),a=0.;vec3 c=col.rgb;float add=ad;
 if(k==0){a=max(0.,1.-r);a*=a;}
 else if(k==1){float x=abs(q.x),w=1.-x;a=smoothstep(1.,.2,abs(q.y)/(w*.9+.02))*smoothstep(1.,.5,x);c=mix(c,vec3(1.),smoothstep(.7,.0,abs(q.y)/(w+.02))*.75);}
 else if(k==2){vec2 u=q+vec2(.22*sin(s*9.),.18*cos(s*7.))*q.yx;float d=abs(u.x)*1.15+abs(u.y);a=smoothstep(1.,.93,d);float f=u.x+u.y*.35>.05?1.12:.62;c=c*f+smoothstep(.12,.0,abs(u.x+u.y*.35-.05))*.35;c=mix(c,vec3(.04,.07,.12),smoothstep(.72,.86,d)*.8);}
 else if(k==3){float w=.17*(1.-p)+.025;float d=(r-(.97-w*.5))/w;a=exp(-d*d*5.)*smoothstep(1.,.97,r);c=mix(c,vec3(1.),exp(-d*d*30.)*.45*(1.-p));}
 else if(k==4){float w=.62*(1.-q.x*q.x)*(1.-.35*q.x);float d=abs(q.y)/max(w,.001);a=smoothstep(1.,.82,d)*step(abs(q.x),.97);c*=.8+.35*step(0.,q.y)-smoothstep(.12,.0,abs(q.y))*.22;}
 else if(k==5){float n=fbm(q*7.+s*31.+vec2(0.,p*4.));a=smoothstep(1.,.15,r+(n-.5)*.9)*.75;c*=.75+n*.5;}
 else if(k==6){vec2 u=abs(q);a=pow(max(0.,1.-u.x),3.)*smoothstep(.13,.0,u.y)+pow(max(0.,1.-u.y),3.)*smoothstep(.13,.0,u.x)+exp(-r*r*70.)*.55+exp(-r*r*9.)*.08;a*=smoothstep(1.,.75,r);c=mix(c,vec3(1.),clamp(a-.45,0.,1.));}
 else if(k==7){float g=atan(q.y,q.x),h=mix(-2.,2.7,1.-pow(1.-min(1.,p*2.3),2.)),t=mix(-2.2,2.1,smoothstep(.18,.95,p));float m=smoothstep(h,h-.25,g)*smoothstep(t,t+.9,g)*step(abs(g),2.);float tp=max(0.,cos(g*.76));float w=.5*tp*(1.-p*.55)+.001;float x=(r-(.96-w))/w;
  a=m*smoothstep(0.,.8,x)*smoothstep(1.,.95,x);float n=ns(vec2(g*7.,r*26.)+s*20.);a*=.65+.5*n*(1.-x)+x*.4;c=mix(c,vec3(1.),smoothstep(.5,.93,x));}
 else if(k==8){float w=abs(q.y);a=exp(-w*w*9.)*smoothstep(1.,.82,abs(q.x));c=mix(c,vec3(1.),exp(-w*w*60.));}
 else if(k==9){float h=hexl(q*4.2),e=smoothstep(.45,.98,r)*smoothstep(1.,.975,r);float wv=1.-smoothstep(.0,.35,abs(r-p*1.5));float fr=smoothstep(-.9,.75,q.x);a=(e*e*.85+smoothstep(.44,.5,h)*(r*r*.42+wv*.42)*smoothstep(1.,.96,r))*(.25+.75*fr)+.05*smoothstep(1.,.96,r);c=mix(c,vec3(1.),smoothstep(.93,.98,r)*.4*fr);}
 else if(k==10){float g=atan(q.y,q.x)+p*1.6;float l=smoothstep(.022,.0,abs(r-.93))+smoothstep(.016,.0,abs(r-.7))+smoothstep(.012,.0,abs(r-.38));float tk=smoothstep(.09,.0,abs(fract(g*3.8197)-.5))*step(.72,r)*step(r,.91);
  float t1=1e3;for(int i=0;i<3;i++){float w=float(i)*2.0944+p*1.6;t1=min(t1,abs(dot(q,vec2(cos(w),sin(w)))-.35));}a=l+tk+smoothstep(.014,.0,t1)*step(r,.7)+exp(-r*2.6)*.35;a*=smoothstep(1.,.96,r);}
 else if(k==11){a=smoothstep(1.,.55,r);}
 else if(k==12){vec2 u=q;u.y+=abs(u.x)*(.35+.4*sin(p*60.+s*9.));a=smoothstep(.16,.05,abs(u.y))*smoothstep(1.,.6,abs(u.x));}
 else if(k==13){float n=ns(vec2(q.x*2.+s*40.,q.y*2.4+p*7.+s*20.))-.5;float y=q.y*.5+.5;float w=1.25*pow(max(0.,y),.85)*sqrt(max(0.,1.-y))+.002;float d=abs(q.x+n*.75*(1.-y))/max(w,.001);a=smoothstep(1.,.35,d);c=mix(c,vec3(1.,.86,.6),smoothstep(.55,.0,d)*y*.62);a*=.9;}
 else if(k==14){a=1.;}
 else if(k==15){float n=ns(vec2(q.x*9.+s*50.,2.));float h=1.-abs(q.x)*.55-n*.35;float y=.5-q.y*.5;a=step(abs(q.x),.98)*smoothstep(h,h-.02,y)*step(0.,y);float f=q.x+(n-.5)*.3;c=c*(f<-.45?.95:f<.12?1.2:.62)+smoothstep(.06,.0,abs(f-.12))*.35+smoothstep(.16,.0,h-y)*.3;c=mix(c,vec3(.05,.16,.28),smoothstep(.8,.97,abs(q.x))*.6);}
 a*=col.a;o=vec4(c*a,a*(1.-add));}`;
