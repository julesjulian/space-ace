// Genesis, gone strange: a pulsing bead-chain stalk up to a wavy flower with a staring pupil, curly loop-de-loop
// shoots out to a spiky sun on each side, and a hypnotic dead-end eye of rings floating between them
addMap('Genesis',[330,1,[1000,1720],(P,C,K,S,Z,R,Q,O,D)=>{const F=(c,x,y,f,n=96)=>Q(c,...[...Array(n)].flatMap((_,i)=>{const a=i*6.2832/n,rr=f(a);return[x+rr*Math.cos(a),y+rr*Math.sin(a)]}));// polar shape r=f(angle)
  // the stalk swells and pinches like a string of beads
  const st=[];for(let y=1800;y>=1240;y-=10)st.push(1000-62-30*Math.cos((1800-y)/44),y);Q(1,...st,1000,1240,1000,1800);
  // the flower and its pupil, plus a third eye of rings above it, joined by a crooked little neck
  F(1,1000,1050,a=>235+55*Math.cos(8*a)+18*Math.cos(3*a+1.57));F(0,1000,1115,a=>62+22*Math.cos(6*a-1.57));
  Q(1,1000,835,948,755,1000,680);[178,128,88,45].forEach((rr,i)=>F(i%2==0,1000,480,a=>rr+10*Math.cos(10*a+i*.31),120));
  P(46,1000,690,1000,600);P(46,860,480,920,480);F(1,1000,480,a=>32+9*Math.cos(5*a-1.57));
  // a curly shoot (a prolate cycloid: it loops back over itself twice) from the flower to a spiky sun
  const A=[790,930],B=[545,455],L=Math.hypot(B[0]-A[0],B[1]-A[1]),ux=(B[0]-A[0])/L,uy=(B[1]-A[1])/L,sh=[];
  for(let i=0;i<=96;i++){const ph=i/96*12.566,al=ph*L/12.566-125*Math.sin(ph),ac=125-125*Math.cos(ph);sh.push(A[0]+al*ux+ac*uy,A[1]+al*uy-ac*ux)}
  P(66,...sh);F(1,515,330,a=>110+60*Math.cos(9*a));C(70,515,330);D(1000,960);D(1000,1720)},
  {seed:110879,mirror:1,circ:[[1000,960],[515,330],[1485,330]]}]);
