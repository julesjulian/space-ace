// Hadrons: CERN's two rings. You start in the small one (the SPS) and get injected into the big one (the LHC), which share a
// stretch on the left where the road forks. Both rings push you clockwise, and nothing flies faster than light (see fx.rings
// in physics.js). At each row of circles a cavity boosts ships forward, harder than they can thrust back, so a row takes several laps.
addMap('Hadrons',(()=>{
 const LHC=[1008,1008,795,130,[90,170,250]],SPS=[588,1008,375,92];// x, y, radius, half width, cavities (degrees clockwise from the left)
 const at=([x,y,r],deg,off=0)=>{const a=(180+deg)*Math.PI/180;return[x+(r+off)*Math.cos(a),y+(r+off)*Math.sin(a)]};
 // Nine circles: two in the SPS, past the fork, and rows of two, three and two at the LHC's cavities.
 const circ=[[110,-38],[180,38]].map(c=>at(SPS,...c));
 [[-60,60],[-72,0,72],[-60,60]].forEach((row,k)=>{for(const o of row)circ.push(at(LHC,LHC[4][k],o))});
 return[205,1,at(SPS,230),(P,C,K,S,Z,R,Q)=>{
  // each ring is one polygon: once round the outer wall, then back round the inner one
  for(const ring of[LHC,SPS]){const wall=(o,dir)=>[...Array(181)].flatMap((_,i)=>at(ring,dir*i*2,o));Q(1,...wall(ring[3],1),...wall(-ring[3],-1))}
 },{seed:271828,air:1,heading:Math.PI*50/180+Math.PI/2,circ,thrust:.2,rings:{c:20,push:.02,boost:.3,full:17,bend:.25,focus:.15,damp:.015,list:[LHC,SPS]}}];
})());
