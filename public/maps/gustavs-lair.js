// Gustav's Lair, traced from Gustav's drawing: a big round hall at the bottom with the start pad on its floor, a rock
// triangle in the hall with a landing pad on a little tower at its tip, and a tall shaft widening up to two lobes at
// the top, a square one with a ledge beside it on the left and a round finger on the right. Points are in the
// drawing's own coordinates; G maps them onto the cave.
addMap("Gustav's Lair",(()=>{const G=(...a)=>a.map((v,i)=>Math.round(i&1?60+(v-85)*.98:1000+(v-715)*.98));
 return[95,1,G(765,1905),(P,C,K,S,Z,R,Q,O,D)=>{
  Q(1,...G(495,985,420,1000,300,1050,200,1130,130,1250,95,1400,90,1520,95,1625,130,1700,200,1780,300,1860,420,1920,550,1945,640,1955,805,1955,
   870,1925,1000,1870,1120,1800,1220,1720,1300,1600,1335,1480,1340,1350,1310,1200,1270,1100,1200,1010,1100,950,990,930,// the round hall
   1245,290,1050,265,1055,180,1040,120,1010,95,970,100,940,130,925,180,918,268,// up the shaft's right side to the round finger
   700,265,690,160,670,130,625,115,605,125,580,150,510,185,495,250,490,375,470,348,360,352,// the square lobe and the ledge beside it
   375,470,400,560,430,700,460,850,480,940));// down the shaft's left side
  Q(0,...G(520,1275,800,1245,738,1062,738,922,665,922,665,1050));// the triangle with its little tower
  D(...G(765,1905));D(...G(701,880))},// the start, and the tower top (a second pad)
 {seed:190069,wide:1,pads:2,circ:[[570,230],[615,372],[995,170],[990,558],[625,740],[1095,1500],[690,1597]].map(p=>G(...p))}]})());
