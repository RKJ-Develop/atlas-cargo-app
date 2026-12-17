'use strict';
// Small, self-contained QR Model 2 version 1-L alphanumeric encoder for
// exactly the opaque Atlas AC-<16 hex> cargo code. No remote QR service.
(() => {
 const alphabet='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
 const mul=(a,b)=>{let r=0;while(b){if(b&1)r^=a;b>>=1;a<<=1;if(a&256)a^=0x11d}return r};
 function matrix(value){
  if(!/^(?:AC|AN)-[A-F0-9]{16}$/.test(value))throw Error('Invalid cargo QR code');
  const bits=[],push=(v,n)=>{for(let i=n-1;i>=0;i--)bits.push((v>>i)&1)};
  push(2,4);push(value.length,9);
  for(let i=0;i<value.length;i+=2){const a=alphabet.indexOf(value[i]);if(i+1<value.length)push(a*45+alphabet.indexOf(value[i+1]),11);else push(a,6)}
  push(0,Math.min(4,152-bits.length));while(bits.length%8)bits.push(0);
  const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>(a<<1)|b,0));
  for(let i=0;data.length<19;i++)data.push(i%2?0x11:0xec);
  let generator=[1],root=1;
  for(let k=0;k<7;k++){const g=Array(generator.length+1).fill(0);for(let j=0;j<generator.length;j++){g[j]^=generator[j];g[j+1]^=mul(generator[j],root)}generator=g;root=mul(root,2)}
  const remainder=[...data,...Array(7).fill(0)];for(let i=0;i<19;i++){const factor=remainder[i];for(let j=0;j<generator.length;j++)remainder[i+j]^=mul(generator[j],factor)}
  const words=[...data,...remainder.slice(19)],stream=words.flatMap(n=>Array.from({length:8},(_,i)=>(n>>(7-i))&1)),N=21;
  const grid=Array.from({length:N},()=>Array(N).fill(null));
  const f=(x,y,v)=>{if(x>=0&&y>=0&&x<N&&y<N)grid[y][x]=!!v};
  for(const [x,y] of [[3,3],[17,3],[3,17]])for(let dx=-4;dx<=4;dx++)for(let dy=-4;dy<=4;dy++){const d=Math.max(Math.abs(dx),Math.abs(dy));f(x+dx,y+dy,d!==2&&d!==4)}
  for(let i=8;i<N-8;i++){f(6,i,i%2===0);f(i,6,i%2===0)}
  const format=0x77c4,bit=i=>(format>>i)&1; // L / mask 0
  for(let i=0;i<=5;i++)f(8,i,bit(i));f(8,7,bit(6));f(8,8,bit(7));f(7,8,bit(8));for(let i=9;i<15;i++)f(14-i,8,bit(i));
  for(let i=0;i<8;i++)f(N-1-i,8,bit(i));for(let i=8;i<15;i++)f(8,N-15+i,bit(i));f(8,N-8,true);
  let index=0;for(let right=N-1;right>=1;right-=2){if(right===6)right=5;const up=((right+1)&2)===0;for(let i=0;i<N;i++){const y=up?N-1-i:i;for(let j=0;j<2;j++){const x=right-j;if(grid[y][x]===null)grid[y][x]=Boolean((stream[index++]||0)^((x+y)%2===0?1:0))}}}
  if(index!==208)throw Error('QR structural error');return grid
 }
 function draw(canvas,value,scale=6){
  const m=matrix(value),n=m.length+8;canvas.width=canvas.height=n*scale;
  const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.fillStyle='#fff';ctx.fillRect(0,0,n*scale,n*scale);ctx.fillStyle='#000';
  m.forEach((row,y)=>row.forEach((v,x)=>{if(v)ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale)}))
 }
 const ACC={matrix,draw};if(typeof window!=='undefined')window.AtlasCargoQR=ACC;if(typeof module!=='undefined')module.exports=ACC;
})();
