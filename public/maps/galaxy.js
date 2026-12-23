// NGC 3982: a face-on spiral galaxy of individual stars and planets around a central black hole.
// Gravity pulls toward the black hole, falling off as the inverse square of distance, once the ship lifts off.
addMap('NGC 3982',(()=>{
 let sd=3982;const rn=()=>(sd=sd*16807%2147483647)/2147483647;
 const cx=1000,cy=1000,stars=[];
 const makeArm=(phase,r0,r1,k,step,jit,rmin,rmax,planet,companion)=>{
  const q1=rn()*6.2832,q2=rn()*6.2832,q3=rn()*6.2832,f1=1.2+rn()*1.3,f2=3+rn()*2.6,f3=6+rn()*4.5,curve=(rn()-.5)*1.5,wob=.34+rn()*.24;
  return{phase,r0,r1,k,step,jit,rmin,rmax,planet,companion,
   theta(r){const u=Math.log(r/r0);return phase+k*u+curve*u*u+wob*(Math.sin(f1*u+q1)*.5+Math.sin(f2*u+q2)*.3+Math.sin(f3*u+q3)*.2)}};
 };
 // Two unequal major arms, then shorter feathered branches peeling off them.
 const armA=makeArm(-.55,112,842,4.05,17,27,4,10.5,.18,.46);
 const armB=makeArm(Math.PI-.1,124,868,4.5,18,29,4,11.5,.19,.42);
 const arms=[armA,armB];
 for(let j=0;j<8;j++){
  const base=j%2?armB:armA,rb=190+rn()*480,side=rn()<.5?1:-1;
  arms.push(makeArm(base.theta(rb)+side*(.14+rn()*.3),rb,Math.min(858,rb+120+rn()*270),base.k*(.45+rn()*1.0),22+rn()*12,14+rn()*13,3.5,7.5,.08,.22));
 }
 // Circles sit in small gaps along the arms.
 const holes=[];
 for(const[r,arm]of[[330,armA],[455,armA],[585,armA],[715,armA],[805,armA],[365,armB],[505,armB],[650,armB],[790,armB]]){
  const th=arm.theta(r);holes.push([cx+r*Math.cos(th),cy+r*Math.sin(th)]);
 }
 const add=(s,x,y)=>{
  if(x<s+8||x>2016-s-8||y<s+8||y>2016-s-8||y>1925)return;
  if(Math.hypot(x-cx,y-cy)<78+s)return;
  if(y>1800&&Math.hypot(x-1000,y-1890)<88+s)return;
  for(const[hx,hy]of holes)if(Math.hypot(x-hx,y-hy)<19+s)return;
  stars.push([s,x,y]);
 };
 for(const arm of arms){
  let r=arm.r0,len=0,next=0,prev=null;
  while(r<=arm.r1){
   const th=arm.theta(r),x=cx+r*Math.cos(th),y=cy+r*Math.sin(th);
   if(prev)len+=Math.hypot(x-prev[0],y-prev[1]);
   if(!prev||len>=next){
    len=0;next=arm.step*(.45+rn()*1.15);
    if(rn()<.12)next*=1.9;
    const perp=th+Math.PI/2,width=arm.jit*(.35+.65*r/arm.r1),o1=(rn()*2-1)*width;
    let s1=arm.rmin+rn()**1.4*(arm.rmax-arm.rmin);
    if(rn()<arm.planet)s1*=1.45+rn()*.6;
    const x1=x+Math.cos(perp)*o1,y1=y+Math.sin(perp)*o1;
    add(s1,x1,y1);
    if(rn()<arm.companion){
     const o2=o1+(rn()*2-1)*width*.9,along=(rn()*2-1)*arm.step*.6;
     let s2=arm.rmin+rn()**1.3*(arm.rmax-arm.rmin)*.85;
     if(rn()<arm.planet*.6)s2*=1.4+rn()*.5;
     add(s2,x+Math.cos(perp)*o2+Math.cos(th)*along,y+Math.sin(perp)*o2+Math.sin(th)*along);
     if(rn()<.28){
      const o3=(rn()*2-1)*width,along3=(rn()*2-1)*arm.step*.8;
      add(arm.rmin+rn()**1.3*(arm.rmax-arm.rmin)*.75,x+Math.cos(perp)*o3+Math.cos(th)*along3,y+Math.sin(perp)*o3+Math.sin(th)*along3);
     }
    }
   }
   prev=[x,y];r+=2.5;
  }
 }
 // Dense, slightly oval bulge of small stars around the black hole.
 for(let i=0;i<108;i++){
  const a=rn()*6.2832,rad=86+rn()**.82*104,px=cx+rad*Math.cos(a)*1.12,py=cy+rad*Math.sin(a)*.9;
  add(4+rn()*5.8,px,py);
 }
 // A sparse field of tiny stars beyond the arms.
 for(let i=0;i<52;i++){
  const a=rn()*6.2832,rad=845+rn()*150;
  add(3.5+rn()*2.5,cx+rad*Math.cos(a),cy+rad*Math.sin(a));
 }
 return[215,1,[1000,1880],(P,C,K,S,Z,R,Q,O,D)=>{
  R(0,0,2016,2016);
  Q(0,0,2016,0,1944,300,1940,700,1941,1000,1942,1300,1939,1700,1941,2016,1946,2016,2016);
  K(72,1000,1000);C(54,1000,1000);
  for(const[s,x,y]of stars)K(s,x,y);
  D(1000,1880);
 },{seed:398200,radial:[1000,1000,12000,54],pads:1,circ:holes.map(([x,y])=>[Math.round(x),Math.round(y)])}];
})());
