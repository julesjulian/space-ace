// Antigravity: an upside-down world. You fall up, so the "ground" is the ceiling: a hanging mountain range
// with flat valleys for the pads. Cratered asteroids drift in the middle, and a field of spikes waits at the bottom.
addMap('Antigravity',[275,1,[1000,330],(P,C,K,S,Z,R,Q,O,D)=>{
  let sd=4242;const rn=()=>(sd=sd*16807%2147483647)/2147483647;
  // the cave: a lumpy, rounded outline (a squashed superellipse with bumps), not a box
  Q(1,...[...Array(90)].flatMap((_,i)=>{const t=i*6.2832/90,c=Math.cos(t),sn=Math.sin(t),k=1+.05*Math.sin(3*t+1)+.04*Math.sin(7*t)-.09*Math.max(0,sn)*Math.cos(t)**2*Math.sin(4*t+.5)**2+(rn()-.5)*.05,
   e=p=>Math.sign(p)*Math.abs(p)**.8;return[1000+900*k*e(c),1000+900*k*e(sn)]}));
  // the hanging range: peaks point down, with three flat valleys (around x 400, 1000 and 1600) for pads
  const flat=x=>[400,1000,1600].some(c=>Math.abs(x-c)<90),top=[0,0,0,320];
  const arch=x=>180*((x-1000)/880)**2;// the ceiling arches up in the middle
  for(let x=120;x<=1880;x+=40){const v=flat(x)?250:[400,1000,1600].some(c=>Math.abs(x-c)<130)?290:310+rn()*220*(Math.sin(x/90)*.5+.6);top.push(x,v+arch(flat(x)?[400,1000,1600].find(c=>Math.abs(x-c)<90):x))}
  top.push(2016,320,2016,0);Q(0,...top);
  // a few long stalactites
  [[700,470,700],[1300,470,720],[300,520,700],[1700,520,720]].forEach(([x,y0,y1])=>Q(0,x-45,y0,x+45,y0,x+8,y1,x-6,y1));
  // the spike field along the bottom
  const bot=[0,2016,0,1680];const bowl=x=>-240*((x-1000)/880)**2;// and the spike field curves up at the sides, like a bowl
  for(let x=120;x<=1880;x+=55)bot.push(x,1720-rn()*40+bowl(x),x+27,1600-rn()*120+bowl(x+27));bot.push(2016,1680,2016,2016);Q(0,...bot);
  // cratered asteroids
  [[520,820,95],[880,700,70],[1180,880,105],[1500,760,80],[700,1120,85],[1060,1260,65],[1380,1180,90],[330,1150,60],[1700,1100,65]].forEach(([x,y,r])=>{
    K(r,x,y);for(let k=0;k<2;k++){const a=rn()*6.28;C(r*(.25+rn()*.12),x+r*.85*Math.cos(a),y+r*.85*Math.sin(a))}});
  D(1000,330);D(400,410);D(1600,410);
},{seed:77331,inv:1,pads:3,rag:[120,520,1880,1500],circ:[[400,580],[1600,580],[1000,560],[700,880],[1340,1020],[1020,1050],[520,1330],[1500,1340],[1000,1480]]}]);
