// Feynman: two particles come in, meet, become a wiggly photon (zigzag tunnels) and leave as two particles
addMap('Virtual Photon',[270,1,[1000,1000],(P,C,K,S,Z,R,Q,O,D)=>{P(130,200,450,400,1000,200,1550);C(110,400,1000);C(120,200,450);C(120,200,1550);
 P(66,480,1000,550,850,620,1150,690,850,760,1150,830,850,900,1100,925,990);P(72,925,990,1000,1000);R(930,965,140,85);D(1000,1000)},
 {seed:142555,fineGrid:1,mirror:1,pads:1,circ:[[200,450],[1800,450],[200,1550],[1800,1550],[1000,1000]]}]);
