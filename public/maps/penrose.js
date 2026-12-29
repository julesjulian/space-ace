// Penrose: the aperiodic tiling with a fat and a thin rhomb. Whole tiles are either open space or wall, but the
// ship can ride through both. What stops it is the line between the two (see fx.forms in game.js). Striped tiles lead across:
// their middle opens the way into one colour and shuts the way into the other.
addMap('Penrose',(()=>{
 const X=971,Y=1008,L=241,WALL=4,MARGIN=20,SCALE=.5,FAR=2700,PHI=(1+Math.sqrt(5))/2,TURN=Math.PI/10;
 // Start from a wheel of ten triangles and keep cutting them up by the golden ratio. Two halves make a rhomb. thin: 1 for the thin one.
 let cut=[];const R=L*PHI**6,wheel=i=>[R*Math.cos(i*2*TURN),R*Math.sin(i*2*TURN)];
 for(let i=0;i<10;i++)cut.push([1,[0,0],...(i%2?[wheel(i),wheel(i+1)]:[wheel(i+1),wheel(i)])]);
 const gold=(a,b)=>[a[0]+(b[0]-a[0])/PHI,a[1]+(b[1]-a[1])/PHI];
 for(let k=0;k<6;k++)cut=cut.flatMap(([thin,a,b,c])=>{
  if(thin){const p=gold(a,b);return[[1,c,p,b],[0,p,c,a]]}
  const p=gold(b,a),q=gold(b,c);return[[0,q,c,a],[0,p,q,b],[1,q,p,a]]});
 const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<3,mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2],tiles=[],around=[];
 for(const[thin,a,b,c]of cut){
  const p=[a,b,[b[0]+c[0]-a[0],b[1]+c[1]-a[1]],c].map(([x,y])=>[x+X,y+Y]),m=mid(p[1],p[3]);
  // The tiles that fit are the map. The others go on around it, out of reach.
  const list=p.every(v=>v.every(n=>n>MARGIN&&n<2016-MARGIN))?tiles:around;
  if(Math.hypot(m[0]-1008,m[1]-1008)<FAR&&!list.some(t=>near(t.m,m)))list.push({thin,p,m})}
 // A tile's colour has nothing to do with its shape. These are the middles of the black tiles, of the crossings, which are both
 // colours at once, and of the one that's left out. All the others are purple.
 const black=[[205,223],[911,593],[776,637],[618,752],[1106,593],[1324,523],[1542,452],[1676,637],[1834,152],[1542,823],
  [1407,1008],[1676,1008],[1834,893],[1834,1123],[558,937],[558,1079],[618,1264],[776,1379],[911,1423],[1106,1423],[1263,1308],[1324,1493],[205,1793],[400,1793],[618,1493],[618,1723],[483,1909],[618,523],[618,293]];
 const crossings=[[1347,1193],[400,223],[1676,266]];
 const is=list=>t=>list.some(m=>near(t.m,m));
 around.push(...tiles.splice(tiles.findIndex(is([[1834,1864]])),1));
 for(const t of tiles)t.kind=is(crossings)(t)?2:is(black)(t)?0:1;
 for(const t of [...tiles,...around])t.p=t.p.map(v=>v.map(n=>1008+(n-1008)*SCALE));
 // Between black and purple is a wall. The sides of a crossing are doors, except at the end of the map.
 const walls=[],rim=[],doors=tiles.filter(t=>t.kind===2).map(t=>({t,p:t.p.flat(),edges:[[],[]]}));
 for(const t of tiles)t.p.forEach((a,i)=>{
  const b=t.p[(i+1)%4],other=tiles.find(o=>o!==t&&o.p.some((c,j)=>near(mid(c,o.p[(j+1)%4]),mid(a,b))));
  if(!other)rim.push([...a,...b]);
  else if(t.kind===2)doors.find(d=>d.t===t).edges[other.kind].push([...a,...b]);
  else if(t.kind===0&&other.kind===1)walls.push([...a,...b])});
 return[265,1,[696,1444],(P,C,K,S,Z,R,Q)=>{
  for(const{p}of tiles)Q(1,...p.flat());
  for(const[x,y,X,Y]of[...walls,...rim]){const l=Math.hypot(X-x,Y-y),u=(X-x)/l*WALL/2,v=(Y-y)/l*WALL/2;// a little longer than the edge, to fill the corners
   Q(0,x-u+v,y-v-u,X+u+v,Y+v-u,X+u-v,Y+v+u,x-u-v,y-v+u)}
 },{seed:161803,fineGrid:1,pads:5,stops:[[1086,1069],[1146,664],[1429,1329],[574,1069]],circ:[[960,914],[922,1400],[1421,1322],[1421,1066],[606,1400],[674,1308],[922,616],[606,616],[1421,580],[1196,858],[735,1008],[730,552],[1057,800],[1421,694],[1057,1216]],
  forms:{tiles:[0,1,2].map(k=>tiles.filter(t=>t.kind===k).map(t=>t.p.flat())),walls,rim,doors:doors.map(({p,edges})=>({p,edges})),around:[0,1].map(k=>around.filter(t=>t.thin===k).map(t=>t.p.flat()))}}];
})());
