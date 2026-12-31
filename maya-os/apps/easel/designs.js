/* Ready-made designs (same @@ format Claude answers in), palettes, font pairs and pieces. */
const STARTERS = [
{ kind: 'phone', text: String.raw`@@name Tidewater
@@token --bg: #f3fbfa
@@token --surface: #ffffff
@@token --ink: #06363d
@@token --muted: #4d7378
@@token --accent: #ff6b4a
@@token --on-accent: #3a0d00
@@token --line: #cfe5e3
@@token --deep: #0b7d86
@@token --radius: 20px
@@token --space: 8px
@@token --text: 16px
@@token --font-head: 'Unbounded', sans-serif
@@token --font-body: 'Figtree', sans-serif
@@css
.sea{position:relative;height:430px;background:linear-gradient(#bfeae6,#8fd8d6);background:linear-gradient(color-mix(in srgb,var(--deep) 24%,var(--bg)),color-mix(in srgb,var(--deep) 42%,var(--bg)));color:var(--ink);padding:64px calc(var(--space)*3) 0;overflow:hidden}
.sea svg{position:absolute;left:0;bottom:0;width:100%;height:260px}
.sea .w1{fill:color-mix(in srgb,var(--deep) 60%,var(--bg))}.sea .w2{fill:color-mix(in srgb,var(--deep) 82%,var(--bg))}.sea .w3{fill:var(--deep)}
.sea p{position:relative;z-index:1}
.place{font-size:1rem;font-weight:600}
.temp{font-family:var(--font-head);font-size:5.4rem;font-weight:600;letter-spacing:-.05em;line-height:1;margin-top:8px}
.feel{font-size:1.1rem;max-width:15ch;line-height:1.3;margin-top:6px}
.next{position:absolute;left:calc(var(--space)*3);right:calc(var(--space)*3);bottom:calc(var(--space)*3);color:#fff;display:flex;justify-content:space-between;align-items:end}
.next b{display:block;font-family:var(--font-head);font-size:1.5rem;font-weight:500}
.body{padding:calc(var(--space)*3) calc(var(--space)*3) 110px}
.row{display:flex;justify-content:space-between;align-items:center;gap:var(--space)}
.h{font-size:1.15rem;font-weight:500}
.times{display:grid;gap:var(--space);margin-top:calc(var(--space)*2)}
.time{background:var(--surface);border-radius:var(--radius);padding:calc(var(--space)*2);display:flex;align-items:center;gap:calc(var(--space)*2)}
.time b{font-size:1.1rem;flex:1}.time span{color:var(--muted)}
.join{background:var(--deep);color:#fff;border-radius:var(--radius);padding:10px 16px;font-weight:600}
.join.in{background:var(--accent);color:var(--on-accent)}
.tabs{position:fixed;left:0;right:0;bottom:0;display:flex;background:var(--surface);border-top:1px solid var(--line);padding:10px 24px 26px}
.tab{flex:1;padding:10px;font-weight:600;color:var(--muted)}.tab.on{color:var(--ink)}
.top{padding:72px calc(var(--space)*3) calc(var(--space)*3);background:var(--deep);color:#fff}
.top h1{font-size:2rem;font-weight:500}
.big{font-size:1rem;margin-top:8px;opacity:.9}
.bars{display:flex;align-items:end;gap:10px;height:150px;margin:calc(var(--space)*3) 0}
.bars i{flex:1;background:var(--deep);border-radius:8px 8px 3px 3px}.bars i.hot{background:var(--accent)}
.log{border-top:1px solid var(--line);padding:calc(var(--space)*2) 0}.log span{color:var(--muted)}
@@screen Today
<header class="sea">
<svg viewBox="0 0 390 260" preserveAspectRatio="none" aria-hidden="true"><path d="M0 50c60-40 120-40 190-8s140 26 200-10v228H0z" class="w1" fill="#4dbdbe"/><path d="M0 100c70-34 130-20 200 4s130 22 190-14v170H0z" class="w2" fill="#1c9aa1"/><path d="M0 158c60-28 130-24 200 0s130 16 190-8v110H0z" class="w3" fill="#0b7d86"/></svg>
<p class="place">Harbour Pool</p>
<p class="temp">17°</p>
<p class="feel">Calm and clear. A good day for a long one.</p>
<div class="next"><div><span>High tide</span><b>11:42</b></div><div><span>Low tide</span><b>17:55</b></div></div>
</header>
<section class="body">
<div class="row"><h2 class="h">Swims today</h2><p id="count">1 joined</p></div>
<ul class="times">
<li class="time"><b>07:00</b><span>6 going</span><button class="join">Join</button></li>
<li class="time"><b>12:15</b><span>11 going</span><button class="join in">Going</button></li>
<li class="time"><b>18:30</b><span>4 going</span><button class="join">Join</button></li>
</ul>
</section>
<nav class="tabs"><button class="tab on" data-go="Today">Today</button><button class="tab" data-go="My swims">My swims</button></nav>
@@screen My swims
<header class="top"><h1>My swims</h1><p class="big">9 this month, 6.4 km in all</p></header>
<section class="body">
<div class="bars"><i style="height:35%"></i><i style="height:60%"></i><i style="height:48%"></i><i class="hot" style="height:100%"></i><i style="height:72%"></i><i style="height:55%"></i></div>
<div class="log row"><div><h2 class="h">Harbour Pool</h2><span>Yesterday, 42 min</span></div><b>1.2 km</b></div>
<div class="log row"><div><h2 class="h">North Steps</h2><span>Sunday, 25 min</span></div><b>700 m</b></div>
<div class="log row"><div><h2 class="h">Harbour Pool</h2><span>Friday, 31 min</span></div><b>900 m</b></div>
</section>
<nav class="tabs"><button class="tab" data-go="Today">Today</button><button class="tab on" data-go="My swims">My swims</button></nav>
@@js
const n=()=>{document.getElementById('count').textContent=document.querySelectorAll('.join.in').length+' joined'};
document.querySelectorAll('.join').forEach(b=>b.addEventListener('click',()=>{const on=b.classList.toggle('in');b.textContent=on?'Going':'Join';n()}));
@@end` },
{ kind: 'website', text: String.raw`@@name Nattlinjen
@@token --bg: #f6e9ea
@@token --surface: #ffffff
@@token --ink: #241539
@@token --muted: #675878
@@token --accent: #e0475b
@@token --on-accent: #ffffff
@@token --line: #dcc8d2
@@token --night: #2a1a4a
@@token --radius: 10px
@@token --space: 8px
@@token --text: 17px
@@token --font-head: 'Fraunces', serif
@@token --font-body: 'Albert Sans', sans-serif
@@css
.hero{position:relative;background:linear-gradient(#2a1a4a,#7b3c78 62%,#f08a86);color:#fff;min-height:700px;overflow:hidden}
.bar{position:relative;z-index:1;display:flex;align-items:center;gap:calc(var(--space)*4);padding:calc(var(--space)*3) 5vw}
.logo{font-family:var(--font-head);font-size:1.5rem;font-weight:600;margin-right:auto}
.bar a{text-decoration:none}
.btn{display:inline-block;background:var(--accent);color:var(--on-accent);border-radius:var(--radius);padding:14px 24px;font-weight:600}
.lead{position:relative;z-index:1;padding:calc(var(--space)*6) 5vw}
.lead h1{font-size:clamp(2.6rem,6.4vw,5.4rem);font-weight:500;letter-spacing:-.03em;max-width:12ch;line-height:1}
.lead p{font-size:1.2rem;max-width:36ch;margin:calc(var(--space)*3) 0}
.scene{position:absolute;left:0;bottom:0;width:100%;height:360px;object-fit:cover}
.routes{padding:calc(var(--space)*10) 5vw}
.routes h2,.cabins h2{font-size:clamp(1.9rem,3.6vw,3rem);font-weight:500;letter-spacing:-.02em;margin-bottom:calc(var(--space)*4)}
.route{display:grid;grid-template-columns:1.4fr 1fr 1fr auto;gap:calc(var(--space)*2);align-items:center;border-top:1px solid var(--line);padding:calc(var(--space)*3) 0}
.route b{font-family:var(--font-head);font-size:1.5rem;font-weight:500}.route span{color:var(--muted)}
.cabins{background:var(--night);color:#fff;padding:calc(var(--space)*10) 5vw}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(var(--space)*3)}
.cabin{background:#ffffff14;border-radius:var(--radius);overflow:hidden}
.cabin svg{width:100%;height:auto}.cabin div{padding:calc(var(--space)*3)}.cabin h3{font-size:1.4rem;font-weight:500}.cabin p{margin-top:8px;opacity:.85}
.foot{padding:calc(var(--space)*5) 5vw;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;color:var(--muted)}
@media(max-width:760px){.bar a{display:none}.grid{grid-template-columns:1fr}.route{grid-template-columns:1fr auto}.hero{min-height:640px}.scene{height:240px}}
@@screen Home
<header class="hero">
<svg class="scene" viewBox="0 0 1280 360" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><circle cx="980" cy="110" r="58" fill="#ffd9b8"/><path d="M0 230 190 90l150 110L520 60l230 160 170-90 360 130v100H0z" fill="#6a3570"/><path d="M0 280 260 190l220 80 260-100 240 90 300-60v160H0z" fill="#43235f"/><path d="M0 308h1280v52H0z" fill="#1d1136"/><g fill="#e0475b"><rect x="300" y="250" width="190" height="52" rx="8"/><rect x="498" y="250" width="190" height="52" rx="8"/><path d="M696 250h130c40 0 66 28 74 52H696z"/></g><g fill="#ffe3b0"><path d="M318 262h34v18h-34zM364 262h34v18h-34zM410 262h34v18h-34zM516 262h34v18h-34zM562 262h34v18h-34zM608 262h34v18h-34zM714 262h34v18h-34zM760 262h34v18h-34zM812 262h24c14 2 24 8 32 18h-56z"/></g></svg>
<nav class="bar"><span class="logo">Nattlinjen</span><a href="#routes">Routes</a><a href="#cabins">Cabins</a><button class="btn" data-go="Book">Book a berth</button></nav>
<div class="lead"><h1>Fall asleep here, wake up there</h1><p>Sleeper trains across the north, with real beds and a window of your own.</p><button class="btn" data-go="Book">See tonight's trains</button></div>
</header>
<section class="routes" id="routes"><h2>Tonight's departures</h2>
<div class="route"><b>Oslo to Hamburg</b><span>Leaves 20:10</span><span>Arrives 08:25</span><button class="btn" data-go="Book">From €79</button></div>
<div class="route"><b>Stockholm to Narvik</b><span>Leaves 18:05</span><span>Arrives 12:40</span><button class="btn" data-go="Book">From €64</button></div>
<div class="route"><b>Copenhagen to Vienna</b><span>Leaves 19:30</span><span>Arrives 09:15</span><button class="btn" data-go="Book">From €92</button></div>
</section>
<section class="cabins" id="cabins"><h2>Three ways to sleep</h2><div class="grid">
<article class="cabin"><svg viewBox="0 0 300 160" aria-hidden="true"><path fill="#f08a86" d="M0 0h300v160H0z"/><path fill="#2a1a4a" d="M30 92h240v44H30z"/><rect x="42" y="74" width="70" height="28" rx="9" fill="#fff"/><path fill="#ffd9b8" d="M120 84h150v24H120z"/></svg><div><h3>Berth</h3><p>One of four, with a curtain and a reading light.</p></div></article>
<article class="cabin"><svg viewBox="0 0 300 160" aria-hidden="true"><path fill="#8fb7d9" d="M0 0h300v160H0z"/><path fill="#2a1a4a" d="M40 42h220v26H40zM40 112h220v26H40z"/><path fill="#fff" d="M50 28h50v18H50zM50 98h50v18H50z"/><path fill="#e0475b" d="M106 34h150v14H106zM106 104h150v14H106z"/></svg><div><h3>Twin</h3><p>Two beds, a washbasin and a door that locks.</p></div></article>
<article class="cabin"><svg viewBox="0 0 300 160" aria-hidden="true"><path fill="#ffd9b8" d="M0 0h300v160H0z"/><rect x="170" y="18" width="100" height="66" rx="12" fill="#43235f"/><circle cx="240" cy="42" r="10" fill="#ffe3b0"/><path fill="#2a1a4a" d="M26 98h200v40H26z"/><rect x="36" y="78" width="66" height="28" rx="9" fill="#fff"/><path fill="#7b3c78" d="M110 88h116v24H110z"/></svg><div><h3>Suite</h3><p>A double bed, a shower and breakfast at your table.</p></div></article>
</div></section>
<footer class="foot"><span>Nattlinjen</span><span>Night trains, all year</span></footer>
@@screen Book
<section class="routes"><button data-go="Home">Back</button><h2 style="margin-top:24px">Oslo to Hamburg</h2>
<div class="route pick"><b>Berth</b><span>4 share</span><span>€79</span><button class="btn">Choose</button></div>
<div class="route pick"><b>Twin</b><span>2 share</span><span>€138</span><button class="btn">Choose</button></div>
<div class="route pick"><b>Suite</b><span>Private</span><span>€245</span><button class="btn">Choose</button></div>
<p id="chosen" style="margin-top:32px;font-size:1.3rem">Pick a cabin to hold it for ten minutes.</p></section>
@@js
document.querySelectorAll('.pick .btn').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('.pick .btn').forEach(x=>x.textContent='Choose');b.textContent='Held';document.getElementById('chosen').textContent=b.closest('.pick').querySelector('b').textContent+' is held for you.'}));
@@end` },
{ kind: 'webapp', text: String.raw`@@name Morning bake
@@token --bg: #ffffff
@@token --surface: #fff3d6
@@token --ink: #2b1a10
@@token --muted: #7a6353
@@token --accent: #d8361e
@@token --on-accent: #ffffff
@@token --line: #ecdcc0
@@token --butter: #ffc93c
@@token --radius: 14px
@@token --space: 8px
@@token --text: 16px
@@token --font-head: 'Gabarito', sans-serif
@@token --font-body: 'Gabarito', sans-serif
@@css
.app{display:grid;grid-template-columns:210px minmax(0,1fr);min-height:100vh}
.side{background:var(--accent);color:var(--on-accent);padding:calc(var(--space)*3)}
.brand{font-family:var(--font-head);font-size:1.7rem;font-weight:700;line-height:1;margin-bottom:calc(var(--space)*5)}
.link{display:block;width:100%;text-align:left;padding:12px 14px;border-radius:var(--radius);font-size:1.05rem;font-weight:500}.link.on{background:#fff;color:var(--accent)}
.main{padding:calc(var(--space)*4)}
.head{display:flex;align-items:end;justify-content:space-between;gap:16px;flex-wrap:wrap}
.head h1{font-size:2.6rem;font-weight:700;letter-spacing:-.02em}.head p{color:var(--muted);font-size:1.1rem}
.new{background:var(--ink);color:var(--bg);border-radius:var(--radius);padding:13px 20px;font-weight:600}
.board{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(var(--space)*2);margin-top:calc(var(--space)*4);align-items:start}
.col{background:var(--surface);border-radius:var(--radius);padding:calc(var(--space)*2);display:grid;gap:calc(var(--space)*1.5)}
.col.bake{background:var(--butter);color:#2b1a10}
.col h2{font-size:1.3rem;font-weight:600}
.order{background:var(--bg);color:var(--ink);border-radius:var(--radius);padding:calc(var(--space)*2)}
.order b{font-size:1.2rem;display:block}.order p{color:var(--muted)}
.order .row{display:flex;justify-content:space-between;align-items:center;margin-top:12px}
.move{background:var(--accent);color:var(--on-accent);border-radius:calc(var(--radius)*.7);padding:8px 14px;font-weight:600}
.done .move{display:none}
@media(max-width:760px){.app{grid-template-columns:1fr}.side{display:flex;align-items:center;gap:8px;padding:14px}.brand{margin:0;flex:1;font-size:1.2rem}.link{width:auto}.main{padding:18px}.board{grid-template-columns:1fr}}
@@screen Orders
<div class="app">
<aside class="side"><p class="brand">Morning bake</p><button class="link on" data-go="Orders">Orders</button><button class="link" data-go="Stock">Stock</button></aside>
<main class="main"><header class="head"><div><h1>Saturday orders</h1><p>Doors open at 7:30</p></div><button class="new" id="add">Add an order</button></header>
<div class="board">
<section class="col" id="c0"><h2>To bake</h2>
<article class="order"><b>12 croissants</b><p>Ines, for the café</p><div class="row"><span>7:30</span><button class="move">Start</button></div></article>
<article class="order"><b>2 rye loaves</b><p>Marek, sliced thin</p><div class="row"><span>8:00</span><button class="move">Start</button></div></article></section>
<section class="col bake" id="c1"><h2>In the oven</h2>
<article class="order"><b>6 cardamom buns</b><p>Tove, one without sugar</p><div class="row"><span>7:45</span><button class="move">Done</button></div></article></section>
<section class="col done" id="c2"><h2>Ready</h2>
<article class="order"><b>1 birthday cake</b><p>Omar, “Happy 40th”</p><div class="row"><span>7:15</span><button class="move">Done</button></div></article></section>
</div></main></div>
@@screen Stock
<div class="app">
<aside class="side"><p class="brand">Morning bake</p><button class="link" data-go="Orders">Orders</button><button class="link on" data-go="Stock">Stock</button></aside>
<main class="main"><header class="head"><div><h1>Stock</h1><p>Butter runs out on Monday</p></div></header>
<div class="board"><section class="col"><h2>Flour</h2><b style="font-size:3rem;line-height:1">84 kg</b></section><section class="col bake"><h2>Butter</h2><b style="font-size:3rem;line-height:1">9 kg</b></section><section class="col"><h2>Eggs</h2><b style="font-size:3rem;line-height:1">240</b></section></div></main></div>
@@js
document.addEventListener('click',e=>{const m=e.target.closest('.move');if(!m)return;const o=m.closest('.order'),i=+o.parentElement.id.slice(1);document.getElementById('c'+(i+1)).append(o);m.textContent='Done'});
document.getElementById('add').addEventListener('click',()=>{const o=document.querySelector('.order').cloneNode(true);o.querySelector('b').textContent='4 baguettes';o.querySelector('p').textContent='Walk-in';o.querySelector('.move').textContent='Start';document.getElementById('c0').append(o)});
@@end` },
{ kind: 'desktop', text: String.raw`@@name Reel
@@token --bg: #e4e4de
@@token --surface: #f7f7f3
@@token --ink: #1c2423
@@token --muted: #5c6664
@@token --accent: #f0521c
@@token --on-accent: #1f0700
@@token --line: #c6c7bf
@@token --deck: #203331
@@token --trace: #9fd8c4
@@token --radius: 7px
@@token --space: 8px
@@token --text: 14px
@@token --font-head: 'Familjen Grotesk', sans-serif
@@token --font-body: 'Familjen Grotesk', sans-serif
@@css
.win{height:100vh;display:grid;grid-template:auto auto minmax(0,1fr) auto/230px minmax(0,1fr) 210px;grid-template-areas:"m m m" "t t t" "l w i" "s s s"}
.menus{grid-area:m;display:flex;gap:2px;padding:4px 8px;background:var(--surface);border-bottom:1px solid var(--line)}
.menu{position:relative}.menu>button{padding:4px 10px;border-radius:5px}.menu.open>button,.menu>button:hover{background:var(--bg)}
.drop{display:none;position:absolute;left:0;top:30px;z-index:5;min-width:200px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:5px;box-shadow:0 8px 20px rgba(0,0,0,.18)}.menu.open .drop{display:block}
.drop button{display:flex;justify-content:space-between;width:100%;padding:6px 10px;border-radius:5px;text-align:left}.drop button:hover{background:var(--accent);color:var(--on-accent)}
.tools{grid-area:t;display:flex;align-items:center;gap:var(--space);padding:var(--space) calc(var(--space)*1.5);border-bottom:1px solid var(--line)}
.tool{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:6px 13px;font-weight:500}
.tool.rec{background:var(--accent);border-color:var(--accent);color:var(--on-accent);font-weight:700}
.clock{font-family:var(--font-head);font-size:1.7rem;font-weight:600;font-variant-numeric:tabular-nums;margin-left:auto;line-height:1}
.list{grid-area:l;overflow:auto;background:var(--surface);border-right:1px solid var(--line);padding:var(--space)}
.list h2{font-size:1rem;padding:6px 8px}
.item{display:block;width:100%;text-align:left;padding:var(--space) 10px;border-radius:var(--radius)}.item b{display:block}.item span{color:var(--muted)}
.item.on{background:var(--deck);color:#fff}.item.on span{color:var(--trace)}
.work{grid-area:w;overflow:auto;background:var(--deck);color:#fff;padding:calc(var(--space)*2.5);display:flex;flex-direction:column}
.work h1{font-size:1.9rem;font-weight:600}.work p{color:var(--trace)}
.wave{width:100%;flex:1;min-height:150px;margin:calc(var(--space)*2) 0;fill:var(--trace)}
.marks{display:flex;justify-content:space-between;color:var(--trace)}
.side{grid-area:i;overflow:auto;padding:calc(var(--space)*1.5);border-left:1px solid var(--line);display:grid;gap:calc(var(--space)*1.75);align-content:start}
.side h2{font-size:1rem}.side label{display:grid;gap:4px;color:var(--muted)}.side input{width:100%;accent-color:var(--accent)}
.side input[type=text]{border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);padding:6px 9px;color:var(--ink)}
.status{grid-area:s;display:flex;justify-content:space-between;padding:5px 12px;border-top:1px solid var(--line);color:var(--muted)}
.prefs{max-width:520px;margin:0 auto;padding:calc(var(--space)*4)}.prefs h1{font-size:1.9rem;margin-bottom:calc(var(--space)*2)}
.pref{display:flex;justify-content:space-between;align-items:center;gap:16px;border-top:1px solid var(--line);padding:calc(var(--space)*1.75) 0}.pref span{color:var(--muted)}.pref input{width:18px;height:18px;accent-color:var(--accent)}
@media(max-width:900px){.win{grid-template-columns:180px minmax(0,1fr) 0}.side{display:none}}
@@screen Recorder
<div class="win">
<nav class="menus"><div class="menu"><button>File</button><div class="drop"><button data-do="rec">New recording<span>R</span></button><button data-go="Settings">Settings</button></div></div><div class="menu"><button>Edit</button><div class="drop"><button data-do="dup">Duplicate</button><button data-do="del">Remove from list</button></div></div><div class="menu"><button>Playback</button><div class="drop"><button data-do="play">Play or pause<span>Space</span></button><button data-do="start">Back to start</button></div></div></nav>
<div class="tools"><button class="tool rec" data-do="rec">Record</button><button class="tool" id="play" data-do="play">Play</button><button class="tool" data-do="start">Back to start</button><span class="clock" id="clock">00:42.0</span></div>
<aside class="list" id="list"><h2>Recordings</h2><button class="item on"><b>Rain on the tin roof</b><span>3:12, this morning</span></button><button class="item"><b>Market, early</b><span>8:47, yesterday</span></button><button class="item"><b>Grandmother's song</b><span>2:05, Sunday</span></button><button class="item"><b>Ferry engine</b><span>5:30, Saturday</span></button></aside>
<main class="work"><h1 id="title">Rain on the tin roof</h1><p id="meta">3:12, this morning</p>
<svg class="wave" viewBox="0 0 720 240" preserveAspectRatio="none" aria-hidden="true">WAVE<path id="head" d="M158 0h3v240h-3z" fill="#f0521c"/></svg>
<div class="marks"><span>0:00</span><span>0:48</span><span>1:36</span><span>2:24</span><span>3:12</span></div></main>
<aside class="side"><h2>Sound</h2><label>Volume<input type="range" value="72"></label><label>Bass<input type="range" value="40"></label><label>Treble<input type="range" value="55"></label><label>Note<input type="text" value="Best part after 2:10"></label><button class="tool">Trim the silence</button></aside>
<footer class="status"><span id="count">4 recordings</span><span>Built-in microphone</span></footer>
</div>
@@screen Settings
<div class="prefs"><button class="tool" data-go="Recorder">Back</button><h1 style="margin-top:20px">Settings</h1>
<label class="pref"><b>Split where it goes quiet</b><input type="checkbox" checked></label>
<label class="pref"><b>Keep recording in the background</b><input type="checkbox" checked></label>
<label class="pref"><b>Play a click when recording starts</b><input type="checkbox"></label>
<div class="pref"><b>Save to</b><span>Music, Reel</span></div></div>
@@js
const $=i=>document.getElementById(i),list=$('list');let t=42,on=false,rec=false,timer;
const show=()=>{$('clock').textContent=String(Math.floor(t/60)).padStart(2,'0')+':'+(t%60).toFixed(1).padStart(4,'0');$('head').setAttribute('transform','translate('+((t/192)*720-158)+' 0)');$('play').textContent=on?'Pause':'Play';document.querySelector('.rec').textContent=rec?'Stop':'Record'};
const count=()=>{const n=list.querySelectorAll('.item').length;$('count').textContent=n+(n===1?' recording':' recordings')};
const pick=b=>{list.querySelectorAll('.item').forEach(x=>x.classList.toggle('on',x===b));if(b){$('title').textContent=b.querySelector('b').textContent;$('meta').textContent=b.querySelector('span').textContent}t=0;show()};
const cur=()=>list.querySelector('.item.on');
const add=(name,sub,after)=>{const b=document.createElement('button');b.className='item';b.innerHTML='<b></b><span></span>';b.querySelector('b').textContent=name;b.querySelector('span').textContent=sub;after?after.after(b):list.querySelector('h2').after(b);pick(b);count()};
const run=()=>{clearInterval(timer);if(on||rec)timer=setInterval(()=>{t+=.1;if(t>=192){t=0;on=false;run()}show()},100);show()};
const act={play(){on=!on;run()},start(){t=0;show()},rec(){rec=!rec;on=false;if(rec)add('New recording','Recording now');else cur()&&(cur().querySelector('span').textContent='Just now',$('meta').textContent='Just now');run()},dup(){const c=cur();if(c)add(c.querySelector('b').textContent+' copy',c.querySelector('span').textContent,c)},del(){const c=cur();if(!c)return;const n=c.nextElementSibling||(c.previousElementSibling.matches('.item')?c.previousElementSibling:null);c.remove();pick(n);count()}};
document.addEventListener('click',e=>{const m=e.target.closest('.menu'),d=e.target.closest('[data-do]'),i=e.target.closest('.item');document.querySelectorAll('.menu').forEach(x=>x.classList.toggle('open',x===m&&!e.target.closest('.drop')&&!x.classList.contains('open')));if(d)act[d.dataset.do]();if(i)pick(i)});
document.addEventListener('keydown',e=>{if(/INPUT/.test(e.target.tagName))return;if(e.key===' '){e.preventDefault();act.play()}if(e.key==='r'&&!e.metaKey&&!e.ctrlKey)act.rec()});
show();
@@end`.replace('WAVE', '<path d="' + Array.from({ length: 144 }, (_, i) => { const h = Math.round(14 + 95 * Math.abs(Math.sin(i * .19) * Math.cos(i * .047)) + 26 * Math.abs(Math.sin(i * 2.3))); return 'M' + i * 5 + ' ' + (120 - h * .85 | 0) + 'h3v' + (h * 1.7 | 0) + 'h-3z' }).join('') + '"/>') }
];

