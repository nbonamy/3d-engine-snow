// The cloud coverage, horizon and zenith must stay in sync when a canvas
// switches backends. Preserve the course's sun direction in both versions.
function skyParameters(sun, clear) {
  return {
    ray: sun.map(v => v.toFixed(5)).join(','),
    fade: clear ? '.46' : '.55',
    horizon: clear ? '.36,.51,.75' : '.64,.77,.94',
    zenith: clear ? '.024,.098,.252' : '.09,.29,.62',
    scale: clear ? '1.52,3.35' : '1.6,4.',
    threshold: clear ? '.55' : '.43',
    opacity: clear ? '.42' : '.64',
  }
}

export function alpineSky(sun, clear = false) {
  const { ray, fade, horizon, zenith, scale, threshold, opacity } = skyParameters(sun, clear)
  return `
vec3 atmosphere(vec3 d){
  vec3 ray=normalize(vec3(${ray}));
  float high=smoothstep(-.05,${fade},d.y);
  vec3 c=mix(vec3(${horizon}),vec3(${zenith}),sqrt(high));
  float a=length(ray-d);
  vec2 p=d.xz/max(.075,d.y+.03);
  p*=vec2(${scale});
  float clouds=.56*noise(p)+.28*noise(p*2.7)+.16*noise(p*6.6);
  float veil=smoothstep(${threshold},.88,clouds)*smoothstep(.0,.13,d.y);
  c=mix(c,vec3(1.,.945,.94),veil*${opacity});
  return c+vec3(1.,.78,.53)*(.58*exp(-a*3.2)+2.4*exp(-a*21.)+11.*(1.-smoothstep(.011,.013,a)));
}`
}

export function alpineSkyWGSL(sun, clear = false) {
  const { ray, fade, horizon, zenith, scale, threshold, opacity } = skyParameters(sun, clear)
  return /* wgsl */ `
fn atmosphere(d: vec3f, air: vec3f) -> vec3f {
  let ray = normalize(vec3f(${ray}));
  let high = smoothstep(-.05, ${fade}, d.y);
  var c = mix(vec3f(${horizon}), vec3f(${zenith}), sqrt(high));
  let a = length(ray - d);
  let p = d.xz / max(.075, d.y + .03) * vec2f(${scale});
  let clouds = .56 * noise(p) + .28 * noise(p * 2.7) + .16 * noise(p * 6.6);
  let veil = smoothstep(${threshold}, .88, clouds) * smoothstep(0., .13, d.y);
  c = mix(c, vec3f(1.,.945,.94), veil * ${opacity});
  return c + vec3f(1.,.78,.53) * (.58 * exp(-a * 3.2) + 2.4 * exp(-a * 21.) + 11. * (1. - smoothstep(.011,.013,a)));
}`
}

const peaks = `
vec3 atmosphere(vec3 d){
  float az=atan(d.x,-d.z);
  float el=asin(clamp(d.y,-1.,1.));
  // Ease into the edges on ultrawide displays and during deep turns.
  float longitude=.72+.298*(1.-exp(-max(0.,abs(az)-.72)/.298));
  vec2 uv=vec2(.5+sign(az)*min(abs(az),longitude)/2.04,.64+el/0.735);
  if(uv.y>.9)uv.y=.9+.099*(1.-exp(-10.*(uv.y-.9)));
  vec3 c=texture(panorama,uv).rgb;
  float glow=length(vec2(az+.64,el-.115));
  // Cold valley air between mountain ranges and warmer scattering around the sun.
  float valley=1.-smoothstep(-.36,.1,el+.07*noise(d.xz*12.));
  c=mix(c,vec3(dot(c,vec3(.24,.68,.08))),.22);
  c=mix(c*(.69+.66*c),vec3(.23,.315,.46),.12+.42*valley);
  c+=vec3(1.,.78,.53)*(.84*exp(-glow*4.3)+2.4*exp(-glow*30.));
  c=mix(vec3(.38,.48,.65),c,smoothstep(.06,.55,uv.y));
  return mix(c,vec3(.18,.32,.56),smoothstep(.22,.39,el));
}`

