// Monopoles: a horseshoe magnet on a sheet of paper, with iron filings. There's no gravity. Ships are magnetic monopoles, so
// they're pushed along the field lines, away from the left pole and into the right one, but nothing turns them. The magnet has a
// coil around its bow, and flying through the switch near the start reverses the field.
addMap('Monopoles',(()=>{
 const X=1008,Y=800,OUT=430,IN=220,END=1190;// the bow's centre, its outer and inner radius, and where the pole faces are
 const PULL=.09;// how strong the magnet is; at the middle of a pole face the push is about three times this
 const SPARSE=1.6;// how far apart the filings are
 // Each pole face is a line of magnetic charge. The logarithm would blow up at the corners, so distances never quite reach 0.
 const face=(x,y,a,b)=>{
  const l=x-a,r=x-b,d=y-END;
  return[Math.log((l*l+d*d+400)/(r*r+d*d+400))/2,d?Math.atan(l/d)-Math.atan(r/d):0];
 };
 const field=(x,y)=>{
  const n=face(x,y,X-OUT,X-IN),s=face(x,y,X+IN,X+OUT);
  return[(n[0]-s[0])*PULL,(n[1]-s[1])*PULL];
 };
 const flip=[X-180,190,62];// the switch: its middle, and how far the contacts are from there
 const start=[X,190];
 const circ=[[X,1190],[X-325,1330],[X+325,1340],[X,700],[X-650,1000],[X+650,1000],[X,1740],[300,330],[1716,330]];
 // Filings lie along the field, end to end in chains, longer and closer together where it's strong. So the way along the lines
 // is open, and crossing them takes a gap.
 const filings=()=>{
  let sd=1269;const rn=()=>(sd=sd*16807%2147483647)/2147483647;
  const all=[];
  const dir=(x,y)=>{const[u,v]=field(x,y),m=Math.hypot(u,v)||1;return[u/m,v/m,Math.min(1,m/PULL/.8)]};
  const magnet=(x,y)=>{const r=y<Y?Math.hypot(x-X,y-Y):Math.abs(x-X),d=Math.max(IN-r,r-OUT);return y<Y?d:Math.hypot(Math.max(0,d),Math.max(0,y-END))||d};
  const free=(x,y,room,chain)=>x>70&&x<1946&&y>70&&y<1946&&magnet(x,y)>62&&Math.hypot(x-start[0],y-start[1])>110&&Math.hypot(x-flip[0],y-flip[1])>125
   &&circ.every(c=>Math.hypot(x-c[0],y-c[1])>58)&&all.every(f=>f.chain===chain||Math.hypot(x-f.x,y-f.y)>room);
  const lay=(x,y,chain)=>{
   const[u,v,m]=dir(x,y),h=11+12*m,w=2.5+1.5*m,room=(118-26*m)*SPARSE;
   if(![-1,0,1].every(k=>free(x+u*h*k,y+v*h*k,room,chain)))return 0;
   all.push({x,y,u,v,h,w,chain});return 1;
  };
  for(let chain=0;chain<900;chain++){
   const x0=70+rn()*1876,y0=70+rn()*1876,skip=rn();
   if(!lay(x0,y0,chain))continue;
   for(const way of[1,-1]){
    let x=x0,y=y0;
    for(let k=0;k<40;k++){
     const gap=(112+30*((skip*(k+3)*7)%1))*SPARSE;
     for(let s=0;s<gap;s+=4){const[u,v]=dir(x,y);x+=u*4*way;y+=v*4*way}
     if(!lay(x,y,chain))break;
    }
   }
  }
  return all;
 };
 return[0,1,start,(P,C,K,S,Z,R,Q)=>{
  R(20,20,1976,1976);
  const arc=(r,from,to)=>[...Array(61)].flatMap((_,i)=>{const a=(from+(to-from)*i/60)*Math.PI/180;return[X+r*Math.cos(a),Y+r*Math.sin(a)]});
  Q(0,X-OUT,END,...arc(OUT,180,360),X+OUT,END,X+IN,END,...arc(IN,360,180),X-IN,END);
  for(const s of[-1,1])Q(1,X+s*IN,END-130,X+s*OUT,END-130,X+s*OUT,END-122,X+s*IN,END-122);// a groove sets off the pole tips
  for(let deg=204;deg<=336;deg+=6){// the gaps between the coil's windings
   const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),at=(r,o)=>[X+r*c-o*s,Y+r*s+o*c];
   Q(1,...at(IN-2,-2.5),...at(OUT+2,-2.5),...at(OUT+2,2.5),...at(IN-2,2.5));
  }
  const[fx,fy,half]=flip,post=(x,y,r)=>Q(0,x-r,y-r,x+r,y-r,x+r,y+r,x-r,y+r);
  post(fx,fy+half+9,11);for(const s of[-1,1])post(fx+s*half*.36,fy-half-9,9);
  for(const{x,y,u,v,h,w}of filings())Q(0,x-u*h,y-v*h,x-v*w,y+u*w,x+u*h,y+v*h,x+v*w,y-u*w);
 },{seed:126934,air:1,fineGrid:1,thin:1,field,switch:flip,circ}];
})());
