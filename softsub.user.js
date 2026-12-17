// ==UserScript==
// @name         WVT Softsub Lab
// @namespace    nmd29io/wvt/v2
// @version      0.2.6
// @description  Vietnamese narration for Bilibili. Chinese cues are sent to Index Translate.
// @match        https://www.bilibili.com/video/*
// @match        https://m.bilibili.com/video/*
// @connect      127.0.0.1
// @connect      api.bilibili.com
// @connect      hdslb.com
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
      onload:r=>r.status===200&&r.response?resolve(r.response):reject(Error('HTTP '+r.status)),
      onerror:fail,ontimeout:fail,onabort:fail,onloadend:()=>signal.removeEventListener('abort',abort)})
    function abort(){req.abort()}
    signal.addEventListener('abort',abort,{once:true})
  })
}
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
async function source(v,signal){
  const native=pick([...v.textTracks].filter(t=>['subtitles','captions'].includes(t.kind)))
  if(native){
    const disabled=native.mode==='disabled'
    if(disabled)native.mode='hidden'
    try{
      for(let i=0;i<12&&!native.cues?.length&&!signal.aborted;i++)await new Promise(r=>setTimeout(r,100))
      if(native.cues?.length)return {language:lang(native.language),cues:clean([...native.cues])}
    }finally{if(disabled&&native.mode==='hidden')native.mode='disabled'}
  }
  const id=location.pathname.match(/\/video\/(BV[\da-z]{10})/i)?.[1]
  if(!id)throw Error('Không có BV ID')
  const part=Number(new URLSearchParams(location.search).get('p')||1)
  const api='https://api.bilibili.com/x/'
  const info=await request(api+'web-interface/view?bvid='+id,signal)
  const cid=info.data?.pages?.[part-1]?.cid
  if(!cid||info.data.bvid!==id)throw Error('Không xác minh được video')
  const player=await request(api+'player/v2?bvid='+id+'&cid='+cid,signal)
  if(player.data?.bvid!==id||String(player.data.cid)!==String(cid))throw Error('Không xác minh được track')
  const track=pick((player.data.subtitle?.subtitles||[]).filter(t=>t.subtitle_url))
  if(!track)throw Error('Không có softsub vi/zh khả dụng')
  const url=new URL(track.subtitle_url,'https://www.bilibili.com')
  if(url.protocol!=='https:'||!url.hostname.endsWith('.hdslb.com'))throw Error('Subtitle host unsupported')
  const file=await request(url.href,signal)
  return {language:lang(track.lan),cues:clean(file.body||[])}
}
async function attach(v,{language,cues},life){
  if(!cues.length)throw Error('Track rỗng')
  const signal=life.signal,base='http://127.0.0.1:8765/'
  const {id}=await request(base+'track',signal,{source:language,cues:cues.map(c=>[c.start,c.end,c.text])})
  if(signal.aborted||!id)return
  let seq=0,timer,waiting=false,hold=0,lastHeld=-1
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
        playing,visible:!document.hidden,seek:type==='seeked'})
      if(n!==seq||signal.aborted)return
      if(reply.error)log('Bridge',reply.error)
      if(reply.waiting!=null&&playing&&reply.waiting!==lastHeld){
        lastHeld=reply.waiting;hold=performance.now()+5000
        log('Chờ cue',lastHeld,'ETA ms',reply.etaMs??'đang ước tính')
        v.pause()
      }else if(hold&&(reply.waiting==null||performance.now()>=hold))release()
    }catch(e){
      if(n!==seq||signal.aborted)return
      log(e.message);release()
    }
    if(n===seq&&(playing||hold||!document.hidden&&!v.ended))timer=setTimeout(sync,hold?350:3000)
  }
  document.addEventListener('visibilitychange',sync,{signal})
  for(const name of ['playing','pause','waiting','seeking','seeked','ratechange','ended','play'])
    v.addEventListener(name,sync,{signal})
  signal.addEventListener('abort',()=>{
    clearTimeout(timer)
    request(base+'sync',new AbortController().signal,{id,seq:++seq,close:true}).catch(()=>{})
  },{once:true})
  log(language,cues.length,'cue')
  sync()
}
let previous,route,life
function scan(){
  const video=[...document.querySelectorAll('video')].sort((a,b)=>Number(a.paused)-Number(b.paused)||b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0]
  if(video===previous&&key()===route)return
  life?.abort();previous=video;route=key()
  if(!video)return
  const owner=life=new AbortController()
  source(video,owner.signal).then(track=>{
    if(!owner.signal.aborted&&route===key())return attach(video,track,owner)
  }).catch(e=>{if(!owner.signal.aborted)log(e.message)})
  video.textTracks.addEventListener('addtrack',()=>{if(!owner.signal.aborted){previous=null;scan()}},{signal:owner.signal})
}
window.addEventListener('pagehide',()=>{life?.abort();previous=null})
setInterval(scan,1000);scan()
})()