/* bg, surface, ink, muted, accent, on-accent, line */
const PALETTES = [
['Paper','#ffffff','#f1f1ef','#161616','#6b6b68','#161616','#ffffff','#dededb'],
['Lagoon','#f3fbfa','#ffffff','#06363d','#4d7378','#ff6b4a','#3a0d00','#cfe5e3'],
['Bakery','#fff8e8','#ffeab8','#2b1a10','#7a6353','#d8361e','#ffffff','#ecdcc0'],
['Dusk','#2a1a4a','#3b2963','#fff1ec','#c3b1d6','#ff8d83','#2a0d1c','#543f7f'],
['Moss','#eef2df','#ffffff','#1e2a12','#5d6a4c','#3d6b1f','#ffffff','#d3dabd'],
['Rose','#ffe9ee','#ffffff','#4a0c24','#8a5064','#e0005e','#ffffff','#f5c8d4'],
['Signal','#ffdc2e','#fff0a0','#111111','#5a5010','#111111','#ffdc2e','#e0bd10'],
['Harbour','#e4edf7','#ffffff','#0c2340','#4f6580','#0a57d0','#ffffff','#c5d5e8'],
['Coal','#141414','#232323','#f5f5f2','#a0a09b','#c8f04a','#161d00','#363636'],
['Clay','#e9d3c4','#f6e8de','#3a1a10','#7d5546','#a8391b','#ffffff','#d5b8a5']
];
const PAIRS = [['Fraunces','Albert Sans'],['Unbounded','Figtree'],['Gabarito','Gabarito'],['Young Serif','Karla'],['Syne','Onest'],['Familjen Grotesk','Familjen Grotesk'],['Playfair Display','Lato'],['Space Grotesk','Work Sans'],['Rubik','Rubik'],['Newsreader','Public Sans']];
const FONTS = [...new Set(PAIRS.flat().concat(['Inter','DM Sans','Caveat','Lobster','JetBrains Mono','Cormorant Garamond','Archivo Black','Quicksand','Nunito']))].sort();

