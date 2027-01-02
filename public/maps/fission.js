// Fission: a nuclear reactor. The core is in the middle, with a steam generator on each side and pipes between them. Carbon rods
// are pushed in from above, some further than others. Ships split when they touch, when they collect a
// circle and by themselves. What splits off is grey and belongs to nobody. The players start flying at each other.
// After a crash, and in a time trial, they launch from the pad below.
addMap('Fission',(()=>{
 const X=1008;
 const rods=[[724,70,32,890],[858,130,32,500],[992,40,32,740],[1126,150,32,400],[1260,90,32,770],[264,160,32,580],[1720,90,32,500]];
 // A tank with rounded ends.
 const tank=(Q,x,y,w,h,r)=>{
  const end=(cy,from)=>[...Array(13)].flatMap((_,i)=>{const a=from+i*Math.PI/12;return[x+w/2+Math.cos(a)*w/2,cy+Math.sin(a)*r]});
  Q(1,...end(y+r,Math.PI),...end(y+h-r,0));
 };
 return[195,1,[X,1120],(P,C,K,S,Z,R,Q)=>{
  tank(Q,600,240,816,1530,190);// the core
  for(const s of[-1,1]){
   tank(Q,X+s*728-170,330,340,1440,150);// a steam generator
   R(s<0?400:1376,960,240,170);// hot above, cold below
   R(s<0?400:1376,1410,240,170);
  }
  Z(770,1330,476,44);// the plate under the core, with the launch pad
  for(const r of rods)Z(...r);
 },{seed:235092,air:1,stops:[[X,1250]],fission:{gap:130,rush:3,rods},circ:[[807,560],[1209,640],[X,1560],[200,620],[1816,620],[300,1590],[1716,1590]]}];
})());
