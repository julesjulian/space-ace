// Alpe d'Huez: the climb with its 21 hairpins, seen from the side. Each straight slopes as much as the real one compared with the
// others, only steeper, so that you can see and feel it: the hardest is above bend 18, and after bend 15 or 6 you can catch your
// breath. Longer straights are longer here too, but not by as much, since a ship has to fit between bends 20 and 19 as well.
// There's one circle in each bend and ten in a row before the finish. Low down, a wide chute goes straight up past five bends, which is
// a good way to catch up. Further up, the gaps in the grass are narrow and skip a single bend.
// There's a pad at about every other bend. After a crash you start again from the last one you've come past (see fx.climb in physics.js).
addMap("Alpe d'Huez",(()=>{
 // Both from the start to bend 21, from there to bend 20 and so on (road © OpenStreetMap contributors, by way of Overture Maps).
 const grades=[9.1,9.1,8.2,9.9,12.8,7.5,11.6,4.7,7.1,11.9,4.8,9.2,7.8,11.8,5.6,8.6,4.3,11.1,7.3,8.8,4.7,7.4];// percent
 const metres=[920,680,140,280,340,280,600,420,700,520,480,540,540,580,540,1120,520,440,540,660,500,1980];
 const RISE=1790,START=[960,1895],shortcuts=[13,11,8,5,2],CHUTE=1108;
 const run=metres.map((m,i)=>Math.sqrt(m)*17*(i%2?-1:1)),sum=grades.reduce((s,g,i)=>s+g*Math.abs(run[i]),0);
 const road=[START];// the start, bends 21 to 1 and the finish
 grades.forEach((g,i)=>{const[x,y]=road[i];road.push([x+run[i],y-RISE*g*Math.abs(run[i])/sum])});
 const bend=n=>road[22-n],on=(a,b,x)=>a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);
 const[top,last]=[road[22],bend(1)],finish=[...Array(10).keys()].map(i=>[top[0]+34*i,on(top,last,top[0]+34*i)]);
 const circ=[...road.slice(1,22).map(([x,y],i)=>[x+(i%2?22:-22),y]),...finish.reverse()].map(p=>p.map(Math.round));
 const stops=[21,20,17,15,13,11,9,7,5,3,1].map(n=>[bend(n)[0]+(n%2?-36:36),bend(n)[1]]).concat([top]);
 return[105,1,START,(P,C,K,S,Z,R,Q,O,D)=>{
  P(62,...road.flat());
  C(42,...START);C(42,...road[22]);// Bourg d'Oisans and the resort
  P(84,CHUTE,on(bend(21),bend(20),CHUTE)-12,CHUTE,on(bend(16),bend(15),CHUTE)+12);// past bends 20 to 16
  for(const n of shortcuts){// up from the straight below a bend to the one above it
   const b=bend(n),a=road[21-n],c=road[23-n],x=b[0]+(Math.abs(a[0]-b[0])<Math.abs(c[0]-b[0])?a[0]-b[0]:c[0]-b[0])*.72;
   P(44,x,on(a,b,x),x,on(b,c,x))}
 },{seed:137081,pads:13,padgap:120,fineGrid:1,circ,stops,climb:road.flat()}];
})());