const peaksWGSL = /* wgsl */ `
fn atmosphere(d: vec3f, air: vec3f) -> vec3f {
  let az = atan2(d.x, -d.z);
  let el = asin(clamp(d.y, -1., 1.));
  let longitude = .72 + .298 * (1. - exp(-max(0., abs(az) - .72) / .298));
  var uv = vec2f(.5 + sign(az) * min(abs(az), longitude) / 2.04, .64 + el / .735);
  if (uv.y > .9) { uv.y = .9 + .099 * (1. - exp(-10. * (uv.y - .9))); }
  var c = textureSample(panorama, panoramaSampler, uv).rgb;
  let glow = length(vec2f(az + .64, el - .115));
  let valley = 1. - smoothstep(-.36, .1, el + .07 * noise(d.xz * 12.));
  c = mix(c, vec3f(dot(c, vec3f(.24,.68,.08))), .22);
  c = mix(c * (.69 + .66 * c), vec3f(.23,.315,.46), .12 + .42 * valley);
  c += vec3f(1.,.78,.53) * (.84 * exp(-glow * 4.3) + 2.4 * exp(-glow * 30.));
  c = mix(vec3f(.38,.48,.65), c, smoothstep(.06, .55, uv.y));
  return mix(c, vec3f(.18,.32,.56), smoothstep(.22, .39, el));
}`

// The wide plate eases the sides into the peripheral view and fades the
// upper edge into open sky. The narrower peaks use a curved vertical scale.
export function panoramaSky(plate) {
  if (!plate) return { sky: peaks, skyWGSL: peaksWGSL }
  const zenith = plate.zenith.join(','), haze = plate.haze.join(',')
  const sky = `
vec3 atmosphere(vec3 d){
  float az=atan(d.x,-d.z);
  float el=asin(clamp(d.y,-1.,1.));
  float a=abs(az);
  float longitude=min(a,.73+.27*(1.-exp(-max(0.,a-.73)/.27)));
  vec2 uv=vec2(.5+sign(az)*longitude*.5,.575+el/0.75);
  vec3 c=texture(panorama,uv).rgb;
  c=mix(c,vec3(${zenith}),smoothstep(.85,1.22,uv.y));
  return mix(vec3(${haze}),c,smoothstep(-.05,.34,uv.y));
}`
  const skyWGSL = /* wgsl */ `
fn atmosphere(d: vec3f, air: vec3f) -> vec3f {
  let az = atan2(d.x, -d.z);
  let el = asin(clamp(d.y, -1., 1.));
  let a = abs(az);
  let longitude = min(a, .73 + .27 * (1. - exp(-max(0., a - .73) / .27)));
  let uv = vec2f(.5 + sign(az) * longitude * .5, .575 + el / .75);
  let c = textureSample(panorama, panoramaSampler, uv).rgb;
  let colour = mix(c, vec3f(${zenith}), smoothstep(.85, 1.22, uv.y));
  return mix(vec3f(${haze}), colour, smoothstep(-.05, .34, uv.y));
}`
  return { sky, skyWGSL }
}

