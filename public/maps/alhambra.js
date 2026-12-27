// Alhambra: a 12-fold girih. The tunnels are the strapwork lines, found with Hankin's method on the 4.6.12 tiling
// (dodecagons, hexagons and squares): two rays leave each edge's midpoint at an angle and run until they meet.
// That gives 12-point stars round each dodecagon, 6-point stars in the hexagons, and the rock pieces between.
addMap('Alhambra',(()=>{const L=175,r3=Math.sqrt(3),G=L*(3+r3),h=G*r3/2,th=1,u=a=>[Math.cos(a),Math.sin(a)];
 // a dodecagon (12-point star) at each point of a hexagonal grid; a hexagon (6-point star) and three squares (4-point crosses) beside each
 const cen=(i,j)=>[1000+i*G+(j&1)*G/2,1000+j*h],hex=(i,j,a)=>{const[x,y]=cen(i,j);return[x+G/r3*Math.cos(a),y-G/r3*Math.sin(a)]},sq=(i,j,a)=>{const[x,y]=cen(i,j);return[x+G/2*Math.cos(a),y-G/2*Math.sin(a)]};
 // the circles sit in little star rooms: opened-up 6-point stars and squares
 const H=[hex(-1,0,.5236),hex(-1,1,1.5708),hex(-1,0,1.5708),hex(-2,1,.5236),hex(0,0,1.5708),sq(-1,-1,0),sq(-1,1,0)].flatMap(([x,y])=>x<999?[[x,y],[2000-x,y]]:[[x,y]]).map(p=>p.map(Math.round));
 return[175,1,[912,600],(P,C,K,S,Z,R,Q,O,D)=>{
  const poly=(cx,cy,n,a,f0)=>{const lp=[],op=H.some(([p,q])=>Math.hypot(p-cx,q-cy)<9);for(let k=0;k<n;k++){const f=f0+k*6.2832/n,p=f+3.1416/n,[mx,my]=[cx+a*Math.cos(f),cy+a*Math.sin(f)],[dx,dy]=u(f+1.5708+th),[vx,vy]=u(p);
    const s=((cx-mx)*vy-(cy-my)*vx)/(dx*vy-dy*vx),X=[mx+s*dx,my+s*dy],[nx,ny]=[cx+a*Math.cos(f+6.2832/n),cy+a*Math.sin(f+6.2832/n)];P(50,mx,my,...X,nx,ny);lp.push(mx,my,...X)}if(op||n==12&&cx==1000&&cy==1000)Q(1,...lp)};
  for(let j=-3;j<=3;j++)for(let i=-3;i<=3;i++){const[cx,cy]=cen(i,j);poly(cx,cy,12,L*(2+r3)/2,0);
   for(const a of[.5236,1.5708])poly(...hex(i,j,a),6,L*r3/2,3.1416-a);for(const a of[0,1.0472,2.0944])poly(...sq(i,j,a),4,L/2,-a)}
},
  {seed:182150,mirror:1,tile:1,pads:6,duo:1,padw:22,stops:[[260,600],[674,1317]],circ:H}]})());
