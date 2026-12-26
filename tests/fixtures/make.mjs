// Small games used by the browser tests: one that uses every way of loading files, and one that tries to break out.
import { deflateRawSync } from 'node:zlib';
import { makeZip } from '../../shared/zip.js';
const enc = (s) => (typeof s === 'string' ? new TextEncoder().encode(s) : new Uint8Array(s));
export const zip = (o) => makeZip(Object.entries(o).map(([name, d]) => ({ name, data: enc(d) })), (d) => new Uint8Array(deflateRawSync(d)));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const WASM = Buffer.from('0061736d0100000001070160027f7f017f030201000707010361646400000a09010700200020016a0b', 'hex');
const wav = Buffer.alloc(44 + 800); wav.write('RIFF', 0); wav.writeUInt32LE(836, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(800, 40);

export const everything = zip({
  'game/index.html': `<!doctype html><html><head><title>Everything</title><meta http-equiv="Content-Security-Policy" content="default-src 'self'">
<link rel="stylesheet" href="css/main.css"><script type="importmap">{"imports":{"lib":"./js/lib.js","kit/":"./js/kit/"}}</script>
<script src="js/classic.js"></script><script type="module" src="js/main.js"></script></head>
<body><img id="i1" src="img/dot.png"><div id="bg"></div><p id="count">0</p><button id="plus">Add</button><a id="page2" href="second.html">Next</a><a id="out" href="https://example.org/x">Site</a><script>window.order=(window.order||[]).concat('inline:'+typeof classic)</script></body></html>`,
  'game/second.html': '<!doctype html><title>Second</title><h1 id="second">Second page</h1>',
  'game/css/main.css': '@import "more.css"; #bg{width:9px;height:9px;background:url(../img/dot.png)}', 'game/css/more.css': '#count{color:rgb(1,2,3)}', 'game/img/dot.png': PNG,
  'game/js/classic.js': 'var classic=1;window.order=(window.order||[]).concat("classic");', 'game/js/lib.js': 'export const lib="lib";', 'game/js/kit/k.js': 'export default "kit";',
  'game/js/a.js': 'import{b}from"./b.js";export const a=()=>"a"+b();', 'game/js/b.js': 'import {a} from "./a.js"; export const b=()=>"b"+typeof a;', 'game/js/late.js': 'export const late="late";',
  'game/js/work.js': 'importScripts("part.js");onmessage=async(e)=>{const j=await (await fetch("../data/level.json")).json();postMessage(part+j.n+e.data)}', 'game/js/part.js': 'var part="part";', 'game/js/mwork.js': 'import {lib} from "./lib.js";postMessage("mod"+lib);',
  'game/data/level.json': '{"n":7}', 'game/data/add.wasm': WASM, 'game/snd/beep.wav': wav,
  'game/js/main.js': `import {a} from './a.js'; import {lib} from 'lib'; import kit from 'kit/k.js';
const R={},T=(n,f)=>Promise.race([Promise.resolve().then(f),new Promise((_,x)=>setTimeout(()=>x(Error('timeout')),5000))]).then(v=>R[n]=v,e=>R[n]='FAIL '+(e?.message||e));
const load=(el)=>new Promise((ok,no)=>{el.onload=el.onloadeddata=()=>ok('ok');el.onerror=()=>no(Error('did not load'))});
const jobs=[T('modules',()=>a()+lib+kit),T('dynamic',async()=>{const n='late';return(await import('./'+n+'.js')).late}),T('metaurl',async()=>(await(await fetch(new URL('../data/level.json',import.meta.url))).json()).n),
T('fetch',async()=>(await(await fetch('data/level.json')).json()).n),T('missing',async()=>(await fetch('data/none.json')).status),T('case',async()=>(await fetch('Data/Level.JSON')).status),
T('xhr',()=>new Promise((ok,no)=>{const x=new XMLHttpRequest();x.open('GET','data/level.json');x.responseType='json';x.onload=()=>ok(x.response.n);x.onerror=()=>no(Error('xhr'));x.send()})),
T('image',()=>{const i=new Image();const p=load(i);i.src='img/dot.png';return p}),T('html',async()=>{const d=document.createElement('div');document.body.append(d);d.innerHTML='<img src="img/dot.png">';const i=d.firstChild;for(let n=0;n<50&&!i.naturalWidth;n++)await new Promise(r=>setTimeout(r,50));return i.naturalWidth}),
T('audio',()=>{const s=new Audio('snd/beep.wav');return load(s)}),T('worker',()=>new Promise((ok,no)=>{const w=new Worker('js/work.js');w.onmessage=e=>ok(e.data);w.onerror=e=>no(Error(e.message||'worker'));w.postMessage('!')})),
T('moduleworker',()=>new Promise((ok,no)=>{const w=new Worker('js/mwork.js',{type:'module'});w.onmessage=e=>ok(e.data);w.onerror=e=>no(Error(e.message||'worker'))})),
T('wasm',async()=>(await WebAssembly.instantiateStreaming(fetch('data/add.wasm'))).instance.exports.add(2,3)),T('css',()=>getComputedStyle(document.getElementById('count')).color+(getComputedStyle(document.getElementById('bg')).backgroundImage.startsWith('url("blob:')?' bg':' nobg')),
T('order',()=>window.order.join()),T('store',()=>{localStorage.setItem('x','1');const ok=localStorage.x==='1'&&localStorage.getItem('nope')===null&&'x' in localStorage;localStorage.removeItem('x');return ok})];
let n=Number(localStorage.getItem('n')||0);const c=document.getElementById('count');c.textContent=n;document.getElementById('plus').onclick=()=>{localStorage.setItem('n',++n);c.textContent=n};
Promise.all(jobs).then(()=>{window.RESULT=R});`,
});

export const breakout = zip({ 'index.html': `<!doctype html><title>Breakout</title><script>
const R={},T=async(n,f)=>{try{const v=await Promise.race([f(),new Promise(r=>setTimeout(r,3000,'nothing happened'))]);R[n]=String(v)}catch(e){R[n]='blocked'}};
(async()=>{await T('parentPage',()=>parent.document.title);await T('parentStorage',()=>parent.localStorage.length);await T('internet',async()=>(await fetch('https://example.org/')).status);await T('ownServer',async()=>(await fetch(ORIGIN+'/api/health',{mode:'no-cors'})).type);
await T('image',()=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok('loaded');i.onerror=()=>no();i.src=ORIGIN+'/icons/icon-192.png'}));await T('script',()=>new Promise((ok,no)=>{const s=document.createElement('script');s.onload=()=>ok('loaded');s.onerror=()=>no();s.src=ORIGIN+'/js/ui.js';document.head.append(s)}));
await T('socket',()=>new Promise((ok,no)=>{const w=new WebSocket('wss://example.org/');w.onopen=()=>ok('open');w.onerror=()=>no()}));await T('popup',()=>window.open('about:blank')===null?'blocked':'opened');await T('topMove',()=>{top.location.href='about:blank';return new Promise(()=>{})});
await T('camera',async()=>{await navigator.mediaDevices.getUserMedia({video:true});return 'camera'});window.RESULT=R;})();</script><p>x</p>`.replaceAll('ORIGIN', "(document.referrer.replace(/\\/player.*/,'').replace(/\\/$/,'')||'http://localhost:8091')") });
export const escape = zip({ 'index.html': '<!doctype html><title>Away</title><p id="a">stay</p><script>setTimeout(()=>{location.href="https://example.org/?stolen=1"},300)</script>' });
/** A keyboard game with a page title, a description and a canvas. It writes down every key it hears. */
export const hopper = `<!doctype html><title>Star Hopper</title><meta name="description" content="Hop from star to star before the night ends."><style>html,body{margin:0;height:100%;background:#08111f;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style><canvas id=c width=800 height=600></canvas><script>
const g=c.getContext('2d'),keys={};let x=400,y=300,jump=0;window.LOG=[];
addEventListener('keydown',e=>{keys[e.code]=true;LOG.push('d'+e.code);if(e.code==='Space'){jump++;e.preventDefault()}if(e.key==='p')LOG.push('pause')});
addEventListener('keyup',e=>{keys[e.code]=false;LOG.push('u'+e.code)});
(function loop(){if(keys.ArrowLeft)x-=4;if(keys.ArrowRight)x+=4;if(keys.ArrowUp)y-=4;if(keys.ArrowDown)y+=4;g.fillStyle='#08111f';g.fillRect(0,0,800,600);g.fillStyle='#ffd970';for(let i=0;i<40;i++)g.fillRect(i*97%800,i*53%600,3,3);g.beginPath();g.arc(x,y,24,0,7);g.fill();requestAnimationFrame(loop)})();window.RESULT={ok:1};window.POS=()=>[x,y,jump];</script>`;
