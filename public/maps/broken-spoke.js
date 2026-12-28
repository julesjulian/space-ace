// Broken Spoke: inside a spinning bicycle wheel. There's no gravity at the hub, where you start, and the further out you get,
// the harder you're flung at the rim (see fx.spin in physics.js). The spokes cross in pairs, as on a real wheel, and the
// broken ones are the way through.
addMap('Broken Spoke',(()=>{
 const X=1008,Y=1008,RIM=940,HUB=190,BORE=150,W=11;// the rim's inside, the hub's outside and inside, the spokes' thickness
 const at=(r,deg)=>{const a=deg*Math.PI/180;return[X+r*Math.cos(a),Y+r*Math.sin(a)]};
 const disc=r=>[...Array(120)].flatMap((_,i)=>at(r,i*3));
 // Six pairs of spokes. Each spoke runs from one side of its pair's middle at the hub to the other side at the rim.
 // gap: the broken-out part [from, to], as fractions of the way out; bend: how far the outer stump's tip is bent, in pixels.
 const spokes=[
  [-60,1,[.34,.54],34],[-60,-1,[.62,.81],-26],
  [0,1,[.6,.79],-24],[0,-1,[.36,.56],-30],
  [60,1,[.4,.6],-34],[60,-1],
  [120,1],[120,-1,[.6,.8],26],
  [180,1],[180,-1,[.38,.58],32],
  [240,1],[240,-1,[.52,.72],-30],
 ];
 const doors=[-90,30,90,150,210];// where the hub is open
 const circ=[[850,-60],[600,-30],[850,0],[850,38],[490,60],[850,98],[840,120],[560,180],[850,240]].map(c=>at(...c));
 return[40,0,[X,Y],(P,C,K,S,Z,R,Q)=>{
  Q(1,...disc(RIM+22));Q(0,...disc(RIM+14));Q(1,...disc(RIM));// the tyre is a thin line around the rim
  const bar=(x0,y0,x1,y1)=>{const l=Math.hypot(x1-x0,y1-y0),u=(y1-y0)/l*W/2,v=-(x1-x0)/l*W/2;Q(0,x0+u,y0+v,x1+u,y1+v,x1-u,y1-v,x0-u,y0-v)};
  for(const[mid,side,gap,bend]of spokes){
   const a=at(HUB-10,mid-side*17),b=at(RIM+6,mid+side*15),L=Math.hypot(b[0]-a[0],b[1]-a[1]),
    on=(t,o=0)=>[a[0]+(b[0]-a[0])*t-(b[1]-a[1])/L*o,a[1]+(b[1]-a[1])*t+(b[0]-a[0])/L*o];
   if(!gap){bar(...a,...b);continue}
   bar(...a,...on(gap[0]));
   const knee=gap[1]+(1-gap[1])*.35;bar(...on(gap[1],bend),...on(knee));bar(...on(knee-.004),...b);
  }
  Q(0,...disc(HUB));Q(1,...disc(BORE));
  for(const d of doors)Q(1,...at(BORE-12,d-15),...at(HUB+8,d-12),...at(HUB+8,d+12),...at(BORE-12,d+15));
 },{seed:700192,air:1,fineGrid:1,spin:[X,Y,.07/RIM/2],circ}];
})());
