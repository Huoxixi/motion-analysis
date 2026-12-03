// Only propose times already present in the user's selected analysis interval.
export function nearbySubjectFrames(times, anchor) {
  const candidates=times.map((time,index)=>({time,index,delta:time-anchor}))
    .filter(({delta})=>Math.abs(delta)>.000001&&Math.abs(delta)<=1.5);
  const frames=[];
  for(const target of [.4,-.4,1.2,-1.2]){
    const choices=candidates.filter(frame=>Math.sign(frame.delta)===Math.sign(target));
    if(!choices.length)continue;
    const closest=choices.reduce((best,next)=>
      Math.abs(next.delta-target)<Math.abs(best.delta-target)?next:best);
    if(!frames.includes(closest))frames.push(closest);
  }
  return frames.map(({time,index})=>({time,index}));
}