const S = 'calc(var(--space)*2)';
const PIECES = {
'Heading': '<h2 style="font-size:2rem">A clear heading</h2>',
'Text': '<p>Say something useful here, in a sentence or two.</p>',
'Button': '<button style="background:var(--accent);color:var(--on-accent);border-radius:var(--radius);padding:14px 22px;font-weight:600">Continue</button>',
'Quiet button': '<button style="border:1.5px solid var(--line);border-radius:var(--radius);padding:13px 21px;font-weight:600">Not now</button>',
'Card': `<article style="background:var(--surface);border-radius:var(--radius);padding:calc(var(--space)*3)"><h3 style="font-size:1.25rem">Card title</h3><p style="color:var(--muted);margin-top:6px">A short line that explains it.</p></article>`,
'Three cards': `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:${S}">${['First','Second','Third'].map(x => `<article style="background:var(--surface);border-radius:var(--radius);padding:calc(var(--space)*3)"><h3 style="font-size:1.25rem">${x}</h3><p style="color:var(--muted);margin-top:6px">A short line that explains it.</p></article>`).join('')}</div>`,
'List': `<ul style="background:var(--surface);border-radius:var(--radius);padding:0 ${S}">${['One','Two','Three'].map((x, i) => `<li style="display:flex;justify-content:space-between;padding:${S} 0;${i ? 'border-top:1px solid var(--line)' : ''}"><b>Item ${x.toLowerCase()}</b><span style="color:var(--muted)">Detail</span></li>`).join('')}</ul>`,
'Text field': `<label style="display:block"><span style="display:block;font-weight:600;margin-bottom:6px">Your name</span><input placeholder="Type here" style="width:100%;padding:13px 15px;border:1.5px solid var(--line);border-radius:var(--radius);background:var(--surface)"></label>`,
'Row': `<div style="display:flex;gap:${S};align-items:center"><p>Left</p><p>Right</p></div>`,
'Divider': `<hr style="border:0;border-top:1px solid var(--line);margin:${S} 0">`,
'Section': `<section style="padding:calc(var(--space)*8) 5vw;background:var(--surface)"><h2 style="font-size:2.2rem">A new section</h2><p style="margin-top:12px;max-width:50ch">What this part is about.</p></section>`,
'Tab bar': `<nav style="position:sticky;bottom:0;display:flex;background:var(--surface);border-top:1px solid var(--line);padding:10px 10px 24px">${['Home','Search','You'].map((x, i) => `<button style="flex:1;padding:10px;font-weight:600;color:var(--${i ? 'muted' : 'accent'})">${x}</button>`).join('')}</nav>`
};
