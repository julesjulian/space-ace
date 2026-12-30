// 42: a big, almost empty box, with the number written in circles. Against an opponent there are 83, and whoever gets more
// than half wins, so it takes 42. In a time trial there are only 42, and you catch them all.
addMap('42',(()=>{
 // n steps of the same length from one point to the next. The first point is left out, since the line before ends there.
 const line=(n,x,y,X,Y)=>[...Array(n)].map((_,i)=>[Math.round(x+(X-x)*(i+1)/n),Math.round(y+(Y-y)*(i+1)/n)]);
 // The arc of the 2 in n steps, clockwise from its left end. It meets the diagonal without a kink.
 const arc=n=>[...Array(n+1)].map((_,i)=>{const a=(180+i*216.9/n)*Math.PI/180;return[Math.round(1482+345*Math.cos(a)),Math.round(675+345*Math.sin(a))]});
 // Each number is the steps in one stroke. The bar of the 4 comes in two parts, so that a circle sits where it crosses the upright.
 const four=(slope,bar,end,up,down)=>[...line(slope,718,330,188,1180),...line(bar,188,1180,718,1180),...line(end,718,1180,868,1180),...line(up,718,1180,718,330),...line(down,718,1180,718,1640)];
 const two=(top,slope,base)=>{const a=arc(top);return[...a,...line(slope,...a[top],1137,1640),...line(base,1137,1640,1827,1640)]};
 return[315,1,[1008,1800],(P,C,K,S,Z,R)=>R(80,80,1856,1856),{seed:424242,pads:3,stops:[[300,1800],[1716,1800]],
  circ:[...four(14,7,2,12,6),...two(18,14,9)],alone:[...four(7,4,1,6,3),...two(9,6,5)]}];
})());
