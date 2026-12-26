// The near terrain grid is coarser than a ski. Open the snow between the
// edges of consecutive track sections so the recessed mesh is visible.
// Group nearby segments to keep the search off the rest of the mountain.
export const rows = 54
const step = 6
const groups = Math.ceil((rows - 1) / step)

// A rig and its strip share a builder and player slot. Keep projected ski
// poses out of the run (which can still be in local course coordinates).
const bindings = new WeakMap()
export function skiBindings(builder, slot) {
  if (!bindings.has(builder)) bindings.set(builder, [])
  return bindings.get(builder)[slot] ??= {}
}

export function cutShader(multiplayer) {
  const riders = multiplayer ? 2 : 1
  const edges = riders * rows
  const boxes = riders * (groups + 1)
  return {
    uniforms: {
      uSnowEdges: { value: new Float32Array(4 * edges) },
      uSnowBoxes: { value: new Float32Array(4 * boxes) },
      uSnowSpan: { value: new Float32Array(2 * riders) },
      uSnowWidths: { value: new Float32Array(4 * Math.ceil(edges / 4)) },
    },
    fragment: `
uniform vec4 uSnowEdges[${edges}];
uniform vec4 uSnowBoxes[${boxes}];
uniform vec2 uSnowSpan[${riders}];
uniform vec4 uSnowWidths[${Math.ceil(edges / 4)}];
float skiWidth(int row) { return uSnowWidths[row/4][row%4]; }
bool withinSnowBox(vec2 p, vec4 box) {
  return all(greaterThanEqual(p,box.xy)) && all(lessThanEqual(p,box.zw));
}
float sideOfEdge(vec2 p, vec2 a, vec2 b) {
  vec2 d=b-a;
  return dot(vec2(-d.y,d.x),p-a);
}
bool insideCut(int rider, vec2 p) {
  int box=rider*${groups + 1};
  vec2 span=uSnowSpan[rider];
  if (P.y<span.x || P.y>span.y || !withinSnowBox(p,uSnowBoxes[box])) return false;
  // Keep the inner loop short and uniform. Early returns here slow down
  // the whole material pass on tile-based GPUs, even outside the cuts.
  bool found=false;
  for (int j=0;j<${groups};j++) {
    if (!withinSnowBox(p,uSnowBoxes[box+j+1])) continue;
    int start=rider*${rows}+j*${step};
    vec4 a=uSnowEdges[start];
    for (int k=1;k<=${step};k++) {
      if (j*${step}+k>=${rows}) break;
      vec4 b=uSnowEdges[start+k];
      // The four edges face inwards. A zero-width row breaks the strip.
      if (a.xy!=a.zw && b.xy!=b.zw &&
          sideOfEdge(p,a.xy,a.zw)>=0. && sideOfEdge(p,b.xy,b.zw)<=0. &&
          sideOfEdge(p,a.xy,b.xy)<=0. && sideOfEdge(p,a.zw,b.zw)>=0.) {
        float width=skiWidth(start+k-1);
        // A board clears the entire span. Leave the snow between skis
        // intact as the stance changes.
        vec2 u=(a.zw-a.xy)*width, v=(b.zw-b.xy)*skiWidth(start+k);
        found=found || width==0. || sideOfEdge(p,a.xy+u,b.xy+v)>=0. || sideOfEdge(p,a.zw-u,b.zw-v)<=0.;
      }
      a=b;
    }
  }
  return found;
}
bool cutSnow() {
  vec2 p=vec2(P.x,-P.z);
  return insideCut(0,p)${multiplayer ? ' || insideCut(1,p)' : ''};
}`,
  }
}

function extend(boxes, i, a, b) {
  boxes[i] = Math.min(boxes[i], a.x, b.x)
  boxes[i + 1] = Math.min(boxes[i + 1], a.s, b.s)
  boxes[i + 2] = Math.max(boxes[i + 2], a.x, b.x)
  boxes[i + 3] = Math.max(boxes[i + 3], a.s, b.s)
}

export function updateCuts(uniforms, rider, samples) {
  const edges = uniforms.uSnowEdges.value
  const boxes = uniforms.uSnowBoxes.value
  const span = uniforms.uSnowSpan.value
  const widths = uniforms.uSnowWidths.value
  const start = rider * rows * 4
  const box = rider * (groups + 1) * 4
  edges.fill(0, start, start + rows * 4)
  widths.fill(0, rider * rows, (rider + 1) * rows)
  // Inverted finite bounds reject an empty group on the GPU.
  const far = 1e9
  for (let i = box; i <= box + groups * 4; i += 4) {
    boxes[i] = boxes[i + 1] = far
    boxes[i + 2] = boxes[i + 3] = -far
  }
  let low = far, high = -far
  for (let i = 0; i < samples.length; i++) {
    const cut = samples[i].cut
    if (!cut) continue
    const { left, right } = cut
    const k = start + i * 4
    edges[k] = left.x
    edges[k + 1] = left.s
    edges[k + 2] = right.x
    edges[k + 3] = right.s
    widths[rider * rows + i] = cut.width
    low = Math.min(low, left.y, right.y)
    high = Math.max(high, left.y, right.y)
    // Consecutive groups share the section at their common boundary.
    const group = box + 4 * (1 + Math.floor(i / step))
    extend(boxes, box, left, right)
    extend(boxes, group, left, right)
    if (i && i % step === 0) extend(boxes, group - 4, left, right)
  }
  span[rider * 2] = low - 0.3
  span[rider * 2 + 1] = high + 0.3
}
