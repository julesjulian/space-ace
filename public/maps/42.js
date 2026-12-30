// 42: a big, almost empty box, with the number written in 83 circles. Whoever gets more than half wins, so it takes 42, and a time trial
// ends there too.
addMap('42',(()=>{
 // n steps of the same length from one point to the next. The first point is left out, since the line before ends there.
 const line=(n,x,y,X,Y)=>[...Array(n)].map((_,i)=>[Math.round(x+(X-x)*(i+1)/n),Math.round(y+(Y-y)*(i+1)/n)]);
 // The arc of the 2, clockwise from its left end. It meets the diagonal without a kink.
 const cx=1482,cy=675,r=345,arc=[...Array(19)].map((_,i)=>{const a=(180+i*12.05)*Math.PI/180;return[Math.round(cx+r*Math.cos(a)),Math.round(cy+r*Math.sin(a))]});
 const four=[...line(14,718,330,188,1180),...line(9,188,1180,868,1180),...line(12,718,1180,718,330),...line(6,718,1180,718,1640)];
 const two=[...arc,...line(14,...arc[18],1137,1640),...line(9,1137,1640,1827,1640)];
 return[315,1,[1008,1800],(P,C,K,S,Z,R)=>R(80,80,1856,1856),{seed:424242,half:1,pads:3,stops:[[300,1800],[1716,1800]],circ:[...four,...two]}];
})());