// Break up the baked snow line on distant faces using the existing cliff
// texture. Keep the landscape in the first mapped slot on both backends.
export function mountainFaces(materials, { id, texture, altitude, distance }) {
  // Float literals must work in both GLSL and WGSL.
  const scalar = v => Number.isInteger(v) ? v + '.' : String(v)
  const [low, high] = altitude.map(scalar)
  const [near, far] = distance.map(scalar)
  materials.surfaces.unshift({ id, texture, roughness: 0.89 })
  const fragment = `
    bool shadeSurface(float id, vec3 p, vec3 n, vec3 eye, vec3 tint, vec2 uv, out vec3 rgb) {
      #ifndef CLIFF_MAP
        return false;
      #else
        if (id!=${id}. || p.y<${low} || n.y>.97) return false;
        float range=length(p-cameraPosition);
        if (range>${far}) return false;
        vec3 base=texture(surfaceMap0,uv).rgb;
        float amount=smoothstep(${low},${high},p.y)*(1.-smoothstep(.85,.97,n.y))*
                     (1.-smoothstep(${near},${far},range));
        // Fractures follow the rock beds, with smaller snow pockets in their lee.
        vec2 bed=vec2(dot(p.xz,vec2(.79,.61)),p.y*.94+p.z*.22-p.x*.17);
        float ribs=noise(bed*vec2(.085,.14))-.5;
        float split=noise((p.xz+vec2(p.y*.35,p.y*.27))*.43)-.5;
        vec2 crag=mat2(.72,.69,-.69,.72)*p.xz;
        float grain=texture(cliffMap,crag*vec2(.027,.04)+vec2(0.,p.y*.014)).g-.37;
        float cover=base.g+.20*(n.y-.78)+.39*ribs+.31*split+.47*grain;
        vec3 rock=vec3(.09,.087,.085)*(.98+1.5*grain+.65*ribs);
        vec3 snow=vec3(.86,.91,.99)*clamp(.65+.45*base.g+.17*grain,.1,1.1);
        vec3 paint=mix(rock,snow,smoothstep(.058,.17,cover));
        vec3 colour=tint*mix(base,paint,amount);
        // Match the surrounding terrain outside the local shadow map.
        float sky=.645+.355*n.y;
        #ifdef SURFACE_HDR
          rgb=colour*skyTint*.44*sky+sunlight*brdf(n,eye,sun,colour,vec3(.04),.89);
        #else
          float light=max(0.,dot(n,sun));
          rgb=colour*(vec3(.09)+skyTint*(.29+.12*n.y+.32*light))*sky;
        #endif
        return true;
      #endif
    }`
  const wgsl = /* wgsl */ `
fn shadeSurface(id: u32, p: vec3f, n: vec3f, eye: vec3f, tint: vec3f, uv: vec2f) -> vec4f {
  if (id != ${id}u || p.y < ${low} || n.y > .97) { return vec4f(0); }
  let range = length(p - u.cameraPosition);
  if (range > ${far}) { return vec4f(0); }
  let base = textureSample(surfaceMap0, surfaceMap0Sampler, uv).rgb;
  let amount = smoothstep(${low}, ${high}, p.y) * (1. - smoothstep(.85, .97, n.y))
               * (1. - smoothstep(${near}, ${far}, range));
  let bed = vec2f(dot(p.xz, vec2f(.79,.61)), p.y * .94 + p.z * .22 - p.x * .17);
  let ribs = noise(bed * vec2f(.085,.14)) - .5;
  let split = noise((p.xz + vec2f(p.y * .35,p.y * .27)) * .43) - .5;
  let crag = mat2x2f(.72,.69,-.69,.72) * p.xz;
  let grain = textureSample(cliffMap, cliffMapSampler, crag * vec2f(.027,.04) + vec2f(0.,p.y*.014)).g - .37;
  let cover = base.g + .20 * (n.y - .78) + .39 * ribs + .31 * split + .47 * grain;
  let rock = vec3f(.09,.087,.085) * (.98 + 1.5 * grain + .65 * ribs);
  let snow = vec3f(.86,.91,.99) * clamp(.65 + .45 * base.g + .17 * grain, .1, 1.1);
  let paint = mix(rock, snow, smoothstep(.058, .17, cover));
  let colour = tint * mix(base, paint, amount);
  let face = Surface(n, colour, vec3f(.04), .89, 0., 0., vec3f(0));
  let ambient = colour * u.skyTint * .44 * (.645 + .355 * n.y);
  return vec4f(ambient + u.sunlight * brdf(face, eye, u.sun, face.rough), 1.);
}`
  materials.shader = { fragment, wgsl }
}
