// Each still is a real Playwright state. Move one camera over all states,
// keeping the click targets in the app's original CSS coordinates.
export function composition(scene, marks) {
  const dark = scene === 'approval';
  const duration = dark ? 13 : 10;
  const frames = ['inbox', 'open', ...Array.from({ length: marks.count }, (_, i) => 'type'+i),
    'waiting', 'result', ...(dark ? ['denied'] : [])];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<script src="./gsap.min.js"></script>
<style>
*{margin:0;box-sizing:border-box}
body,#root{width:960px;height:600px;overflow:hidden}
#root{position:relative;background:${dark ? '#283754' : '#cadaf7'}}
#screen{position:absolute;inset:19px 21px 20px;overflow:hidden;border-radius:12px;
 box-shadow:0 6px 16px #0e245b35,0 0 0 1px #14265024;background:${dark ? '#1b2029' : 'white'}}
#camera,.state{position:absolute;top:0;left:0;width:1440px;height:880px;transform-origin:0 0}
.state{visibility:hidden}
#pointer{position:absolute;top:0;left:0;filter:drop-shadow(0 2px 3px #10204260);transform-origin:0 0}
#ring{position:absolute;width:44px;height:44px;left:-22px;top:-22px;border-radius:50%;
 border:3px solid #3884ff;opacity:0}
</style></head>
<body><main id="root" data-composition-id="main" data-start="0" data-width="960" data-height="600" data-duration="${duration}">
<div id="screen" class="clip" data-start="0" data-duration="${duration}" data-track-index="0">
<div id="camera">
${frames.map(name=>'<img alt="" class="state" id="'+name+'" src="./'+name+'.png">').join('\n')}
<div id="pointer"><div id="ring"></div><svg width="26" height="32" viewBox="0 0 26 32"><path d="M2 2L22 18L13 19L18 28L13 30L8 21L2 27Z" fill="#122245" stroke="white" stroke-width="2.2" stroke-linejoin="round"/></svg></div>
</div></div></main>
<script>
const m = ${JSON.stringify(marks)};
const dark = ${dark};
const tl = gsap.timeline({paused:true,defaults:{ease:'power2.inOut'}});
let current;
function show(id, at) {
  if(current) tl.set('#'+current,{visibility:'hidden'},at);
  tl.set('#'+id,{visibility:'visible'},at);
  current=id;
}
function camera(at,duration,zoom,cx,cy) {
  const scale=918/1440*zoom;
  const x = Math.min(0,Math.max(918-1440*scale,459-cx*scale));
  const y = Math.min(0,Math.max(561-880*scale,280.5-cy*scale));
  tl.to('#camera',{x,y,scale,duration},at);
  tl.to('#pointer',{scale:1.28/zoom,duration},at);
}
function move(at,duration,[x,y]) {
  tl.to('#pointer',{x,y,duration},at);
}
function click(at) {
  tl.fromTo('#ring',{scale:0.3,opacity:1},{scale:1.35,opacity:0,duration:0.38,ease:'power2.out',immediateRender:false},at);
}
function fade(at,opacity) {tl.to('#pointer',{opacity,duration:.16},at)}
camera(0,0,1,720,440);
move(0,0,[575,436]);
if(!dark){
  show('inbox',0);
  move(.25,.55,m.thread);
  click(.8);
  show('open',.92);
}else{
  show('open',0);
}
const start=dark ? .5 : 1.35;
camera(start,.78,2.65,1240,745);
move(start,.76,[m.ask[0]-125,m.ask[1]]);
click(start+.78);
fade(start+.88,0);
for(let i=0;i<m.count;i++) show('type'+i,start+1.05+i*.13);
const send=start+2.86;
move(send-.46,.46,m.send);
fade(send-.48,1);
click(send);
show('waiting',send+.12);
fade(send+.25,0);
camera(send+.24,.85,dark?2.45:2.55,1230,164);
show('result',send+.76);
if(dark){
  camera(6.55,1.05,2.52,1220,558);
  move(8.06,.65,m.deny);
  fade(8.15,1);
  click(8.95);
  show('denied',9.37);
  fade(9.1,0);
  camera(9.07,.7,2.5,1210,170);
}
camera(${duration}-1.25,.84,1,720,440);
move(${duration}-1.22,.65,[575,436]);
fade(${duration}-.47,1);
show(dark?'open':'inbox',${duration}-.25);
tl.set('#screen',{opacity:1},${duration});
window.__timelines=window.__timelines||{};
window.__timelines.main=tl;
tl.seek(0);
</script></body></html>`;
}
