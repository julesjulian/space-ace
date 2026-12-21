// Fjords: open sea to the west, a ragged coast, and long winding fjords cutting east into the land.
// Built once from a fixed seed so the dots can sit at the fjord heads.
addMap('Fjords',(()=>{let sd=7;const rn=()=>(sd=sd*16807%2147483647)/2147483647,coast=[],fj=[];
 for(let y=100;y<=1900;y+=35)coast.push(540+rn()*110-55,y);
 [[250,1650],[560,1420],[880,1850],[1200,1560],[1500,1820],[1790,1380]].forEach(([y,xe],j)=>{const p=[],b=[];
  for(let x=500;x<=xe;x+=60)p.push(x,y+Math.sin(x/160+j*2)*65+rn()*30-15);
  for(let i=0;i<p.length;i+=2)b.push([34+rn()*24,p[i]+rn()*24-12,p[i+1]+rn()*36-18]);fj.push([p,b])});
 return[200,1,[350,1000],(P,C,K,S,Z,R,Q,O,D)=>{Q(1,100,100,...coast,100,1900);
  for(const[p,b]of fj){P(72,...p);b.forEach(c=>C(...c))}
  K(70,350,1110);K(55,420,620);K(45,260,1460);K(35,470,1700);D(350,1000)},
  {seed:126717,pads:1,circ:[[300,300],...fj.map(([p])=>[Math.round(p[p.length-2]),Math.round(p[p.length-1])])]}]})());
