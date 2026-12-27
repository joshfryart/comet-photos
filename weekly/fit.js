// picks as few orbits as will do for one body. rows: [t,x,y,z,vx,vy,vz]
const O=require('./orbit.js');
const rnd=el=>[+el[0].toPrecision(8),+el[1].toFixed(9),+el[2].toFixed(5),+el[3].toFixed(5),+el[4].toFixed(5),+el[5].toFixed(5)];
function fit(rows,tolf,full){
  const el=rows.map(r=>full?O.fromState(r[0],r.slice(1,4),r.slice(4,7)):rnd(O.fromState(r[0],r.slice(1,4),r.slice(4,7)))),orb=el.map(e=>O.makeOrbit(...e)),n=rows.length;
  const T=x=>full?x:+x.toFixed(3),p=[0,0,0],p2=[0,0,0]; const R=rows.map(r=>Math.hypot(r[1],r[2],r[3])),tol=R.map(tolf);
  const err=(i,j,k)=>{const t=rows[k][0];O.placeOf(orb[i],t,p);O.placeOf(orb[j],t,p2);const s=(t-rows[i][0])/(rows[j][0]-rows[i][0]),w=s*s*(3-2*s);return Math.hypot(p[0]+w*(p2[0]-p[0])-rows[k][1],p[1]+w*(p2[1]-p[1])-rows[k][2],p[2]+w*(p2[2]-p[2])-rows[k][3]);};
  const ok=(i,j)=>{const st=Math.max(1,Math.floor((j-i)/40));for(let k=i+1;k<j;k+=st)if(err(i,j,k)>tol[k])return false;for(let k=i+1;k<j;k++)if(err(i,j,k)>tol[k])return false;return true;};
  const N=[0];let i=0;while(i<n-1){let lo=i+1,st=1;while(i+st*2<=n-1&&ok(i,i+st*2)){st*=2;lo=i+st;}let hi=Math.min(n-1,i+st*2);if(hi>lo&&ok(i,hi))lo=hi;else while(hi-lo>1){const m=(lo+hi)>>1;if(ok(i,m))lo=m;else hi=m;}i=lo;N.push(i);}
  // hidden trouble: a jump between neighbouring samples that plain orbits can't follow
  const bad=[];for(let k=0;k<n-1;k++){O.placeOf(orb[k],rows[k+1][0],p);const d=Math.hypot(p[0]-rows[k+1][1],p[1]-rows[k+1][2],p[2]-rows[k+1][3]);if(d>3*Math.min(tol[k],tol[k+1]))bad.push([k,d]);}
  if(N.length==2&&err(1<n?0:0,0,0)<1){} return {rows:N.map(k=>[T(rows[k][0]),...el[k]]),bad};
}
module.exports={fit};
