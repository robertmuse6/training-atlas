import React,{useEffect,useMemo,useState}from'react';
import{createRoot}from'react-dom/client';
import{BarChart,Bar,LineChart,Line,ComposedChart,XAxis,YAxis,CartesianGrid,Tooltip,ResponsiveContainer,Cell,ReferenceLine}from'recharts';
import{Upload,Info,ChevronRight}from'lucide-react';
import './style.css';

type Entry={date:string;type:string;sleep:number|null;energy:number|null;soreness:number|null;workout:string;minutes:number|null;distance:number|null;incline:number|null;item?:string;level?:number|null;day_level?:number|null;notes?:string;protein_hit?:number|boolean|null;fruits_count?:number|boolean|null;greens_breakfast?:number|boolean|null;greens_lunch?:number|boolean|null;greens_dinner?:number|boolean|null;rice_lunch_g?:number|boolean|null;rice_dinner_g?:number|boolean|null;rice_lunch_met?:number|boolean|null;rice_dinner_met?:number|boolean|null;weight_kg?:number|null;green_day?:boolean|null;workout_type?:string|null;workout_type_normalized?:string|null};
type Goal={weight_start_kg?:number|null;weight_goal_kg?:number|null;deadline?:string|null;days_left?:number|null;workout_targets?:Record<string,number>|null};
type Tone='green'|'orange'|'red'|'none';
type Nut={protein:number|null;fruits:number|null;gb:number|null;gl:number|null;gd:number|null;rl:number|null;rd:number|null;rlm:number|null;rdm:number|null;greenDay:boolean|null};

const TONE_COLOR:{[k in Tone]:string}={green:'#4f9e78',orange:'#e39a3c',red:'#d4564c',none:'#dde5de'};
const TREND='#a7c2b1';

const byDate=(a:string,b:string)=>a.localeCompare(b);
const fmtDate=(s:string)=>new Date(s+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'});
const addDays=(s:string,n:number)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
const windowDates=(end:string,n:number)=>Array.from({length:n},(_,i)=>addDays(end,-(n-1-i)));
const diffDays=(a:string,b:string)=>Math.round((new Date(b+'T12:00:00').getTime()-new Date(a+'T12:00:00').getTime())/86400000);
const kg=(v:number)=>String(Math.round(v*10)/10);
const istToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

// Least-squares fit over reported points only; null everywhere when fewer than two points exist.
function linFit(vals:(number|null)[]):(number|null)[]{
  const pts=vals.map((v,i)=>v==null?null:{x:i,y:v}).filter((p):p is {x:number;y:number}=>p!==null);
  if(pts.length<2)return vals.map(()=>null);
  const n=pts.length,sx=pts.reduce((a,p)=>a+p.x,0),sy=pts.reduce((a,p)=>a+p.y,0),sxx=pts.reduce((a,p)=>a+p.x*p.x,0),sxy=pts.reduce((a,p)=>a+p.x*p.y,0);
  const dn=n*sxx-sx*sx;if(dn===0)return vals.map(()=>null);
  const b=(n*sxy-sx*sy)/dn,a=(sy-b*sx)/n;
  // Only span the stretch that actually has data: no line before the first logged point, none after the last.
  const lo=pts[0].x,hi=pts[pts.length-1].x;
  return vals.map((_,i)=>(i<lo||i>hi)?null:Math.round((a+b*i)*1000)/1000);
}

function readPayload(j:any):{rows:Entry[];goal:Goal|null}{
  if(Array.isArray(j))return{rows:j as Entry[],goal:null};
  if(j&&Array.isArray(j.records))return{rows:j.records as Entry[],goal:(j.goal??null) as Goal|null};
  if(j&&Array.isArray(j.data))return{rows:j.data as Entry[],goal:(j.goal??null) as Goal|null};
  throw Error('Invalid data file');
}

const bitOf=(v:unknown):number|null=>v==null?null:(v===true||v===1||v==='true'?1:v===false||v===0||v==='false'?0:null);
const numOf=(v:unknown):number|null=>v==null?null:(v===true?1:v===false?0:(Number.isFinite(Number(v))?Number(v):null));
const parseNum=(x:string)=>x.trim()===''?null:Number.isFinite(Number(x))?Number(x):null;
function parseCSV(s:string){
  const lines:string[][]=[];let row:string[]=[],cell='',quoted=false;
  for(let i=0;i<s.length;i++){const ch=s[i];
    if(ch==='"'){if(quoted&&s[i+1]==='"'){cell+='"';i++}else quoted=!quoted}
    else if(ch===','&&!quoted){row.push(cell);cell=''}
    else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&s[i+1]==='\n')i++;row.push(cell);if(row.some(Boolean))lines.push(row);row=[];cell=''}
    else cell+=ch}
  row.push(cell);if(row.some(Boolean))lines.push(row);
  const header=lines.shift()?.map(x=>x.trim().replace(/^\uFEFF/,''))||[];
  const required=['date','record_type','sleep_quality_1_10','workout_type','duration_min'];
  if(required.some(k=>!header.includes(k)))throw Error('This is not the ledger Entries CSV. Export its Entries tab and try again.');
  const col=(r:string[],name:string)=>r[header.indexOf(name)]??'';
  return lines.map(r=>({date:col(r,'date').trim(),type:col(r,'record_type').trim(),sleep:parseNum(col(r,'sleep_quality_1_10')),energy:parseNum(col(r,'morning_energy_1_10')),soreness:parseNum(col(r,'soreness_1_10')),workout:col(r,'workout_type').trim(),minutes:parseNum(col(r,'duration_min')),distance:parseNum(col(r,'distance_km')),incline:parseNum(col(r,'incline_pct')),item:col(r,'item').trim()||undefined,level:parseNum(col(r,'level')),day_level:parseNum(col(r,'day_level'))} as Entry)).filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.date));
}

