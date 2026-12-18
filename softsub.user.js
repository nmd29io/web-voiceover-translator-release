// ==UserScript==
// @name         WVT Softsub Lab
// @namespace    nmd29io/wvt/v2
// @version      0.2.8
// @description  Bilibili softsub capture and playback control for Voice Bridge.
// @match        https://www.bilibili.com/video/*
// @match        https://m.bilibili.com/video/*
// @connect      127.0.0.1
// @connect      api.bilibili.com
// @connect      hdslb.com
// @connect      subtitle.bilibili.com
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @inject-into  content
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/nmd29io/web-voiceover-translator-release/main/softsub.user.js
// @downloadURL  https://raw.githubusercontent.com/nmd29io/web-voiceover-translator-release/main/softsub.user.js
// ==/UserScript==
(()=>{
'use strict'
const token=GM_getValue('bridgeToken','')
const log=(...a)=>console.info('[WVT softsub]',...a)
function checkBridge(value){
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Error('Không kết nối được Bridge. Hãy bật Bridge trong app.'))
    GM_xmlhttpRequest({
      method:'GET',url:'http://127.0.0.1:8765/voices',anonymous:true,redirect:'error',
      headers:{Authorization:'Bearer '+value},timeout:5000,responseType:'json',
      onload:r=>{
        if(r.status===401)reject(Error('Token không đúng. Sao chép lại từ app.'))
        else if(r.status===503)resolve('Bridge đã xác thực, Android TTS chưa sẵn sàng.')
        else if(r.status===200&&Array.isArray(r.response?.voices))resolve('Đã kết nối Bridge.')
        else reject(Error('Bridge HTTP '+r.status))
      },
      onerror:fail,ontimeout:fail,onabort:fail
    })
  })
}
GM_registerMenuCommand('Kết nối Bridge',async()=>{
  const value=window.prompt('Dán token đã sao chép từ Voice Bridge (64 ký tự):','')?.trim()
  if(!value)return
  if(!/^[a-f0-9]{64}$/i.test(value)){window.alert('Token phải có 64 ký tự hex.');return}
  try{
    const status=await checkBridge(value)
    GM_setValue('bridgeToken',value)
    window.alert(status+' Sẽ tải lại trang.')
    location.reload()
  }catch(e){window.alert(e.message)}
})
GM_registerMenuCommand('Kiểm tra Bridge',async()=>{
  const value=GM_getValue('bridgeToken','')
  if(!/^[a-f0-9]{64}$/i.test(value)){window.alert('Chưa có token. Chọn Kết nối Bridge.');return}
  try{window.alert(await checkBridge(value))}
  catch(e){window.alert(e.message)}
})
if(!/^[a-f0-9]{64}$/i.test(token)){log('Mở menu Violentmonkey → Kết nối Bridge');return}
const key=()=>location.pathname+'?p='+(new URLSearchParams(location.search).get('p')||1)
function request(url,signal,data){
  const local=!!data
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const fail=()=>reject(Error('Network or timeout'))
    const req=GM_xmlhttpRequest({url,method:local?'POST':'GET',redirect:'error',anonymous:local,
      headers:local?{'Content-Type':'application/json',Authorization:'Bearer '+token}:{},
      data:local?JSON.stringify(data):undefined,timeout:local?10000:25000,responseType:'json',
      onload:r=>r.status===200&&r.response?resolve(r.response):reject(Object.assign(Error('HTTP '+r.status+(local&&r.response?.message?' · '+r.response.message:'')),{status:r.status})),
      onerror:fail,ontimeout:fail,onabort:fail,onloadend:()=>signal.removeEventListener('abort',abort)})
    function abort(){req.abort()}
    signal.addEventListener('abort',abort,{once:true})
  })
}
const base='http://127.0.0.1:8765/'
const lang=s=>String(s).toLowerCase().replace(/^ai-/,'').split(/[-_]/)[0]
function pick(tracks){
  return ['vi','zh'].map(l=>tracks.find(t=>lang(t.language||t.lan)===l)).find(Boolean)
}
function clean(items){
  return items.map(c=>({start:Number(c.startTime??c.from),end:Number(c.endTime??c.to),
    text:String(c.text??c.content??'').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim()}))
    .filter(c=>Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.start>=0&&c.end>c.start&&c.text)
    .sort((a,b)=>a.start-b.start)
}
function sourceError(code,message){return Object.assign(Error(message),{sourceCode:code})}
function identity(value){return (typeof value!=='number'||Number.isSafeInteger(value))&&/^\d{1,20}$/.test(String(value))?String(value):''}
function trackURL(raw,aid,cid){
  const url=new URL(raw,'https://www.bilibili.com')
  if(url.protocol==='http:')url.protocol='https:'
  if(url.protocol!=='https:'||url.username||url.password||url.port||
     !(url.hostname.endsWith('.hdslb.com')||url.hostname==='subtitle.bilibili.com'))throw Error('Subtitle host unsupported')
  // An AI object may encode aid+cid before a fixed 32-hex digest.
  const match=url.pathname.match(/\/ai_subtitle\/prod\/(\d+)[a-f0-9]{32}(?:\.json)?$/i)
  if(match&&match[1]!==aid+cid)return null
  return {url:url.href,path:url.pathname,verification:match?'url':'query'}
}
async function durationOf(v,signal){
  for(let i=0;i<20;i++){
    signal.throwIfAborted()
    if(Number.isFinite(v.duration)&&v.duration>0)return v.duration
    await new Promise(r=>setTimeout(r,250))
  }
  throw sourceError('error','Chưa đọc được thời lượng video')
}
async function source(v,signal){
  const id=location.pathname.match(/\/video\/(BV[\da-z]{10})/i)?.[1]
  if(!id)throw sourceError('error','Không có BV ID')
  const part=Number(new URLSearchParams(location.search).get('p')||1)
  const api='https://api.bilibili.com/x/'
  const info=await request(api+'web-interface/view?bvid='+encodeURIComponent(id),signal)
  const page=info.data?.pages?.[part-1]
  const aid=identity(info.data?.aid),cid=identity(page?.cid)
  if(info.code!==0||!aid||!cid||info.data.bvid!==id)throw sourceError('mismatch','Không xác minh được video ID/CID')
  const duration=await durationOf(v,signal),expected=Number(page.duration)
  if(!Number.isFinite(expected)||expected<=0||Math.abs(duration-expected)>3)
    throw sourceError('mismatch','Thời lượng player không khớp video')
  const metadata={bvid:id,aid,cid,part,duration,expected,title:String(info.data.title||id).slice(0,200)}
  function result(language,cues,extra){
    if(!cues.length)throw sourceError('no-track','Track không có nội dung')
    if(cues.some(c=>c.end>duration+2))throw sourceError('mismatch','Timeline phụ đề vượt thời lượng video')
    return {language,cues,metadata:{...metadata,...extra}}
  }
  const native=pick([...v.textTracks].filter(t=>['subtitles','captions'].includes(t.kind)))
  if(native){
    const disabled=native.mode==='disabled'
    if(disabled)native.mode='hidden'
    try{
      for(let i=0;i<12&&!native.cues?.length&&!signal.aborted;i++)await new Promise(r=>setTimeout(r,100))
      signal.throwIfAborted()
      if(native.cues?.length)return result(lang(native.language),clean([...native.cues]),{method:'native',verification:'native',track:String(native.label||native.language).slice(0,100)})
    }finally{if(disabled&&native.mode==='hidden')native.mode='disabled'}
  }
  // Request metadata bound to the current cid. Do not use legacy player/v2.
  const dm=await request(api+'v2/dm/view?type=1&aid='+aid+'&oid='+cid,signal)
  if(dm.code!==0||!dm.data)throw sourceError('error','Không đọc được danh sách phụ đề (API '+String(dm.code??'?')+')')
  const candidates=[]
  let foreign=false
  for(const t of dm.data.subtitle?.subtitles||[]){
    if(!['vi','zh'].includes(lang(t.lan))||!t.subtitle_url)continue
    let u
    try{u=trackURL(t.subtitle_url,aid,cid)}catch{continue}
    if(!u){foreign=true;continue}
    candidates.push({...t,...u})
  }
  const track=pick(candidates.filter(t=>t.verification==='url'))||pick(candidates)
  if(!track)throw sourceError(foreign?'mismatch':'no-track',foreign?'URL phụ đề thuộc video khác':'Chưa tìm thấy softsub vi/zh khả dụng')
  const file=await request(track.url,signal)
  return result(lang(track.lan),clean(file.body||[]),{method:'dm',verification:track.verification,objectPath:track.path,track:String(track.lan).slice(0,100)})
}
async function attach(v,{language,cues,metadata},life,id){
  const signal=life.signal
  const reply=await request(base+'track',signal,{id,source:language,metadata,cues:cues.map(c=>[c.start,c.end,c.text])})
  if(signal.aborted||reply.id!==id)return
  let seq=0,timer,waiting=false,hold=0,lastHeld=-1,ack=0,playBlocked=0
  function release(){
    if(!hold)return
    hold=0
    if(v.paused&&!v.ended&&!v.seeking&&v.isConnected)v.play().catch(()=>log('Cần nhấn phát'))
  }
  async function sync(event){
    clearTimeout(timer)
    if(signal.aborted)return
    const type=event?.type
    if(type==='waiting'||type==='seeking')waiting=true
    if(type==='playing'||type==='seeked')waiting=false
    if(type==='seeking'||type==='ended'||type==='play')hold=0
    if(type==='seeking')lastHeld=-1
    const playing=!waiting&&!v.paused&&!v.seeking&&!v.ended&&v.readyState>=2
    const n=++seq
    try{
      const reply=await request(base+'sync',signal,{id,seq:n,time:v.currentTime,rate:v.playbackRate,
        playing,visible:!document.hidden,seek:type==='seeked',ack,playBlocked})
      if(n!==seq||signal.aborted)return
      if(reply.error)log('Bridge',reply.error)
      if(Number.isSafeInteger(reply.command)&&reply.command>ack&&Number.isFinite(reply.seekTo)&&reply.seekTo>=0&&reply.seekTo<=v.duration&&!document.hidden){
        ack=reply.command;hold=0;lastHeld=-1
        v.currentTime=reply.seekTo
        v.play().catch(()=>{if(!signal.aborted&&ack===reply.command){playBlocked=ack;log('Trình duyệt yêu cầu nhấn phát');sync()}})
        queueMicrotask(()=>sync({type:'seeked'}))
        return
      }
      if(reply.waiting!=null&&playing&&reply.waiting!==lastHeld){
        lastHeld=reply.waiting;hold=performance.now()+5000
        log('Chờ cue',lastHeld,'ETA ms',reply.etaMs??'đang ước tính')
        v.pause()
      }else if(hold&&(reply.waiting==null||performance.now()>=hold))release()
    }catch(e){
      if(n!==seq||signal.aborted)return
      log(e.message);release()
      if(e.status===400&&e.message.includes('Unknown session')){previous=null;return}
    }
    if(n===seq&&(playing||hold||!document.hidden&&!v.ended))timer=setTimeout(sync,hold?350:document.hidden?3000:1000)
  }
  document.addEventListener('visibilitychange',sync,{signal})
  for(const name of ['playing','pause','waiting','seeking','seeked','ratechange','ended','play'])
    v.addEventListener(name,sync,{signal})
  signal.addEventListener('abort',()=>{
    clearTimeout(timer)

  },{once:true})
  log(language,cues.length,'cue')
  sync()
}
let previous,route,media,life
function scan(){
  const video=[...document.querySelectorAll('video')].sort((a,b)=>Number(a.paused)-Number(b.paused)||b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0]
  if(document.hidden&&video!==previous)return
  const nextRoute=key(),nextMedia=video?.currentSrc||''
  if(video===previous&&nextRoute===route&&nextMedia===media)return
  life?.abort();previous=video;route=nextRoute;media=nextMedia
  if(!video)return
  const owner=life=new AbortController(),signal=owner.signal
  const current=()=>!signal.aborted&&life===owner&&nextRoute===key()&&video.isConnected&&(video.currentSrc||'')===nextMedia
  let session
  signal.addEventListener('abort',()=>{
    if(session)request(base+'source',new AbortController().signal,{id:session,state:'close'}).catch(()=>{})
  },{once:true})
  ;(async()=>{
    try{
      const start=await request(base+'source',signal,{state:'searching',route:nextRoute})
      session=start.id
      if(!current())return
      const track=await source(video,signal)
      if(current())await attach(video,track,owner,session)
    }catch(e){
      if(!current())return
      log(e.message)
      if(session)request(base+'source',signal,{id:session,state:e.sourceCode||(e.status===400&&/mismatch|Wrong subtitle|Invalid cue/.test(e.message)?'mismatch':'error'),message:e.message.slice(0,200)}).catch(()=>{})
      else if(e.status!==404){
        // A stopped Bridge should be recoverable on the same page.
        previous=null
      }
    }
  })()
  video.textTracks.addEventListener('addtrack',()=>{if(!signal.aborted){previous=null;scan()}},{signal})
}
GM_registerMenuCommand('Tải lại phụ đề',()=>{previous=null;scan()})
window.addEventListener('pagehide',()=>{life?.abort();previous=null})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)scan()})
setInterval(scan,1000);scan()
})()
