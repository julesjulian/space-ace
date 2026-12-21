// Breath: an oxygen molecule. Two atoms (an electron ring round each nucleus), a double bond between them, and two lone pairs on each atom.
addMap('Breath',[185,1,[1000,1080],(P,C,K,S,Z,R,Q,O,D)=>{const E=(c,x,y,r)=>Q(c,...[...Array(40)].flatMap((_,i)=>[x+r*Math.cos(i*.1571),y+r*Math.sin(i*.1571)]));
  E(1,560,1000,300);E(0,560,1000,195);P(70,840,930,1160,930);P(70,840,1070,1160,1070);R(955,930,90,140);
  for(const sgn of[-1,1]){P(95,560-300*Math.cos(.7),1000+sgn*300*Math.sin(.7),250,1000+sgn*270);E(1,240,1000+sgn*275,100)}D(1000,1080)},
  {seed:174231,mirror:1,pads:1,circ:[[240,725],[240,1275],[1760,725],[1760,1275],[1000,950]]}]);
