// Monopoles: a horseshoe magnet on a sheet of paper, with iron filings. There's no gravity. Ships are magnetic monopoles, so
// they're pushed along the field lines, away from the left pole and into the right one, but nothing turns them.
// The right pole's tip is a landing pad on all three sides, and holds any ship that comes in tail first. Taking off from there is slow, since the engine is hardly stronger than the pull.
addMap('Monopoles',(()=>{
 const X=1008,Y=800,OUT=430,IN=220,END=1190,TIP=200;// the bow's centre, its outer and inner radius, where the pole faces are, and how long the tips are
 const PULL=.09;// how strong the magnet is; between the poles the push is a third more than this
 const MOST=.115;// it never gets stronger than this, so that the engine (0.13) can just about get away from the right pole
 const SPARSE=1.6;// how far apart the filings are
 // Each pole face is a line of magnetic charge. The logarithm would blow up at the corners, so distances never quite reach 0.
 const face=(x,y,a,b)=>{
  const l=x-a,r=x-b,d=y-END;
  return[Math.log((l*l+d*d+400)/(r*r+d*d+400))/2,d?Math.atan(l/d)-Math.atan(r/d):0];
 };
 const field=(x,y)=>{
  const n=face(x,y,X-OUT,X-IN),s=face(x,y,X+IN,X+OUT);
  const u=(n[0]-s[0])*PULL,v=(n[1]-s[1])*PULL,k=Math.min(1,MOST/Math.hypot(u,v));
  return[u*k,v*k];
 };
 const start=[X,190];
 const circ=[[X,1190],[X-325,1330],[X+325,1340],[X,700],[X-650,1000],[X+650,1000],[X,1740],[300,330],[1716,330]];
 // Filings lie along the field, end to end in chains, longer and closer together where it's strong. So the way along the lines
 // is open, and crossing them takes a gap.
 const filings=()=>{
  let sd=1269;const rn=()=>(sd=sd*16807%2147483647)/2147483647;
  const all=[];
  const dir=(x,y)=>{const[u,v]=field(x,y),m=Math.hypot(u,v)||1;return[u/m,v/m,Math.min(1,m/PULL/.8)]};
  const magnet=(x,y)=>{const r=y<Y?Math.hypot(x-X,y-Y):Math.abs(x-X),d=Math.max(IN-r,r-OUT);return y<Y?d:Math.hypot(Math.max(0,d),Math.max(0,y-END))||d};
  const free=(x,y,room,chain)=>x>70&&x<1946&&y>70&&y<1946&&magnet(x,y)>62&&Math.hypot(x-start[0],y-start[1])>110
   &&Math.hypot(Math.max(0,X+IN-x,x-X-OUT),Math.max(0,END-TIP-y,y-END))>150// the way to the landing pads is clear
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
  for(const s of[-1,1])Q(1,X+s*IN,END-TIP-8,X+s*OUT,END-TIP-8,X+s*OUT,END-TIP,X+s*IN,END-TIP);// a groove sets off the pole tips
  for(const{x,y,u,v,h,w}of filings())Q(0,x-u*h,y-v*h,x-v*w,y+u*w,x+u*h,y+v*h,x+v*w,y-u*w);
 },{seed:126937,air:1,heading:-Math.PI/2,inv:1,stops:[[X+325,END+60]],wide:1,sides:[[X+IN,END-TIP/2,TIP/2,-1],[X+OUT,END-TIP/2,TIP/2,1]],grip:.6,fineGrid:1,thin:1,field,circ}];
})());