// Junk day level: an explicit daily rating wins; otherwise occasion rows are counted (2+ events = 3).
function dayLevelOf(fs:Entry[]|undefined):number|null{
  if(!fs||!fs.length)return null;
  const occ=fs.filter(f=>f.day_level==null);
  const decl=fs.map(f=>f.day_level).filter((v):v is number=>v!=null);
  const occLevel=occ.length>=2?3:occ.length===1?(occ[0].level??null):null;
  const lv=[...(occLevel!=null?[occLevel]:[]),...decl];
  return lv.length?Math.max(...lv):null;
}
const levelLabel=(l:number|null)=>l===3?'multiple':l===2?'meal':l===1?'snack':'';

const WORKOUT_ROWS=[
  {key:'recovery',label:'Recovery run',effort:'level 1 effort',targetKey:'recovery_run',level:1},
  {key:'speed',label:'Tempo or speed run',effort:'level 3 effort · one slot between them',targetKey:'tempo_run',level:3},
  {key:'long',label:'Long run',effort:'level 3 effort',targetKey:'long_run',level:3},
  {key:'legs',label:'Leg weights',effort:'level 3 effort',targetKey:'weights_legs',level:3},
  {key:'other',label:'Non-leg weights',effort:'level 2 effort',targetKey:'weights_other',level:2},
] as const;

function workoutKey(e:Entry):string|null{
  const raw=(e.workout_type_normalized??e.workout_type??'').toString().toLowerCase().replace(/[\s-]+/g,'_');
  const w=(e.workout??'').toString().toLowerCase();
  const s=`${raw} ${w}`.trim();
  if(!s)return null;
  if(/recovery|easy/.test(s))return'recovery';
  if(/long_run|long run/.test(s))return'long';
  if(/tempo|speed|interval/.test(s))return'speed';
  if(/weights_legs|leg|squat|deadlift|lunge|calf/.test(s))return'legs';
  if(/weights_other|strength|weight|chest|tricep|bicep|back|shoulder|push|pull|core|abs/.test(s))return'other';
  return null;
}

function Dots({items,thin}:{items:{date:string;tone:Tone}[];thin?:boolean}){
  return <div className={`dots${thin?' thin':''}`} aria-hidden="true">{items.map(d=><span key={d.date} className="dot" style={{background:TONE_COLOR[d.tone]}} title={d.date}/>)}</div>;
}

