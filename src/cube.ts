export type Sides=4|6|8|10|12|20
export type Mode=Sides|'6n'|100
type V = [number,number,number]
const X:V=[1,0,0], Y:V=[0,1,0], Z:V=[0,0,1]
const planes:V[][]=[
  [Z,X,Y], [X,Z,Y], [Y,X,Z], [[0,-1,0],X,Z], [[-1,0,0],Z,Y], [[0,0,-1],X,Y]
]
// Each polygonal face is represented by its outward normal and two orthogonal
// tangents. The negative v axis points toward the first vertex.
function triangle(n:V,vertex:V):V[] {
  const d=vertex[0]*n[0]+vertex[1]*n[1]+vertex[2]*n[2]
  const t=n.map((x,i)=>x*d-vertex[i])
  const v=t.map(x=>x/Math.hypot(...t)) as V
  const u:V=[v[1]*n[2]-v[2]*n[1],v[2]*n[0]-v[0]*n[2],v[0]*n[1]-v[1]*n[0]]
  return [n,u,v]
}
const k=1/Math.sqrt(3)
const tetra:V[]=[[k,k,k],[k,-k,-k],[-k,k,-k],[-k,-k,k]]
const four=tetra.map((n,i)=>triangle(n,tetra[(i+1)%4].map(c=>-c) as V))
const eight=[...tetra,...tetra.slice().reverse().map(n=>n.map(c=>-c) as V)]
  .map(n=>triangle(n,[0,0,Math.sign(n[2])]))
// Paired opposite normals give complementary numbers on opposite faces.
function opposite(v:V):V { return [-v[0],-v[1],-v[2]] }
function paired(half:V[]) { return [...half,...half.slice().reverse().map(opposite)] }
function unit(v:V):V {
  const length=Math.hypot(...v)
  return v.map(x=>x/length) as V
}
function dot(a:V,b:V) { return a[0]*b[0]+a[1]*b[1]+a[2]*b[2] }
const phi=(1+Math.sqrt(5))/2
function cyclic(a:number,b:number) {
  const half:V[]=[]
  for(const s of [-1,1]) half.push([0,s*a,b],[b,0,s*a],[s*a,b,0])
  return half
}
// Dual solids: vertices of one supply face normals of the other.
const ico=paired(cyclic(1,phi)).map(unit)
const dodeca=paired([...tetra,...cyclic(phi,1/phi)]).map(unit)

// Ten kites. Alternating heights make each kite's four corners coplanar.
const c=Math.cos(Math.PI/5), rim=0.82, rise=(1-c)/(1+c)
const ring:V[]=[], upper:V[]=[]
for(let i=0;i<10;i++) {
  const a=i*Math.PI/5, x=Math.cos(a), y=Math.sin(a)
  ring.push([rim*x,rim*y,i%2?rise:-rise])
  if(i%2===0) upper.push(unit([x,y,rim/(1+rise)]))
}

// Resolve supporting planes and sort their corners once, outside animation.
function solid(vertices:V[],normals:V[]) {
  const faces=normals.map(n=>{
    const depth=Math.max(...vertices.map(p=>dot(n,p)))
    const points=vertices.filter(p=>depth-dot(n,p)<1e-6)
    const basis=triangle(n,points[0])
    const [,u,v]=basis
    const corners=points.map(p=>({a:dot(p,u),b:dot(p,v)}))
    corners.sort((p,q)=>Math.atan2(p.b,p.a)-Math.atan2(q.b,q.a))
    // Largest circle around the projected normal that fits this face.
    const inset=Math.min(...corners.map((p,i)=>{
      const q=corners[(i+1)%corners.length]
      return Math.abs(p.a*q.b-p.b*q.a)/Math.hypot(p.a-q.a,p.b-q.b)
    }))
    return {basis,depth,corners,inset}
  })
  return {faces,planes:faces.map(f=>f.basis)}
}
const ten=solid([Z,opposite(Z),...ring],paired(upper))
const twelve=solid(dodeca,ico), twenty=solid(ico,dodeca)
export const solids={10:ten,12:twelve,20:twenty}
const models={4:four,6:planes,8:eight,10:ten.planes,12:twelve.planes,20:twenty.planes}


// Pip coordinates on each face, independent of animation and gesture handling.
export const pips:number[][][]=[
  [[0,0]],
  [[-1,-1],[1,1]],
  [[-1,-1],[0,0],[1,1]],
  [[-1,-1],[1,-1],[-1,1],[1,1]],
  [[-1,-1],[1,-1],[0,0],[-1,1],[1,1]],
  [[-1,-1],[1,-1],[-1,0],[1,0],[-1,1],[1,1]]
]

// Unit quaternion, vector part followed by the scalar part.
export type Rotation = readonly [number,number,number,number]
export function compose([x,y,z,w]:Rotation,[a,b,c,d]:Rotation):Rotation {
  const i=w*a+x*d+y*c-z*b, j=w*b-x*c+y*d+z*a
  const k=w*c+x*b-y*a+z*d, r=w*d-x*a-y*b-z*c
  const norm=Math.hypot(i,j,k,r)
  return [i/norm,j/norm,k/norm,r/norm]
}

export function turn(x:number,y:number,z:number,angle:number):Rotation {
  const scale=Math.sin(angle/2)/(Math.hypot(x,y,z)||1)
  return [x*scale,y*scale,z*scale,Math.cos(angle/2)]
}

function projector([x,y,z,w]:readonly number[]) {
  const axes:V[]=[
    [1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)],
    [2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)],
    [2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)]
  ]
  function rotate(v:V):V {
    if(Math.abs(v[0])+Math.abs(v[1])+Math.abs(v[2])>1.000001) {
      return [0,1,2].map(i=>v[0]*axes[0][i]+v[1]*axes[1][i]+v[2]*axes[2][i]) as V
    }
    const a=axes[v[0]?0:v[1]?1:2]
    return v[0]+v[1]+v[2]>0?a:[-a[0],-a[1],-a[2]]
  }
  return rotate
}

export function faceNormal(q:Rotation,face:number,sides:Sides=6) {
  return projector(q)(models[sides][face-1][0])
}

// Rotate one unit vector onto another. The antipodal case has no unique axis.
export function arc(a:V,b:V) {
  let x=a[1]*b[2]-a[2]*b[1], y=a[2]*b[0]-a[0]*b[2], z=a[0]*b[1]-a[1]*b[0]
  const length=Math.hypot(x,y,z)
  const angle=Math.atan2(length,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])
  if(length<1e-10) {
    if(Math.abs(a[0])<0.9) { x=0; y=a[2]; z=-a[1] }
    else { x=-a[2]; y=0; z=a[0] }
  }
  return {x,y,z,angle}
}

export function visibleFaces(q:readonly number[],sides:Sides=6) {
  const model=models[sides]
  const rotate=projector(q)
  const faces=[]
  for(let i=0;i<model.length;i++) {
    const [n,u,v]=model[i]
    const normal=rotate(n)
    if(normal[2]>0.001) faces.push({index:i,normal,u:rotate(u),v:rotate(v)})
  }
  return faces
}

export function front(q:Rotation) {
  return visibleFaces(q).reduce((a,b)=>a.normal[2]>=b.normal[2]?a:b)
}
