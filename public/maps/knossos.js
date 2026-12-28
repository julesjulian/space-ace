// Knossos: a labyrinth that's different every round, so there's no route to memorize. fx.vary builds a map from a layout number; the
// same number always gives the same maze (whole numbers only, no browser-dependent maths), so online both players get the
// same one. addMap registers one fixed example, for whatever only looks at the list of maps.
// The passages start out as a tree that reaches every cell, and after that walls are only ever removed. So nothing can be
// walled in, neither a circle nor a ship. To keep it fair, a maze only counts if clearing it takes about as much flying as
// any other (see effort); otherwise the next one is tried.
addMap('Knossos',(()=>{
 const N=9,CELLS=N*N,MID=(CELLS-1)/2,PITCH=224,WIDTH=130,ENDS=8,CELL=5,TURN=2,ALL=290,RACE=128,SLACK=.02;
 const at=c=>[PITCH*(c%N+.5),PITCH*((c/N|0)+.5)],block=c=>(c/N/3|0)*3+(c%N/3|0);// the 3 × 3 block of cells it's in
 const STEP=[1,N,-1,-N],next=(c,d)=>d==0&&c%N==N-1||d==2&&c%N==0||c+STEP[d]<0||c+STEP[d]>=CELLS?-1:c+STEP[d];
 const rng=s=>()=>{s=s+0x6d2b79f5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
 function carve(r){
  const pick=a=>a[Math.floor(r()*a.length)],all=[...Array(CELLS).keys()],open=all.map(()=>[0,0,0,0]),ways=c=>open[c][0]+open[c][1]+open[c][2]+open[c][3];
  const join=(c,d)=>{open[c][d]=open[next(c,d)][d^2]=1},floor=(c,d)=>d==1&&c==MID||d==3&&next(c,d)==MID;// the start pad needs a floor
  // Grow the tree, mostly from its newest cell (long, winding passages) and now and then from an older one (junctions).
  const seen=new Set([MID]),tips=[MID];
  while(tips.length){const c=r()<.6?tips[tips.length-1]:pick(tips),d=pick([0,1,2,3].filter(d=>next(c,d)>=0&&!seen.has(next(c,d))&&!floor(c,d)));
   if(d==null)tips.splice(tips.indexOf(c),1);else{join(c,d);seen.add(next(c,d));tips.push(next(c,d))}}
  // Open up all but a few dead ends, so there's more than one way round and a wrong turn isn't always the whole way back.
  for(;;){const ends=all.filter(c=>ways(c)==1&&c!=MID);if(ends.length<=ENDS)return ends.length==ENDS&&open;
   const c=pick(ends),d=pick([0,1,2,3].filter(d=>next(c,d)>=0&&!open[c][d]&&!floor(c,d)));if(d==null)return;join(c,d)}
 }
 // Circles and landing pads for a maze. far(c) gives the distances from a cell.
 function place(r,open,far){
  const pick=a=>a[Math.floor(r()*a.length)],all=[...open.keys()],ways=c=>open[c][0]+open[c][1]+open[c][2]+open[c][3];
  // Circles in different blocks all around the start, in dead ends where there are any.
  const away=far(MID),circ=[];
  const blocks=[0,1,2,3,5,6,7,8];blocks.splice(Math.floor(r()*8),1);
  for(const b of blocks){const cells=all.filter(c=>block(c)==b&&away[c]>=4*CELL),ends=cells.filter(c=>ways(c)==1);if(!cells.length)return;circ.push(pick(ends.length?ends:cells))}
  // Landing pads in the four corner blocks.
  const stops=[];
  for(const b of[0,2,6,8]){const cells=all.filter(c=>block(c)==b&&!open[c][1]&&!circ.includes(c));if(!cells.length)return;stops.push(pick(cells))}
  return{circ,stops}
 }
 // Flying effort from a cell to every other: CELL for each one crossed and TURN more for each
 // corner, where you have to brake. Those weights fit simulated flights to within a percent or so.
 function distances(open,from){
  const cost=new Int32Array(CELLS*4).fill(1e9),queue=[[]];for(let d=0;d<4;d++){cost[from*4+d]=0;queue[0].push(from*4+d)}
  for(let e=0;e<queue.length;e++)for(const s of queue[e]||[]){if(cost[s]<e)continue;const c=s>>2;
   for(let d=0;d<4;d++)if(open[c][d]){const t=next(c,d)*4+d,v=e+CELL+((s&3)!=d&&c!=from?TURN:0);if(v<cost[t]){cost[t]=v;(queue[v]||=[]).push(t)}}}
  return Array.from({length:CELLS},(_,c)=>Math.min(cost[c*4],cost[c*4+1],cost[c*4+2],cost[c*4+3]))
 }
 // The least effort that collects every circle, and the least that collects just over half, which wins a race. Tries every
 // order (best holds one number per set of circles and last one).
 function effort(circ,far){
  const n=circ.length,first=far(MID),D=circ.map(c=>{const d=far(c);return circ.map(c=>d[c])}),best=new Float64Array(n<<n).fill(1e9),least=new Array(n+1).fill(1e9);
  circ.forEach((c,k)=>{best[(1<<k)*n+k]=first[c]});
  for(let s=1;s<1<<n;s++){let size=0;for(let k=0;k<n;k++)size+=s>>k&1;
   for(let k=0;k<n;k++){const v=best[s*n+k];if(v>=1e9)continue;least[size]=Math.min(least[size],v);
    for(let j=0;j<n;j++)if(!(s>>j&1)){const i=(s|1<<j)*n+j;best[i]=Math.min(best[i],v+D[k][j])}}}
  return[least[n],least[(n+1)/2]]
 }
 function vary(layout){
  const r=rng(layout);let maze,off=1;
  while(off>SLACK){const open=carve(r);if(!open)continue;
   const known=[],far=c=>known[c]||=distances(open,c);
   for(let k=0;k<12&&off>SLACK;k++){const p=place(r,open,far);if(!p)break;
    const[a,b]=effort(p.circ,far);off=Math.max(Math.abs(a/ALL-1),Math.abs(b/RACE-1));maze={open,...p}}}
  const{open,circ,stops}=maze;
  return[350,1,at(MID),(P)=>{for(let c=0;c<CELLS;c++)for(const d of[0,1])if(open[c][d])P(WIDTH,...at(c),...at(next(c,d)))},
   {seed:314159,vary,circ:circ.map(at),stops:stops.map(at),pads:1+stops.length}]
 }
 return vary(314159)
})());