function App(){
  const [rows,setRows]=useState<Entry[]>([]);
  const [goal,setGoal]=useState<Goal|null>(null);
  const [loading,setLoading]=useState(true);
  const [range,setRange]=useState<7|28>(7);
  const [err,setErr]=useState('');
  const [importNote,setImportNote]=useState('');

  useEffect(()=>{
    const base=import.meta.env.BASE_URL;
    fetch(`${base}data.json`,{cache:'no-store'})
      .then(r=>{if(!r.ok)throw Error('Data file unavailable');return r.json()})
      .then((j:any)=>{
        const p=readPayload(j);setRows(p.rows);setGoal(p.goal);setLoading(false);
        // The goal block lives in a sibling file at the repo root, not inside data.json.
        fetch(`${base}meta.json`,{cache:'no-store'}).then(r=>r.ok?r.json():null).then(m=>{
          if(!m||typeof m!=='object')return;
          const gb=(m as any).goal??m;
          if(gb&&typeof gb==='object')setGoal(gb as Goal);
        }).catch(()=>{});
      })
      .catch(()=>{setErr('Could not load the data file.');setLoading(false)});
  },[]);

  const today=istToday();
  const win=useMemo(()=>windowDates(today,range),[today,range]);

  const foodByDate=useMemo(()=>{const m=new Map<string,Entry[]>();rows.filter(r=>r.type==='food').forEach(r=>{const a=m.get(r.date)??[];a.push(r);m.set(r.date,a)});return m},[rows]);
  const sleepByDate=useMemo(()=>{const m=new Map<string,number>();rows.forEach(r=>{if(r.sleep!=null)m.set(r.date,r.sleep)});return m},[rows]);
  const weights=useMemo(()=>rows.filter(r=>r.weight_kg!=null).sort((a,b)=>byDate(a.date,b.date)),[rows]);
  const nutByDate=useMemo(()=>{
    const m=new Map<string,Nut>();
    rows.forEach(r=>{
      const has=r.protein_hit!=null||r.fruits_count!=null||r.greens_breakfast!=null||r.greens_lunch!=null||r.greens_dinner!=null||r.rice_lunch_g!=null||r.rice_dinner_g!=null||r.rice_lunch_met!=null||r.rice_dinner_met!=null||r.green_day!=null;
      if(!has)return;
      const cur=m.get(r.date)??{protein:null,fruits:null,gb:null,gl:null,gd:null,rl:null,rd:null,rlm:null,rdm:null,greenDay:null};
      if(r.protein_hit!=null)cur.protein=bitOf(r.protein_hit);
      if(r.fruits_count!=null)cur.fruits=numOf(r.fruits_count);
      if(r.greens_breakfast!=null)cur.gb=bitOf(r.greens_breakfast);
      if(r.greens_lunch!=null)cur.gl=bitOf(r.greens_lunch);
      if(r.greens_dinner!=null)cur.gd=bitOf(r.greens_dinner);
      if(r.rice_lunch_g!=null)cur.rl=numOf(r.rice_lunch_g);
      if(r.rice_dinner_g!=null)cur.rd=numOf(r.rice_dinner_g);
      if(r.rice_lunch_met!=null)cur.rlm=bitOf(r.rice_lunch_met);
      if(r.rice_dinner_met!=null)cur.rdm=bitOf(r.rice_dinner_met);
      if(r.green_day!=null)cur.greenDay=!!r.green_day;
      m.set(r.date,cur);
    });
    return m;
  },[rows]);

  // ---------- goal ----------
  const g=useMemo(()=>{
    const deadline=goal?.deadline||'2027-01-15';
    const startFromRows=weights[0]?.weight_kg??null;
    const start=goal?.weight_start_kg??startFromRows;
    const target=goal?.weight_goal_kg??(start!=null?Math.round((start-6)*10)/10:null);
    const current=weights.at(-1)?.weight_kg??null;
    const daysLeft=Math.max(0,diffDays(today,deadline));
    const toGo=current!=null&&target!=null?Math.round((current-target)*10)/10:null;
    const drop=start!=null&&target!=null?Math.round((start-target)*10)/10:6;
    const done=start!=null&&current!=null?Math.round((start-current)*10)/10:null;
    const pct=done!=null&&drop>0?Math.max(0,Math.min(100,Math.round(done/drop*1000)/10)):0;
    return{deadline,start,target,current,daysLeft,toGo,drop,done,pct,lastWeighIn:weights.at(-1)?.date??null};
  },[goal,weights,today]);

  // ---------- weight ----------
  const weightPoints=useMemo(()=>{
    const inWin=weights.filter(r=>win.includes(r.date)).map(r=>({date:r.date,label:fmtDate(r.date),weight:r.weight_kg as number}));
    if(inWin.length)return inWin;
    // No weigh-in in this window yet: show the starting weight as the single known point.
    if(!weights.length&&g.start!=null)return[{date:today,label:fmtDate(today),weight:g.start}];
    return [];
  },[weights,win,g.start,today]);
  const weightTrend=useMemo(()=>linFit(weightPoints.map(p=>p.weight)),[weightPoints]);
  const weightChart=useMemo(()=>weightPoints.map((p,i)=>({...p,trend:weightTrend[i]})),[weightPoints,weightTrend]);
  const weightDomain=useMemo(()=>{
    const vals=weightPoints.map(p=>p.weight);
    if(g.target!=null)vals.push(g.target);
    if(!vals.length)return[86,96];
    const lo=Math.floor(Math.min(...vals))-1,hi=Math.ceil(Math.max(...vals))+1;
    return[lo,hi];
  },[weightPoints,g.target]);

  // ---------- nutrition ----------
  // A rice meal can arrive as a gram figure or as a yes/no on the cap. Both answer the same question.
  const riceMeal=(g:number|null,met:number|null):'met'|'over'|null=>g!=null?(g<=120?'met':'over'):(met!=null?(met===1?'met':'over'):null);
  const riceState=(n:Nut)=>({lunch:riceMeal(n.rl,n.rlm),dinner:riceMeal(n.rd,n.rdm)});
  const riceLabel=(n:Nut|null):string=>{
    if(!n)return'not logged yet';
    const s=riceState(n);
    if(!s.lunch&&!s.dinner)return'not logged yet';
    if(s.lunch==='over'||s.dinner==='over')return'Over 120 g';
    if(s.lunch==='met'&&s.dinner==='met')return'Under 120 g';
    return s.dinner==='met'?'Cap met at dinner':'Cap met at lunch';
  };
  const nutPoints=(n:Nut)=>{
    let p=0;
    if(n.protein===1)p++;
    if(n.fruits!=null&&n.fruits>=2)p++;
    if(n.gl===1&&n.gd===1)p++;
    const rs=riceState(n);if(rs.lunch==='met'&&rs.dinner==='met')p++;
    return p;
  };
  // A day counts toward the percentage only once it is finished: all four checks answered, or the date has moved on.
  const nutDone=(n:Nut)=>{const rs=riceState(n);return n.protein!=null&&n.fruits!=null&&n.gl!=null&&n.gd!=null&&rs.lunch!=null&&rs.dinner!=null};
  const nutDays=useMemo(()=>win.map(d=>{const n=nutByDate.get(d);const done=!!n&&nutDone(n);return{date:d,label:fmtDate(d),answered:!!n,done,scored:!!n&&(d!==today||done),points:n?nutPoints(n):null}}),[win,nutByDate,today]);
  const nutLogged=nutDays.filter(d=>d.scored).length;
  const nutEarned=nutDays.reduce((s,d)=>s+(d.scored?(d.points??0):0),0);
  const nutPossible=4*nutLogged;
  const nutPct=nutPossible?Math.round(nutEarned/nutPossible*1000)/10:null;
  const nutTone:Tone=nutPct==null?'none':nutPct>=75?'green':nutPct>=50?'orange':'red';
  const nutTrend=useMemo(()=>linFit(nutDays.map(d=>d.scored?((d.points??0)/4*100):null)),[nutDays]);
  const nutChart=useMemo(()=>nutDays.map((d,i)=>({...d,pct:d.scored?(d.points??0)/4*100:null,trend:nutTrend[i]})),[nutDays,nutTrend]);
  const nutToday=nutByDate.get(today)??null;
  const greensToneOf=(n:Nut):Tone=>{const v=[n.gl,n.gd].filter((x):x is number=>x!=null);if(!v.length)return'none';if(v.length<2)return v.every(x=>x===1)?'orange':'red';return v.every(x=>x===1)?'green':v.some(x=>x===1)?'orange':'red'};
  const riceToneOf=(n:Nut):Tone=>{const s=riceState(n);const v=[s.lunch,s.dinner].filter(x=>x!=null);if(!v.length)return'none';if(v.some(x=>x==='over'))return'red';return v.length===2?'green':'orange'};
  const nutTiles=useMemo(()=>{
    const per=(f:(n:Nut)=>Tone)=>({today:(nutToday?f(nutToday):'none') as Tone,week:win.map(d=>{const n=nutByDate.get(d);return{date:d,tone:(n?f(n):'none') as Tone}})});
    return[
      {key:'protein',name:'Protein hit',value:nutToday?.protein==null?'not logged yet':nutToday.protein===1?'Yes':'No',sub:'self reported',...per(n=>n.protein==null?'none':n.protein===1?'green':'red')},
      {key:'fruits',name:'Fruits, 2 or more',value:nutToday?.fruits==null?'not logged yet':`${nutToday.fruits}`,sub:'count for today',...per(n=>n.fruits==null?'none':n.fruits>=2?'green':n.fruits===1?'orange':'red')},
      {key:'greens',name:'Greens at lunch and dinner',value:!nutToday||(nutToday.gl==null&&nutToday.gd==null)?'not logged yet':greensToneOf(nutToday)==='green'?'Both meals':greensToneOf(nutToday)==='orange'?'One meal':'Neither meal',sub:'half the plate',...per(greensToneOf)},
      {key:'rice',name:'Rice at or under 120 g',value:riceLabel(nutToday),sub:'lunch and dinner',...per(riceToneOf)},
    ];
  },[nutToday,win,nutByDate]);

  // ---------- cheat days ----------
  const cheatDays=useMemo(()=>{
    const base=win.map(d=>({date:d,label:fmtDate(d),level:dayLevelOf(foodByDate.get(d))}));
    const fit=linFit(base.map(d=>d.level));
    return base.map((d,i)=>({...d,trend:fit[i]}));
  },[win,foodByDate]);
  const cheatPenalty=cheatDays.reduce((s,d)=>s+(d.level??0),0);
  const possible=3*range;
  const cheatPct=Math.round((possible-cheatPenalty)/possible*1000)/10;
  const cheatTone:Tone=cheatPct>=86?'green':cheatPct>=67?'orange':'red';
  const lastJunk=useMemo(()=>{const ds=rows.filter(r=>r.type==='food'&&(dayLevelOf([r])??0)>0).map(r=>r.date).sort();return ds.at(-1)??null},[rows]);
  const daysSinceJunk=lastJunk?Math.max(0,diffDays(lastJunk,today)):null;
  const hasCheat=cheatDays.some(d=>d.level!=null);

  // ---------- sleep ----------
  const sleepDays=useMemo(()=>{
    const base=win.map(d=>({date:d,label:fmtDate(d),sleep:sleepByDate.get(d)??null}));
    const fit=linFit(base.map(d=>d.sleep));
    return base.map((d,i)=>({...d,trend:fit[i]}));
  },[win,sleepByDate]);
  const sleepVals=sleepDays.map(d=>d.sleep).filter((v):v is number=>v!=null);
  const sleepAvg=sleepVals.length?sleepVals.reduce((a,b)=>a+b,0)/sleepVals.length:null;
  const lastSleep=useMemo(()=>{const ds=[...sleepByDate.keys()].sort();const d=ds.at(-1);return d?{date:d,value:sleepByDate.get(d)!}:null},[sleepByDate]);
  const hasSleep=sleepVals.length>0;

  // ---------- workouts ----------
  const weekStart=useMemo(()=>{const d=new Date(today+'T12:00:00');const dow=(d.getDay()+6)%7;d.setDate(d.getDate()-dow);return d.toISOString().slice(0,10)},[today]);
  const weekDates=useMemo(()=>windowDates(addDays(weekStart,6),7),[weekStart]);
  const weekWorkouts=useMemo(()=>rows.filter(r=>(r.type==='workout'||!!r.workout)&&weekDates.includes(r.date)),[rows,weekDates]);
  const workoutCounts=useMemo(()=>{const c:Record<string,string[]>={};WORKOUT_ROWS.forEach(w=>c[w.key]=[]);weekWorkouts.forEach(w=>{const k=workoutKey(w);if(k&&c[k]&&!c[k].includes(w.date))c[k].push(w.date)});return c},[weekWorkouts]);
  const workoutDayCount=useMemo(()=>new Set(weekWorkouts.map(w=>w.date)).size,[weekWorkouts]);
  const workoutDayTone:Tone=workoutDayCount>=4?'green':workoutDayCount===3?'orange':'red';
  const unclassified=weekWorkouts.filter(w=>workoutKey(w)==null).length;

  // level breakdown over the selected window, mapped by workout name
  const levelDays=useMemo(()=>{
    const levelOf=(e:Entry)=>{const k=workoutKey(e);const row=WORKOUT_ROWS.find(w=>w.key===k);return row?row.level:null};
    const byLevel=[1,2,3].map(l=>({label:`L${l}`,level:l,sessions:win.reduce((s,d)=>s+rows.filter(r=>r.date===d&&(r.type==='workout'||!!r.workout)&&levelOf(r)===l).length,0)}));
    const fit=linFit(byLevel.map(b=>b.sessions));
    return byLevel.map((b,i)=>({...b,trend:fit[i]}));
  },[win,rows]);
  const levelTotal=levelDays.reduce((s,b)=>s+b.sessions,0);

  async function upload(f:File|null){
    if(!f)return;
    try{
      const r=parseCSV(await f.text());
      if(!r.length)throw Error('No dated rows found.');
      setRows(r);setImportNote('Ledger CSV loaded in this browser only.');setErr('');
    }catch(e){setErr(e instanceof Error?e.message:'Could not read CSV')}
  }

  const trendLine=(dataKey:string)=><Line isAnimationActive={false} type="linear" dataKey={dataKey} name="Trend" stroke={TREND} strokeWidth={2} strokeDasharray="4 4" dot={false} legendType="none" connectNulls={false}/>;

  return <div className="shell">
    <div className="topline">
      <div className="brand"><span className="brandmark">✳</span> HABIT RABBIT <span className="separator">/</span> Naman</div>
      <a className="page-link" href="./running.html">Running page <ChevronRight size={13}/></a>
    </div>

    <div className="range-row"><div className="switch"><button className={range===7?'on':''} onClick={()=>setRange(7)}>7 days</button><button className={range===28?'on':''} onClick={()=>setRange(28)}>28 days</button></div></div>

    {err&&<div className="error" role="alert">{err}</div>}
    {loading&&<div className="loading">Loading the ledger…</div>}

    {/* 1. WEIGHT */}
    <article className="wdg weight-card">
      <div className="wdg-head"><div><span className="wdg-eyebrow">01 / the goal</span></div></div>
      {weightPoints.length?<div className="chart-wrap tall"><ResponsiveContainer width="100%" height="100%">
        <LineChart data={weightChart} margin={{top:12,right:18,bottom:0,left:-18}}>
          <CartesianGrid stroke="#eef3ee" vertical={false}/>
          <XAxis dataKey="label" tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false} interval="preserveStartEnd"/>
          <YAxis domain={weightDomain} tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false} allowDecimals={false}/>
          <Tooltip contentStyle={{borderRadius:12,border:'1px solid #e1e9e4',fontSize:12}} formatter={(v:any,n:any)=>[`${kg(Number(v))} kg`,n]}/>
          {g.target!=null&&<ReferenceLine y={g.target} stroke="#c0cec4" strokeWidth={1} strokeDasharray="3 4" label={{value:`${kg(g.target)} kg`,position:'insideTopRight',fontSize:9,fill:'#8b988f'}}/>}
          <Line isAnimationActive={false} type="monotone" dataKey="weight" name="Weight" stroke="#347e63" strokeWidth={3} dot={{r:4,fill:'#347e63'}} connectNulls/>
          {trendLine('trend')}
        </LineChart>
      </ResponsiveContainer></div>:<div className="empty-note">No weigh-in in the last {range} days yet.</div>}
      <p className="wdg-caption">{g.start!=null&&g.target!=null?`${kg(g.start)} to ${kg(g.target)} kg by ${fmtDate(g.deadline)}, ${g.daysLeft} days`:`Set a starting weight to chart the drop`}</p>
    </article>

    {/* 2. NUTRITION */}
    <article className="wdg">
      <div className="wdg-head">
        <div><span className="wdg-eyebrow">02 / nutrition</span><h2 className="wdg-title">Today's four checks</h2></div>
        <span className="wdg-note">last {range} days</span>
      </div>
      <div className="score-row">
        <div><b className={`score ${nutPct==null?'score-none':`score-${nutTone}`}`}>{nutPct==null?'not logged yet':`${nutPct}%`}</b><span className="score-sub">{nutPossible?`${nutEarned} of ${nutPossible} points`:'no points yet'} · {nutLogged} day{nutLogged===1?'':'s'} logged</span></div>
        <div className="score-side side-neutral"><b>{nutToday?`${nutPoints(nutToday)} of 4`:'–'}</b><span>{nutToday?'so far today':'nothing logged today'}</span></div>
      </div>
      {nutLogged>0?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%">
        <LineChart data={nutChart} margin={{top:8,right:18,bottom:0,left:-24}}>
          <CartesianGrid stroke="#eef3ee" vertical={false}/>
          <XAxis dataKey="label" tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false} interval={range===7?0:4}/>
          <YAxis domain={[0,100]} ticks={[0,50,100]} tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false}/>
          <Tooltip contentStyle={{borderRadius:12,border:'1px solid #e1e9e4',fontSize:12}} formatter={(v:any,n:any)=>[`${Math.round(Number(v))}%`,n]}/>
          <Line isAnimationActive={false} type="monotone" dataKey="pct" name="Nutrition" stroke="#4f9e78" strokeWidth={3} connectNulls={false} dot={{r:3,fill:'#4f9e78'}}/>
          {trendLine('trend')}
        </LineChart>
      </ResponsiveContainer></div>:<div className="empty-note">{nutToday?'Today is still open. A day joins the percentage once all four checks are answered.':'No nutrition answers in the last '+range+' days yet.'}</div>}
      <div className="nut-grid">
        {nutTiles.map(t=>(
          <div key={t.key} className={`nut-tile ${t.today}`}>
            <span className="nut-name">{t.name}</span>
            <b className="nut-value">{t.value}</b>
            <span className="nut-sub">{t.sub}</span>
            <Dots items={t.week} thin={range>7}/>
          </div>
        ))}
      </div>
      <p className="wdg-foot">Four points a day: protein hit, two or more fruits, greens at both lunch and dinner, rice at or under 120 g at both meals. A yes/no on the rice cap counts the same as a gram figure. Days with no nutrition answer are left out of both sides of the percentage.</p>
    </article>

    {/* 3. CHEAT DAYS */}
    <article className="wdg">
      <div className="wdg-head">
        <div><span className="wdg-eyebrow">03 / cheat days</span><h2 className="wdg-title">How good have you been?</h2></div>
        <span className="wdg-note">1 snack · 2 meal · 3 multiple</span>
      </div>
      <div className="score-row">
        <div><b className={`score score-${cheatTone}`}>{cheatPct}%</b><span className="score-sub">{possible-cheatPenalty} of {possible} points · last {range} days</span></div>
        <div className="score-side"><b>{daysSinceJunk==null?'none':daysSinceJunk}</b><span>{daysSinceJunk==null?'no junk day logged yet':`day${daysSinceJunk===1?'':'s'} since your last junk day`}</span></div>
      </div>
      {hasCheat?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={cheatDays} margin={{top:8,right:18,bottom:0,left:-30}}>
          <CartesianGrid stroke="#eef3ee" vertical={false}/>
          <XAxis dataKey="label" tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false} interval={range===7?0:4}/>
          <YAxis domain={[0,3]} ticks={[0,1,2,3]} tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false}/>
          <Tooltip contentStyle={{borderRadius:12,border:'1px solid #e1e9e4',fontSize:12}} cursor={{fill:'#f4f8f4'}} formatter={(v:any)=>{const n=Number(v);return[`level ${n} · ${levelLabel(n)}`,'Junk day']}}/>
          <Bar isAnimationActive={false} dataKey="level" name="Junk level" radius={[5,5,0,0]} maxBarSize={26}>
            {cheatDays.map(d=><Cell key={d.date} fill={d.level===3?'#d4564c':d.level===2?'#e39a3c':d.level===1?'#f2c94c':'#eef3ee'}/>)}
          </Bar>
          {trendLine('trend')}
        </ComposedChart>
      </ResponsiveContainer></div>:<div className="empty-note">No junk day logged in the last {range} days. Nothing to chart yet.</div>}
      <p className="wdg-foot">Three points a day, minus the level of each junk day. Days with no food log keep their points by design, not because they are verified clean.</p>
    </article>

    {/* 4. WORKOUTS */}
    <article className="wdg">
      <div className="wdg-head">
        <div><span className="wdg-eyebrow">04 / workouts</span><h2 className="wdg-title">Effort mix</h2></div>
        <span className="wdg-note">sessions, last {range} days</span>
      </div>
      {levelTotal>0?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%">
          <BarChart data={levelDays} margin={{top:8,right:18,bottom:0,left:-30}}>
            <CartesianGrid stroke="#eef3ee" vertical={false}/>
            <XAxis dataKey="label" tick={{fontSize:10,fill:'#88958e'}} axisLine={false} tickLine={false}/>
            <YAxis allowDecimals={false} tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false}/>
            <Tooltip contentStyle={{borderRadius:12,border:'1px solid #e1e9e4',fontSize:12}} cursor={{fill:'#f4f8f4'}} formatter={(v:any)=>{const n=Number(v);return[`${n} session${n===1?'':'s'}`,'This level']}}/>
            <Bar isAnimationActive={false} dataKey="sessions" name="Sessions" fill="#9cb7a6" radius={[5,5,0,0]} maxBarSize={44}/>
          </BarChart>
      </ResponsiveContainer></div>:<div className="empty-note">No workouts in the last {range} days yet.</div>}
      <p className="wdg-foot">Level 1 is a recovery run. Level 2 is non-leg weights. Level 3 is tempo, speed, long run or leg weights.</p>
      <div className="wk-head"><span className="wdg-eyebrow">this week by type</span><span className={`wdg-chip ${workoutDayTone}`}>{workoutDayCount} of 7 days · goal 4</span></div>
      <div className="wk-list">
        {WORKOUT_ROWS.map(w=>{
          const dates=workoutCounts[w.key]??[];
          const t=goal?.workout_targets;
          const target=w.key==='speed'
            ?(t?.tempo_run==null&&t?.speed_run==null?null:Math.max(t?.tempo_run??0,t?.speed_run??0))
            :t?.[w.targetKey]??null;
          return <div className="wk-row" key={w.key}>
            <div><div className="wk-name">{w.label}</div><div className="wk-effort">{w.effort}</div></div>
            <div className="wk-count">{dates.length}{target!=null?<small> / {target}</small>:<small> · no target set</small>}</div>
            <div className="wk-dots">{weekDates.map(d=><span key={d} className="wk-dot" style={{background:dates.includes(d)?'#4f9e78':'#e8efe9'}} title={d}/>)}</div>
          </div>
        })}
      </div>
      <p className="wdg-foot">Week runs Monday to Sunday, {fmtDate(weekStart)} to {fmtDate(addDays(weekStart,6))}. Four workout days a week is green, three is orange, fewer is red. Tempo and speed share one slot: one of the two in a week.{unclassified>0?` ${unclassified} activit${unclassified===1?'y':'ies'} this week had no recognised type, so ${unclassified===1?'it is':'they are'} counted in the day total only.`:''}</p>
    </article>

    {/* 5. SLEEP */}
    <article className="wdg">
      <div className="wdg-head">
        <div><span className="wdg-eyebrow">05 / sleep</span><h2 className="wdg-title">How you slept</h2></div>
        <span className="wdg-note">out of 10</span>
      </div>
      <div className="score-row">
        <div><b className="score score-green">{sleepAvg!=null?sleepAvg.toFixed(1):'not logged'}</b><span className="score-sub">average of {sleepVals.length} logged night{sleepVals.length===1?'':'s'}</span></div>
        <div className="score-side"><b>{lastSleep?lastSleep.value:'not set'}</b><span>{lastSleep?`${lastSleep.date>=addDays(today,-1)?'last night':'last logged'} · ${fmtDate(lastSleep.date)}`:'no sleep logged yet'}</span></div>
      </div>
      {hasSleep?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%">
        <LineChart data={sleepDays} margin={{top:8,right:18,bottom:0,left:-30}}>
          <CartesianGrid stroke="#eef3ee" vertical={false}/>
          <XAxis dataKey="label" tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false} interval={range===7?0:4}/>
          <YAxis domain={[0,10]} ticks={[0,5,10]} tick={{fontSize:9,fill:'#88958e'}} axisLine={false} tickLine={false}/>
          <Tooltip contentStyle={{borderRadius:12,border:'1px solid #e1e9e4',fontSize:12}} formatter={(v:any)=>[`${v}/10`,'Sleep']}/>
          <Line isAnimationActive={false} type="monotone" dataKey="sleep" name="Sleep" stroke="#4f9e78" strokeWidth={3} connectNulls={false} dot={{r:3,fill:'#4f9e78'}}/>
          {trendLine('trend')}
        </LineChart>
      </ResponsiveContainer></div>:<div className="empty-note">No sleep ratings in the last {range} days yet.</div>}
      <p className="wdg-foot">Self reported, 1 to 10. Gaps mean no answer, not a bad night.</p>
    </article>

    <div className="tools-row">
      <label className="import"><Upload size={13}/> Import ledger CSV<input type="file" accept=".csv,text/csv" onChange={e=>upload(e.target.files?.[0]||null)}/></label>
    </div>
    {importNote&&<p className="wdg-foot">{importNote}</p>}
    <footer><Info size={13}/> CSV imports stay in your browser memory. <a href="https://robertmuse6.github.io/training-atlas/running.html">Running page</a></footer>
  </div>;
}

createRoot(document.getElementById('root')!).render(<App/>);
