// Native HDR hooks for the same snow surfaces as the WebGL weather pass.
// The terrain's own shadeSurface can still bypass the material pass.
export const defaultSurfaceWGSL = /* wgsl */ `
fn shadeSurface(id: u32, p: vec3f, n: vec3f, eye: vec3f, tint: vec3f, uv: vec2f) -> vec4f {
  return vec4f(0);
}`

export function weatherSkyWGSL(sky, night, haze, veil) {
  const twilight = night ? /* wgsl */ `
  let moon = length(d - normalize(vec3f(-.31,.16,-.88)));
  let star = pow(max(0., noise(vec2f(atan2(d.z, d.x), asin(clamp(d.y, -1., 1.))) * 342.)), 42.)
             * smoothstep(.06, .24, d.y);
  c = vec3f(.008,.015,.045) + dot(c, vec3f(.25,.62,.13)) * vec3f(.034,.074,.18);
  c += vec3f(.56,.71,1.) * (star + .38 * exp(-moon * 8.) + 2.6 * (1. - smoothstep(.024, .026, moon)));` : ''
  return sky.replace(/\bfn\s+atmosphere\s*\(/, 'fn landscapeSky(') + /* wgsl */ `
fn atmosphere(d: vec3f, air: vec3f) -> vec3f {
  var c = landscapeSky(d, air);${twilight}
  let h = smoothstep(-.15, .42, d.y + .18 * noise(d.xz * 9.));
  return mix(vec3f(${haze.join(',')}), c, ${veil});
}`
}

export function snowHooks({ id, weather, clear, cuts, track, reuseMap, groom, nylon, bias, visor, probe }) {
  const hooks = {}
  if (bias) hooks.wgslShadow = /* wgsl */ `
fn shadowPoint(v: Vertex, axis: vec3f) -> vec3f {
  if (v.kind != ${id}u) { return v.p; }
  let cosine = clamp(dot(axis, u.sun), 0., 1.);
  return v.p + u.sun * (${bias} * (1. - cosine * cosine) / max(cosine, .33));
}`
  const lens = visor ? /* wgsl */ `
  if (v.kind == 19u) {
    let eye = normalize(u.cameraPosition - v.p);
    let glancing = 1. - clamp(dot(s.n, eye), 0., 1.);
    s.f0 = mix(vec3f(.007,.15,.87), vec3f(.42,.64,.97), glancing * glancing);
    s.diffuse *= .095;
    s.rough = .09;${probe ? '' : `
    let elevation = reflect(-eye, s.n).y;
    let ground = 1. - smoothstep(-.06, .08, elevation);
    s.emission += u.skyTint * s.f0 * (.18 + .8 * ground + .38 * glancing);`}
  }` : ''
  const cloth = nylon ? /* wgsl */ `
  if (v.kind == 26u) {
    let sunward = max(0., dot(s.n, u.sun));
    s.diffuse /= 1. + ${nylon} * sunward * max(vec3f(0), s.diffuse - .6);
  }` : ''
  hooks.wgslFinish = /* wgsl */ `
${cuts?.wgsl ?? ''}
${groom ? groomSurface(groom) : ''}
fn finishSurface(v: Vertex, n: vec3f, base: Surface) -> Surface {
  var s = base;
  if (v.kind == ${id}u) {
    let p = mat2x2f(.8,.6,-.6,.8) * v.p.xz;
    s.f0 = vec3f(.037);
    ${powderSurface(weather, clear)}
    s.n = relief(v.p, n, u.snowParams.y * height);
    ${cuts ? 'if (cutSnow(v.p)) { discard; }' : ''}
  }${lens}${cuts ? trackSurface(track, reuseMap, groom) : ''}
  ${groom ? 'if (v.kind == 21u) { s = groomSnow(v, n, s); }' : ''}${cloth}
  return s;
}`
  return hooks
}

function trackSurface(track, reuseMap, groom) {
  const texture = reuseMap ? /* wgsl */ `
  if (v.kind == 25u) {
    let texel = textureSample(snowMap, snowMapSampler, v.p.xz / ${track.tileSize ?? 1}).rgb;
    s.diffuse *= texel;
    s.n = relief(v.p, s.n, ${track.relief ?? 0} * dot(texel, vec3f(.2126,.7152,.0722)));
  }` : ''
  return /* wgsl */ `${texture}
  let scraped = ${groom ? 'v.kind == 20u && v.uv.x < 0.' : 'false'};
  if (v.kind == 25u || scraped) {
    let fresh = abs(v.uv.y + 1.) < .001;
    let loose = select(select(0., v.uv.x, fresh), -v.uv.x, scraped);
    let lump = noise(v.p.xz * 15.) - .5;
    let chip = noise(v.p.xz * 37.) - .5;
    s.n = relief(v.p, s.n, loose * (.018 * lump + .005 * chip));
    ${track ? 'if (fresh) { s.diffuse /= vec3f(.681,.717,.784); }' : ''}
    s.diffuse *= 1. + loose * (.47 * lump + .25 * chip);
  }`
}

function powderSurface(weather, clear) {
  if (weather === 'snow') return /* wgsl */ `
    let drift = noise(p * vec2f(.18,.31)) - .5;
    let settling = noise(p * .92 + drift) - .5;
    let flakes = textureSampleBias(snowMap, snowMapSampler, p / (u.snowParams.x * .42), 1.25).rgb;
    let height = .014 * drift + .0018 * settling + .00011 * (flakes.g - .72);
    s.diffuse = v.tint * mix(vec3f(.7,.735,.8), flakes, .065) * (1. + .035 * drift + .014 * settling);
    s.rough = .87;`
  return /* wgsl */ `
    let wind = smoothstep(.22, .78, noise(p * .047) + .8 * dot(n.xz, vec2f(.6,-.8)));
    let drift = noise(p * vec2f(.29,.64)) - .5;
    let ripple = noise(p * vec2f(.77,4.3) + drift * 2.7) - .5;
    let texel = textureSampleBias(snowMap, snowMapSampler, p / (u.snowParams.x * .68), .85).rgb;
    let grain = texel.g - .72;
    let broken = .10 + .19 * wind;
    let height = .015 * drift + .005 * ripple * (.11 + .89 * wind) + .0015 * grain * broken;
    s.diffuse = v.tint * mix(vec3f(.681,.717,.784), texel, broken) * (1. + .054 * drift + .039 * wind * ripple);
    s.rough = .75 - .07 * wind;${clear ? `
    let crystal = smoothstep(.11, .24, grain) * (1. - smoothstep(.012, .05, length(fwidth(p))));
    s.rough -= .37 * crystal;
    s.f0 += .08 * crystal;` : ''}`
}

function groomSurface(groom) {
  return /* wgsl */ `
fn groomSnow(v: Vertex, n: vec3f, base: Surface) -> Surface {
  var s = base;
  let packedSnow = v.tint * vec3f(.676,.72,.79);
  let ribs = smoothstep(.46, 1.28, 256. * fwidth(v.uv.x));
  let detail = 1. - smoothstep(.043, .16, length(fwidth(v.p.xz)));
  let paths = mat2x2f(.959,.284,-.284,.959);
  let p = paths * v.p.xz;
  let bend = sin(p.yx * vec2f(.24,.31) + sin(p * vec2f(.38,.28))) * .32;
  let lane = p + 4.9 * bend;
  let downhill = paths * n.xz / max(.13, length(n.xz));
  let traffic = smoothstep(vec2f(.31), vec2f(.91), abs(downhill.yx));

  let powder = textureSample(snowMap, snowMapSampler, p * .053).g - .72;
  let chips = textureSample(snowMap, snowMapSampler, p * .17).g - .72;
  let churn = noise(lane * 2.5) - .5;
  let patches = noise(lane * .48) + churn * .31 + powder * .66;
  let wear = smoothstep(.23, .71, patches);
  let clumps = smoothstep(.04, .43, powder + chips * .38 + .29 * churn);

  let line = lane + powder * .058 + chips * .026;
  let spacing = vec2f(2.85,3.27);
  let pair = abs(fract(line / spacing) - .5) * spacing;
  let d = abs(pair - .18 - .071 * bend.yx);
  let edge = (.08 + .92 * traffic) * smoothstep(-.04, .71, patches);
  var cut = dot(edge, 1. - smoothstep(vec2f(.015), vec2f(.074), d));
  var lip = dot(edge, 1. - smoothstep(vec2f(.01), vec2f(.093), abs(d - .109))) * (.73 + chips);
  let carve = dot(p, vec2f(.74,-.67)) + 5.3 * bend.y + chips * .063;
  let board = abs(fract(carve / 4.18) - .5) * 4.18;
  let across = abs(dot(downhill, vec2f(.67,.74)));
  let slash = smoothstep(.04, .72, .56 - bend.x + chips) * (.26 + .68 * across);
  cut = max(cut, slash * (1. - smoothstep(.012, .115, board)));
  lip = max(lip, slash * (1. - smoothstep(0., .125, abs(board - .164))) * (.67 + powder));

  let worn = detail * max(.96 * wear, max(cut, .81 * lip));
  let flatten = mix(ribs, 1., min(1., worn));
  let h = (1.1 * powder + .38 * chips + churn + 1.5 * clumps) * wear + 1.31 * lip - .75 * cut;
  s.n = normalize(mix(s.n, n, flatten));
  s.n = normalize(mix(s.n, relief(v.p, s.n, h * ${groom.relief ?? 0}), detail));
  s.diffuse = mix(s.diffuse, packedSnow, flatten);
  let loose = wear * (.33 * powder + .12 * chips + .14 * churn + .11 * clumps);
  s.diffuse *= 1. + detail * (loose + .145 * lip - vec3f(.275,.208,.135) * cut);
  s.rough += detail * (.08 * wear - .15 * cut);
  return s;
}`
}
