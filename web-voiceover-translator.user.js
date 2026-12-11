// ==UserScript==
// @name         Web Voice-over Translator (Preview)
// @namespace    https://github.com/nmd29io/web-voiceover-translator
// @version      0.1.22
// @author       nmd29io
// @description  Subtitle translation and synchronized voice-over for web videos.
// @homepageURL  https://github.com/nmd29io/web-voiceover-translator-release
// @credit       Tan-TanZi - original Bilibili subtitle downloader (MIT)
// @match        https://*/*
// @match        https://m.bilibili.com/*
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/bangumi/play/*
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @icon         https://www.bilibili.com/favicon.ico
// @require      https://unpkg.com/@andresaya/edge-tts@latest/dist/browser/edge-tts.umd.min.js
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @connect      sangtacviet.com
// @connect      api.bilibili.com
// @connect      index-translate.bilibili.com
// @connect      *.hdslb.com
// @connect      *
// @run-at       document-start
// @license      MIT
// @updateURL    https://raw.githubusercontent.com/nmd29io/web-voiceover-translator-release/main/web-voiceover-translator.user.js
// @downloadURL  https://raw.githubusercontent.com/nmd29io/web-voiceover-translator-release/main/web-voiceover-translator.user.js
// ==/UserScript==

// Subtitle extraction adapted from Tan-TanZi (MIT):
// https://github.com/Tan-TanZi/bili-subtitle-downloader
// Web Voice-over Translator integration and maintenance: nmd29io.

(function () {
    'use strict';
    const VERSION = '0.1.22';

    // With @grant, the script runs in an isolated sandbox.
    // Use unsafeWindow to access page data and hook fetch/XHR.
    const pageWindow = (typeof unsafeWindow !== 'undefined' && unsafeWindow) || window;

    // ==================== Constants ====================
    /** Player information endpoint, including subtitle tracks. */
    const PLAYER_API_RE = /\/x\/player\/(?:wbi\/)?v2\b/;
    const SUB_HOST = 'https://aisubtitle.hdslb.com';

    // Runtime state
    const store = {
        key: '',        // Current video identity (bvid|p), used to validate captured data.
        cid: null,
        aid: null,
        bvid: null,
        list: [],       // Subtitle tracks captured from the player API.
    };

    // ==================== Utilities ====================

    /** Video identity: BVID and part for video pages; path for series pages. */
    function bilibiliKey() {
        const bvid = currentBvid();
        if (bvid) {
            const p = new URLSearchParams(location.search).get('p') || '1';
            return bvid + '|' + p;
        }
        return location.pathname;
    }

    /** Normalize subtitle URLs to absolute HTTPS URLs. */
    function normalizeUrl(u) {
        if (!u) return '';
        if (u.startsWith('//')) return 'https:' + u;
        if (/^https?:/i.test(u)) return u;
        if (u.startsWith('/')) return SUB_HOST + u;
        return SUB_HOST + '/' + u;
    }

    function clamp(v, min, max) {
        return Math.max(min, Math.min(max, v));
    }

    // ==================== 1. Network capture (page-context hooks)====================

    /** Extract subtitle tracks from player API responses. */
    function extractFromPlayerJson(json) {
        try {
            const sub = json && json.data && json.data.subtitle;
            if (!sub || !Array.isArray(sub.subtitles)) return null;
            return sub.subtitles.filter(s => s && s.subtitle_url);
        } catch (e) {
            return null;
        }
    }

    /**
     * Unique subtitle track key.
     * Do not key only by subtitle_url: AI subtitle URLs can change,
     * which would duplicate tracks across captures.
     */
    function subKey(s) {
        if (!s) return '';
        const kind = isAiSub(s) ? 'ai' : 'sub';
        const lan = String(s.lan || s.lan_doc || '').trim().toLowerCase();
        if (lan) return kind + '|' + lan;
        return kind + '|' + normalizeUrl(s.subtitle_url);
    }

    /** Merge and deduplicate by type and language.*/
    function mergeSubs(a, b) {
        const map = new Map();
        (a || []).concat(b || []).forEach(s => {
            if (!s || !s.subtitle_url) return;
            const k = subKey(s);
            if (!map.has(k)) map.set(k, s);
        });
        return Array.from(map.values());
    }

    /** BVID from the current URL (may be absent on series pages). */
    function currentBvid() {
        const m = location.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/);
        return m ? m[1] : '';
    }

    /** Process captured player API data. */
    function matchesIdentity(json, info) {
        const d=json?.data;
        return json?.code===0 && !!info.bvid && !!info.cid &&
            d?.bvid===info.bvid && String(d.cid)===String(info.cid) &&
            (!info.aid || !d.aid || String(d.aid)===String(info.aid));
    }
    function rememberPlayerJson(json) {
        const d=json?.data, key=bilibiliKey(), bvid=currentBvid();
        if(!bvid || d?.bvid!==bvid || !d.cid || json.code!==0) return;
        const subs=extractFromPlayerJson(json);
        if(!subs?.length)return;
        // Keep provenance from response, never infer it from the current page.
        if(store.key!==key || String(store.cid)!==String(d.cid))store.list=[];
        Object.assign(store,{key,cid:d.cid,bvid:d.bvid,aid:d.aid});
        store.list=mergeSubs(store.list,subs.map(t=>({...t,identity:{bvid:d.bvid,cid:d.cid,aid:d.aid},source:'Network'})));
        updateStatusByCapture();
    }
    /** Hook page fetch. */
    (function hookFetch() {
        if(!['www.bilibili.com','m.bilibili.com'].includes(location.hostname))return;
        const orig = pageWindow.fetch;
        if (typeof orig !== 'function') return;
        pageWindow.fetch = function (input) {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            const key = bilibiliKey();
            const promise = orig.apply(this, arguments);
            try {
                if (PLAYER_API_RE.test(url)) {
                    promise.then(res => res.clone().json()
                        .then(json => { if (key === bilibiliKey()) rememberPlayerJson( json); })
                        .catch(() => {})).catch(() => {});
                }
            } catch (e) { /* Ignore hook errors. */ }
            return promise;
        };
    })();

    /** Hook page XMLHttpRequest. */
    (function hookXHR() {
        if(!['www.bilibili.com','m.bilibili.com'].includes(location.hostname))return;
        const XHR = pageWindow.XMLHttpRequest;
        if (!XHR) return;
        const origOpen = XHR.prototype.open;
        const origSend = XHR.prototype.send;

        XHR.prototype.open = function (method, url) {
            this.__bsubUrl = url;
            return origOpen.apply(this, arguments);
        };
        XHR.prototype.send = function () {
            const url = this.__bsubUrl || '';
            const key = bilibiliKey();
            if (PLAYER_API_RE.test(url)) {
                this.addEventListener('load', () => {
                    try {
                        if (key !== bilibiliKey()) return;
                        const type = this.responseType;
                        if (type && type !== 'text' && type !== 'json') return;
                        if (type === 'json') {
                            rememberPlayerJson( this.response);
                        } else if (this.responseText) {
                            rememberPlayerJson( JSON.parse(this.responseText));
                        }
                    } catch (e) { /* Ignore parsing errors. */ }
                }, { once: true });
            }
            return origSend.apply(this, arguments);
        };
    })();

    // ==================== 2. Video metadata ====================

    /** Read video BVID, AID, CID, title and part. */
    function getVideoInfo() {
        const info = { bvid: '', aid: null, cid: null, title: '', p: 1, totalP: 1 };

        info.bvid = currentBvid();

        const pStr = new URLSearchParams(location.search).get('p');
        if (pStr) info.p = parseInt(pStr, 10) || 1;

        const st = pageWindow.__INITIAL_STATE__;
        if (st) {
            // Regular video uploads
            const vd = st.videoData?.bvid === info.bvid ? st.videoData : null;
            if (vd) {
                if (vd.aid) info.aid = vd.aid;
                if (vd.bvid) info.bvid = vd.bvid;
                info.title = vd.title || info.title;
                if (Array.isArray(vd.pages) && vd.pages.length) {
                    info.totalP = vd.pages.length;
                    const page = vd.pages[info.p - 1] || vd.pages[0];
                    info.cid = page && page.cid;
                } else if (vd.cid) {
                    info.cid = vd.cid;
                }
            }
            // Series and films
            const ep = location.pathname.startsWith('/bangumi/') ? st.epInfo : null;
            if (ep) {
                if (ep.aid) info.aid = ep.aid;
                if (ep.cid) info.cid = ep.cid;
                if (ep.bvid) info.bvid = ep.bvid;
                const media = st.mediaInfo && st.mediaInfo.title;
                info.title = [media, ep.title].filter(Boolean).join(' ') || info.title;
            }
        }

        // Fallback to session capture only when it matches the current video.
        if (store.key === bilibiliKey()) {
            if (info.cid == null) info.cid = store.cid;
            if (info.aid == null) info.aid = store.aid;
            if (!info.bvid) info.bvid = store.bvid;
        }

        if (!info.title) {
            info.title = document.title.replace(/[_-]哔哩哔哩.*$/, '').trim();
        }
        return info;
    }

    /** Request subtitle tracks from the player API. */
    function verifiedApiSubs(json, info) {
        if (!matchesIdentity(json, info)) return [];
        const {bvid,cid,aid} = json.data;
        return (extractFromPlayerJson(json) || []).map(t=>({...t,identity:{bvid,cid,aid},source:'API'}));
    }

    async function queryPlayerApi(info) {
        if (!info.cid) return [];
        const params = new URLSearchParams();
        if (info.aid) params.set('aid', info.aid);
        if (info.bvid) params.set('bvid', info.bvid);
        params.set('cid', info.cid);

        const urls = [
            `https://api.bilibili.com/x/player/wbi/v2?${params}`,
            `https://api.bilibili.com/x/player/v2?${params}`,
        ];
        for (const u of urls) {
            try {
                const res = await pageWindow.fetch(u, { credentials: 'include' });
                const json = await res.json();
                const subs = verifiedApiSubs(json, info);
                if (subs.length) return subs;
            } catch (e) { /* Try the next endpoint. */ }
            // Fall back to GM requests when fetch fails.
            try {
                const text = await gmGet(u);
                const json = JSON.parse(text);
                const subs = verifiedApiSubs(json, info);
                if (subs.length) return subs;
            } catch (e) { /* Continue. */ }
        }
        return [];
    }

    /** GM_xmlhttpRequest fallback for cross-origin requests.*/
    function gmGet(url) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') return reject(new Error('无 GM_xmlhttpRequest'));
            GM_xmlhttpRequest({
                method: 'GET',
                url,
                timeout: 20000,
                onload: r => (r.status >= 200 && r.status < 400)
                    ? resolve(r.responseText)
                    : reject(new Error('HTTP ' + r.status)),
                onerror: () => reject(new Error('网络错误')),
                ontimeout: () => reject(new Error('请求超时')),
            });
        });
    }

    // ==================== 3. Subtitle parsing and conversion ====================

    /** Fetch subtitle JSON using page fetch, then GM fallback.*/
    async function fetchSubtitleJson(rawUrl) {
        const url = normalizeUrl(rawUrl);
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.hdslb.com')) throw new Error('Unsupported subtitle URL');
        try {
            const res = await pageWindow.fetch(url, { credentials: 'omit' });
            if (res.ok) return await res.json();
        } catch (e) { /* Use fallback. */ }
        const text = await gmGet(url);
        return JSON.parse(text);
    }

    /** Extract body from supported JSON structures. */
    function pickBody(json) {
        if (!json) return null;
        if (Array.isArray(json.body)) return json.body;
        if (json.data && Array.isArray(json.data.body)) return json.data.body;
        return null;
    }

    /** Trigger a browser download. */
    function download(filename, text, withBOM) {
        const content = (withBOM ? '\ufeff' : '') + text;
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            URL.revokeObjectURL(a.href);
            a.remove();
        }, 1500);
    }

    /** Identify AI subtitle tracks. */
    function isAiSub(item) {
        return /\/ai_subtitle\//.test(item.subtitle_url || '') || /^ai-/i.test(item.lan || '');
    }


    const bilibiliAdapter = {
        id: 'bilibili',
        key: bilibiliKey,
        selectVideo:()=>document.querySelector('.bpx-player-video-wrap video')||document.querySelector('video'),
        describe:info=>`${info.title} | ${info.bvid} | CID: ${info.cid} | P${info.p}`,
        capture:()=>`Network: ${store.list.length} tracks`,
        resetCapture:key=>{if(store.key!==key)Object.assign(store,{key:'',cid:null,aid:null,bvid:null,list:[]});},
        async getMedia(valid) {
            const bvid=currentBvid();
            if(!bvid) throw Error('Strict mode: hiện chỉ hỗ trợ video BV.');
            const part=Number(new URLSearchParams(location.search).get('p')||1);
            const j=JSON.parse(await gmGet('https://api.bilibili.com/x/web-interface/view?'+new URLSearchParams({bvid})));
            const page=j.data?.pages?.find(p=>Number(p.page)===part);
            if(j.code!==0 || j.data?.bvid!==bvid || !page?.cid)throw Error('Không xác minh được metadata video/Part');
            const info={bvid,aid:j.data.aid,cid:page.cid,duration:Number(page.duration),title:j.data.title,description:j.data.desc||'',tags:[],p:part};
            if (!valid()) throw Error('Stale media');
            try{const tagData=JSON.parse(await gmGet('https://api.bilibili.com/x/tag/archive/tags?'+new URLSearchParams({bvid})));if(tagData.code===0&&Array.isArray(tagData.data))info.tags=tagData.data.map(t=>t.tag_name).filter(Boolean).slice(0,20);}catch{}
            if(!valid())throw Error('Stale media');
            return info;
        },
        async getTracks(info, {key, valid, allowApi}) {
            const same = () => store.key === key && store.bvid===info.bvid && String(store.cid) === String(info.cid);
            let captured = same() ? store.list.slice() : [];
            let apiList = [];
            if (allowApi && !captured.length) apiList = await queryPlayerApi(info);
            if (!valid()) throw Error('Stale media');
            if (same()) captured = mergeSubs(store.list, captured);
            let tracks = mergeSubs(captured, apiList);
            tracks=tracks.filter(t=>t.identity?.bvid===info.bvid && String(t.identity.cid)===String(info.cid));
            return tracks;
        },
        async getCues(track, info) {
            if (!info || track?.identity?.bvid!==info.bvid || String(track.identity.cid)!==String(info.cid)) throw Error('Subtitle identity mismatch');
            const body=pickBody(await fetchSubtitleJson(track.subtitle_url));
            if(!body) throw Error('JSON body khong hop le');
            return body.map((s,id)=>({id,start:Number(s.from),end:Number(s.to),text:String(s.content||'').trim()}));
        }
    };


    // Native HTML5 subtitles, including open shadow roots.
    const genericAdapter = (()=>{
        const ids=new WeakMap(); let serial=0, selected=null;
        function videos(root=document){const out=[...root.querySelectorAll('video')];for(const el of root.querySelectorAll('*'))if(el.shadowRoot)out.push(...videos(el.shadowRoot));return out;}
        function selectVideo(){
            const list=videos().filter(v=>v.isConnected);
            const score=v=>{const r=v.getBoundingClientRect();const area=Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0));return area+(area&&!v.paused&&!v.ended?1e9:0);};
            list.sort((a,b)=>score(b)-score(a));
            if(selected&&list.includes(selected)&&!selected.paused&&!selected.ended&&score(selected)>0)return selected;
            selected=list.find(v=>score(v)>0)||null;return selected;
        }
        function identity(v){if(!v)return location.href+'|no-video';if(!ids.has(v))ids.set(v,++serial);return JSON.stringify([location.href,ids.get(v),v.currentSrc||v.src]);}

        // Capture only subtitle-shaped responses already requested by the page.
        const network=new Map(), MAX=5*1024*1024, MAX_TRACKS=24;
        let scope=location.href, boundKey=null, epoch=0;
        function syncScope(){if(scope!==location.href){scope=location.href;network.clear();boundKey=null;epoch++;}const v=selectVideo();if(v){const k=identity(v);if(boundKey&&boundKey!==k){network.clear();epoch++;}boundKey=k;}return epoch;}
        function candidate(url,type=''){return !/thumbnail|storyboard|sprite|thumb\.vtt|preview\.vtt/i.test(url)&&(/\.(vtt|srt)(?:[?#]|$)|subtitle|caption|timedtext|[?&](?:fmt|format)=(?:vtt|srt)/i.test(url)||/text\/vtt|subrip/i.test(type));}
        function parseTimedText(raw){
            const text=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
            if(/xywh=/i.test(text)||/X-TIMESTAMP-MAP/i.test(text))return [];
            const stamp=v=>{const a=v.replace(',','.').split(':').map(Number);return a.reduce((n,x)=>n*60+x,0);};
            const cues=[];
            for(const block of text.split(/\n[ \t]*\n/)){
                const lines=block.split('\n');if(/^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0]))continue;
                const i=lines.findIndex(l=>/^\s*(?:\d+:)?\d{2}:\d{2}[.,]\d{3}\s*-->/.test(l));
                if(i<0)continue;
                const match=lines[i].match(/^\s*((?:\d+:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d+:)?\d{2}:\d{2}[.,]\d{3})(?:\s|$)/);
                if(!match)continue;
                const start=stamp(match[1]),end=stamp(match[2]);
                const body=lines.slice(i+1).join('\n').replace(/<[^>]*>/g,'').replace(/&(?:amp|lt|gt|nbsp|lrm|rlm);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&nbsp;':' ','&lrm;':'','&rlm;':''})[x]).trim();
                if(Number.isFinite(start)&&Number.isFinite(end)&&end>start&&body)cues.push({id:cues.length,start,end,text:body});
            }
            return cues;
        }
        function accept(url,text,ticket){
            if(ticket!==syncScope()||typeof text!=='string'||text.length>MAX)return;
            const cues=parseTimedText(text);if(!cues.length)return;
            let label='Network subtitle',lan='und';try{const u=new URL(url,location.href);const part=decodeURIComponent(u.pathname.split('/').pop()||'');const l=u.searchParams.get('lang')||u.searchParams.get('language')||part.replace(/\.(srt|vtt)$/i,'');const map={english:'en',vietnamese:'vi',arabic:'ar',french:'fr',spanish:'es',chinese:'zh',japanese:'ja',korean:'ko',german:'de',turkish:'tr',czech:'cs'};lan=map[l.toLowerCase()]||(/^[a-z]{2,3}(?:-[a-z]{2})?$/i.test(l)?l:'und');label=lan==='und'?'Network subtitle':l;}catch{}
            const format=/^\uFEFF?\s*WEBVTT/i.test(text)||text.trimStart().startsWith('WEBVTT')?'VTT':'SRT';
            network.set(url,{lan,lan_doc:label+' · '+format,source:'Network '+format,cues});
            while(network.size>MAX_TRACKS)network.delete(network.keys().next().value);
        }
        if(!['www.bilibili.com','m.bilibili.com'].includes(location.hostname)){
            const fetch0=pageWindow.fetch;
            if(typeof fetch0==='function')pageWindow.fetch=function(...args){
                const ticket=syncScope();
                return fetch0.apply(this,args).then(res=>{
                    try{const url=res.url||args[0]?.url||String(args[0]),type=res.headers.get('content-type')||'';
                    if(res.ok&&candidate(url,type)&&Number(res.headers.get('content-length')||0)<=MAX){
                        const reader=res.clone().body?.getReader();
                        if(reader)(async()=>{let size=0,text='';const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done){accept(url,text+decoder.decode(),ticket);break;}size+=value.byteLength;if(size>MAX||ticket!==epoch){reader.cancel().catch(()=>{});break;}text+=decoder.decode(value,{stream:true});}}finally{reader.releaseLock();}})().catch(()=>{});
                    }}catch{}return res;
                });
            };
            const X=pageWindow.XMLHttpRequest,open=X?.prototype.open,send=X?.prototype.send,urls=new WeakMap();
            if(open&&send){X.prototype.open=function(method,url,...args){urls.set(this,String(url));return open.call(this,method,url,...args);};X.prototype.send=function(...args){const ticket=syncScope();this.addEventListener('load',async()=>{try{const url=this.responseURL||urls.get(this),type=this.getResponseHeader('content-type')||'';if(this.status<200||this.status>=300||!candidate(url,type))return;let text='';if(!this.responseType||this.responseType==='text')text=this.responseText;else if(this.responseType==='arraybuffer'&&this.response?.byteLength<=MAX)text=new TextDecoder().decode(this.response);else if(this.responseType==='blob'&&this.response?.size<=MAX)text=await this.response.text();accept(url,text,ticket);}catch{}},{once:true});return send.apply(this,args);};}
        }
        const trackList=v=>Array.from(v?.textTracks||[]).filter(t=>['subtitles','captions'].includes(t.kind));
        const clean=c=>{if(typeof c.getCueAsHTML==='function')return c.getCueAsHTML().textContent.trim();return String(c.text||'').trim();};
        return {
            id:'html5',selectVideo,describe:info=>info.title+' | Universal'+(window!==window.top?' · iframe':''),capture:()=>{syncScope();return trackList(selectVideo()).length+' native · '+network.size+' network tracks';},resetCapture:()=>syncScope(),key:()=>identity(selectVideo()),
            async getMedia(valid){const v=selectVideo();if(!v||!valid())throw Error('Không có video HTML5 đang hiển thị');return {key:identity(v),video:v,title:document.title,duration:v.duration,tags:[],description:''};},
            async getTracks(info,{valid}){for(let i=0;i<15&&!trackList(info.video).length&&!network.size;i++){if(!valid()||identity(selectVideo())!==info.key)throw Error('Stale media');await new Promise(r=>setTimeout(r,200));}if(!valid()||identity(selectVideo())!==info.key)throw Error('Stale media');syncScope();return [...trackList(info.video).map(t=>({lan:t.language,lan_doc:t.label,source:'HTML5',native:t,identity:info.key})),...Array.from(network.values(),t=>({...t,identity:info.key}))];},
            async getCues(track,info){syncScope();if(track.cues){if(track.identity!==info.key||identity(selectVideo())!==info.key)throw Error('Stale network track');return track.cues;}if(track.identity!==info.key||identity(selectVideo())!==info.key||!trackList(info.video).includes(track.native))throw Error('Stale track');const t=track.native,old=t.mode;try{if(old==='disabled')t.mode='hidden';for(let i=0;i<60&&!t.cues?.length;i++){await new Promise(r=>setTimeout(r,100));if(identity(selectVideo())!==info.key)throw Error('Stale media');}if(identity(selectVideo())!==info.key||!trackList(info.video).includes(t))throw Error('Stale track');return Array.from(t.cues||[],(c,id)=>({id,start:c.startTime,end:c.endTime,text:clean(c)}));}finally{if(old==='disabled'&&t.mode==='hidden')t.mode=old;}}
        };
    })();

    const siteAdapter=['www.bilibili.com','m.bilibili.com'].includes(location.hostname)?bilibiliAdapter:genericAdapter;
    function videoKey(){return siteAdapter.key();}

    // Vietnamese UI and timeline integration; subtitle core adapted from Tan-TanZi (MIT).
    let root, $, segments = [], tracks = [], voices = [], video, overlay;
    let generation = 0, enabled = false, last = -1, utterance = null;
    let route = videoKey(), busy = false, verified=null, mediaInfo=null, autoTimer=null;
    const synth = pageWindow.speechSynthesis;
    let sentences=[], cursor=0, active=null, hold=null, buffering=false, speedByVoice=new Map();
    const DEFAULT_API_BASE = "https://index-translate.bilibili.com/v1";
    const DEFAULT_MODEL = "Index-Translate-35B-A3B";
    const provider=id=>$(id)?.value||"index";
    const isIndex=p=>p==="index"||p==="index9";
    const modelFor=p=>p==="index9"?"Index-Translate-9B":DEFAULT_MODEL;
    const translations = new Map(), pending = new Map();
    // Independent OpenAI-compatible provider registry. Credentials never enter page storage.
    const customStorageKey='wv-custom-providers-v1';
    let customProviders=[];
    try{const saved=GM_getValue(customStorageKey,[]);if(Array.isArray(saved))customProviders=saved.filter(p=>p&&typeof p.id==='string'&&p.id.startsWith('custom:')&&typeof p.name==='string'&&typeof p.endpoint==='string'&&typeof p.model==='string');}catch{}
    const customFor=id=>customProviders.find(p=>p.id===id);
    const usesChat=p=>isIndex(p)||!!customFor(p);
    function customEndpoint(value){
        const u=new URL(value.trim());
        if(u.username||u.password||u.hash)throw Error('URL không được chứa thông tin đăng nhập hoặc fragment');
        if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('Dùng HTTPS hoặc HTTP localhost');
        u.pathname=u.pathname.replace(/\/+$/,'');
        if(!u.pathname.endsWith('/chat/completions'))u.pathname+=(u.pathname.endsWith('/v1')?'':'/v1')+'/chat/completions';
        return u.href;
    }
    function persistCustom(next){GM_setValue(customStorageKey,next);customProviders=next;}
    function installCustomProviderEditor(){
        const primary=$('primaryProvider'),fallback=$('fallbackProvider');
        const wrap=document.createElement('div');wrap.className='group';
        const make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
        const heading=make('b','Provider tùy chỉnh'),list=make('div'),add=make('button','+ Thêm Provider'),form=make('div'),msg=make('small');
        wrap.append(heading,list,add,form,msg);fallback.closest('label').after(wrap);
        form.hidden=true;
        const fields={};
        for(const [k,title,type,placeholder] of [['name','Tên','text','Ollama'],['endpoint','API Endpoint','url','http://localhost:11434/v1'],['apiKey','API Key (tùy chọn)','password',''],['model','Model','text','qwen3:4b']]){
            const label=make('label',title),input=make('input');input.type=type;input.placeholder=placeholder;input.autocomplete='off';input.style.width='100%';label.append(input);form.append(label);fields[k]=input;
        }
        const save=make('button','Lưu'),cancel=make('button','Hủy'),test=make('button','Test API');form.append(save,cancel,test);let editId='',testSeq=0,testHandle=null;
        function stopTest(){testSeq++;testHandle?.abort();testHandle=null;test.disabled=false;}
        function readDraft(){const name=fields.name.value.trim(),model=fields.model.value.trim(),apiKey=fields.apiKey.value.trim();if(!name||!model)throw Error('Nhập tên và model');if(name.length>80||model.length>200)throw Error('Tên hoặc model quá dài');if(customProviders.some(p=>p.id!==editId&&p.name.toLowerCase()===name.toLowerCase()))throw Error('Tên đã tồn tại');return {id:editId||'custom:'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9),name,endpoint:customEndpoint(fields.endpoint.value),apiKey,model,revision:Date.now()};}
        function refreshOptions(initial=false){for(const sel of [primary,fallback]){const current=initial?localStorage.getItem('bili-ai-'+sel.id):sel.value;for(const o of [...sel.options])if(o.value.startsWith('custom:'))o.remove();for(const p of customProviders)sel.add(new Option(p.name,p.id));sel.value=[...sel.options].some(o=>o.value===current)?current:sel===primary?'index':'stv';try{localStorage.setItem('bili-ai-'+sel.id,sel.value);}catch{}}}
        function refreshList(){list.replaceChildren();for(const p of customProviders){const row=make('div');row.style.cssText='display:flex;gap:5px;align-items:center;flex-wrap:wrap';const name=make('span',p.name+' · '+p.model);name.style.flex='1';const edit=make('button','Sửa'),del=make('button','Xóa');edit.onclick=()=>open(p);del.onclick=()=>{if(!confirm('Xóa provider '+p.name+'?'))return;try{persistCustom(customProviders.filter(x=>x.id!==p.id));if(editId===p.id)close();refreshOptions();refreshList();invalidateTranslation();stop();reposition();wake();}catch{msg.textContent='Không lưu được provider';}};row.append(name,edit,del);list.append(row);}}
        function open(p){stopTest();editId=p?.id||'';for(const k of Object.keys(fields))fields[k].value=p?.[k]||'';form.hidden=false;msg.textContent='';}
        function close(){stopTest();form.hidden=true;editId='';for(const f of Object.values(fields))f.value='';}
        add.onclick=()=>open();cancel.onclick=close;
        save.onclick=()=>{try{const p=readDraft(),next=customProviders.filter(x=>x.id!==p.id);next.push(p);persistCustom(next);refreshOptions();refreshList();close();invalidateTranslation();stop();reposition();wake();msg.textContent='Đã lưu '+p.name;}catch(e){msg.textContent=e.message;}};
        test.onclick=()=>{try{const p=readDraft();stopTest();const seq=testSeq;test.disabled=true;msg.textContent='Đang kiểm tra...';testHandle=requestCustomChat(p,'Translate Hello into Vietnamese. Return only the translation.',(err,text)=>{if(seq!==testSeq)return;test.disabled=false;msg.textContent=err?'Lỗi: '+err:'OK: '+String(text).slice(0,100);});}catch(e){msg.textContent=e.message;}};
        refreshOptions(true);refreshList();
    }
    function requestCustomChat(p,input,callback){
        let done=false,req,timer;const start=performance.now();
        const finish=(err,text=null,raw='')=>{if(done)return;done=true;clearTimeout(timer);const d={provider:p.id,latencyMs:Math.round(performance.now()-start),contextSent:false};callback(err,text,raw,d);};
        const headers={'Content-Type':'application/json'};if(p.apiKey)headers.Authorization='Bearer '+p.apiKey;
        const payload=JSON.stringify({model:p.model,messages:[{role:'user',content:input}],stream:false});
        timer=setTimeout(()=>{finish('Timeout');req?.abort?.();},31000);
        try{req=GM_xmlhttpRequest({method:'POST',url:p.endpoint,anonymous:true,redirect:'error',headers,data:payload,timeout:30000,onload:r=>{if(r.status<200||r.status>=300)return finish('HTTP '+r.status);try{const text=JSON.parse(r.responseText).choices?.[0]?.message?.content;if(typeof text!=='string'||!text.trim())throw Error('Invalid response');finish(null,text,text);}catch{finish('Invalid response');}},onerror:()=>finish('Network error'),ontimeout:()=>finish('Timeout'),onabort:()=>finish('Aborted')});}catch{finish('Request failed');}
        return {abort(){if(done)return;done=true;clearTimeout(timer);req?.abort?.();}};
    }

    const bufferDefaults={bufferMax:60,batchMax:15};
    const bufferConfig={...bufferDefaults,translationParallel:2,audioParallel:5,audioMB:64};
    function normalizeBuffer(){bufferConfig.batchMax=clamp(Math.round(bufferConfig.batchMax),1,15);bufferConfig.bufferMax=clamp(Math.round(bufferConfig.bufferMax),bufferConfig.batchMax,600);}
    try{const saved=JSON.parse(localStorage.getItem('bili-ai-buffer-unified')||'{}');for(const k of Object.keys(bufferDefaults))if(Number.isFinite(saved[k]))bufferConfig[k]=saved[k];}catch{}
    normalizeBuffer();
    const refillThreshold=()=>bufferConfig.bufferMax-bufferConfig.batchMax;
    let bufferEnd=-1;
    function bufferWindow(start,total,end,max,batch){return end<start||end-start<=max-batch?Math.min(total,start+max):Math.min(total,end,start+max);}
    function sharedEnd(start){bufferEnd=bufferWindow(start,sentences.length,bufferEnd,bufferConfig.bufferMax,bufferConfig.batchMax);return bufferEnd;}
    const cacheLimit=()=>bufferConfig.audioMB*1048576;
    const spokenKeys=new Set();
    let measuredAhead=0, readyCount=0, missingCount=0, bufferCues=0, ramHits=0, apiTranslated=0;
    function remember(k,v){translations.set(k,v);if(translations.size>10000)translations.delete(translations.keys().next().value);}
    let translationEpoch=0, translationError='';
    function invalidateTranslation(){translationEpoch++;bufferEnd=-1;retryCues.clear();keyMemo=new WeakMap();nextTranslation=nextAudio=nextMetrics=0;cancelAudioJobs();readyCount=missingCount=bufferCues=measuredAhead=0;for(const r of new Set(pending.values()))r.abort();pending.clear();translationError='';}
    const contextDefaults={auto:true,prev:5,next:3,style:'auto',};
    let contextConfig=structuredClone(contextDefaults);
    try{const saved=JSON.parse(localStorage.getItem('bili-ai-context-v042')||localStorage.getItem('bili-ai-context')||'null');if(saved)for(const k of Object.keys(contextDefaults))if(k in saved)contextConfig[k]=saved[k];if(!localStorage.getItem('bili-ai-context-v042'))Object.assign(contextConfig,{prev:5,next:3});}catch{}
    let batchRequests=0,singleRequests=0,batchFallbacks=0;
    function minRate(){return clamp(Number($('minRate').value)||.8,.5,2);}
    function maxRate(){return clamp(Number($('rate').value)||1.5,minRate(),2);}
    const promptDefaults={single:'Translate only target dialogue into natural Vietnamese. Use preferred terms and context.',batch:'Translate each TARGET line into concise, natural Vietnamese for dubbing. Preserve meaning, names, numbers, negation and preferred terminology. Use context only as reference.'};
    let prompts={...promptDefaults};try{const saved=JSON.parse(localStorage.getItem('bili-ai-prompts')||'{}');for(const k of Object.keys(promptDefaults))if(typeof saved[k]==='string')prompts[k]=saved[k];localStorage.setItem('bili-ai-prompts',JSON.stringify(prompts));}catch{}
    const inspector=[];
    function inspect(entry){inspector.unshift({time:new Date().toISOString(),...entry});if(inspector.length>100)inspector.pop();renderInspector();}
    function renderInspector(){if(!$ || !$('inspectList') || $('inspectList').closest('[data-pane]').hidden || $('body').hidden)return;const sel=$('inspectList'),old=sel.value;sel.replaceChildren();inspector.forEach((e,i)=>{const f=$('inspectFilter').value;if(f==='all'||(f==='error'&&e.status!=='OK')||f===e.type)sel.add(new Option(e.time.slice(11,19)+' | '+e.type+' | '+(e.provider||'')+' | '+e.status,String(i)));});if([...sel.options].some(o=>o.value===old))sel.value=old;else sel.selectedIndex=0;showInspection();}
    function showInspection(){const e=$('inspectList').selectedIndex<0?null:inspector[Number($('inspectList').value)];$('inspectDetail').textContent=e?JSON.stringify(e,null,2):'Chưa có request';const out=$('inspectSummary');out.replaceChildren();if(!e){out.textContent='Chưa có request';return;}const add=(parent,tag,text)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;};add(out,'b',e.status+(e.latencyMs!=null?' · '+e.latencyMs+' ms':''));if(e.targets){add(out,'small',(e.parsed||[]).filter(Boolean).length+'/'+e.targets.length+' câu');e.targets.forEach((t,i)=>{const row=add(out,'div','');row.className='inspectRow';add(row,'small','#'+t.id+' · '+t.text);add(row,'div',e.parsed?.[i]||'Chưa có bản dịch');});}}
    function cleanTranslation(v){if(typeof v!=='string')return null;v=v.trim();if(!v)return null;try{const x=JSON.parse(v);if(typeof x==='string')v=x.trim();else return null;}catch{}if(!v||/[\[\{]\s*["']?\d+["']?\s*[\]:：]|["']\s*:\s*["']|^\s*[\[\{]|```|^\s*\d+\s*[:：.]\s/.test(v)||/[\]}]\s*,?\s*$/.test(v))return null;return v;}
    const formatCounts={Tagged:0,JSON:0,NDJSON:0,Invalid:0};
    function parseBatch(raw,group,diagnostics={}){
        const allowed=new Set(group.map(x=>x.contextIndex)),map=new Map(),seen=new Set();
        const put=(id,text)=>{if(!/^\d+$/.test(String(id)))return;id=Number(id);if(!allowed.has(id)){(diagnostics.unexpected??=[]).push(id);return;}if(seen.has(id)){(diagnostics.duplicate??=[]).push(id);map.delete(id);return;}seen.add(id);const v=cleanTranslation(text);if(v)map.set(id,v);else (diagnostics.invalid??=[]).push(id);};
        const accept=x=>{if(Array.isArray(x)){for(const v of x)accept(v);}else if(x&&typeof x==='object'){if(Object.hasOwn(x,'id'))put(x.id,x.text??x.translation);else for(const [id,v] of Object.entries(x))put(id,typeof v==='object'&&v?v.text??v.translation:v);}};
        const clean=raw.trim().replace(/^```(?:json|text|ndjson)?\s*\n/i,'').replace(/\n\s*```$/,'');
        let format='Invalid',obj,parsed=false;try{obj=JSON.parse(clean);parsed=true;}catch{}
        if(parsed){format='JSON';accept(obj);}
        else if(clean.startsWith('{')){
            // Scan complete top-level objects, respecting quoted braces and escapes.
            let depth=0,start=-1,quoted=false,escape=false,bad=false;const objects=[];
            for(let i=0;i<clean.length;i++){const ch=clean[i];if(depth===0){if(/\s/.test(ch))continue;if(ch!=='{'){bad=true;break;}start=i;depth=1;continue;}if(quoted){if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch==='"')quoted=false;continue;}if(ch==='"')quoted=true;else if(ch==='{')depth++;else if(ch==='}'&&--depth===0){try{objects.push(JSON.parse(clean.slice(start,i+1)));}catch{bad=true;break;}}}
            if(!bad&&depth===0&&objects.length){format='NDJSON';objects.forEach(accept);}
        }else{
            let id=null,lines=[];const flush=()=>{if(id!==null)put(id,lines.join('\n'));};
            for(const line of clean.split(/\r?\n/)){const m=line.match(/^\s*(?:\[(\d+)\]\s*[:：]?|(\d+)\s*[:：])\s*(.*)$/);if(m){flush();id=Number(m[1]??m[2]);lines=[m[3]];}else if(id!==null)lines.push(line);}flush();if(seen.size)format='Tagged';
        }
        diagnostics.format=map.size?format:'Invalid';formatCounts[diagnostics.format]++;
        diagnostics.missing=group.filter(x=>!map.has(x.contextIndex)).map(x=>x.contextIndex);return group.map(x=>map.get(x.contextIndex)??null);
    }
    function plainContext(data){
        const styleHints={xianxia:'Use natural Vietnamese fantasy terminology and appropriate kinship titles; avoid modern slang.',wuxia:'Use Vietnamese martial-arts terminology and appropriate forms of address.',historical:'Use period-appropriate Vietnamese forms of address; avoid modern slang.',modern:'Use natural contemporary Vietnamese.',technical:'Preserve technical terminology.',literal:'Stay close to the source.',auto:'Match the setting and character relationships.'};
        const m=data.metadata||{};return ['STYLE: '+data.style+' — '+(styleHints[data.style]||styleHints.auto),'TITLE: '+(m.title||''),'TAGS: '+(m.tags||[]).join(', '),'DESCRIPTION: '+(m.description||''),'PREVIOUS CONTEXT (reference only):',...(data.previous||[]),'PREVIOUS TRANSLATIONS (reference only):',...(data.previousTranslated||[]).map(x=>x.source+' => '+x.target),'NEXT CONTEXT (reference only):',...(data.next||[])].join('\n');
    }
    function contextData(group){
        const cfg=contextConfig,i=group[0].contextIndex,j=group[group.length-1].contextIndex;
        const before=sentences.slice(Math.max(0,i-cfg.prev),i);
        const previous=before.map(x=>x.text), next=sentences.slice(j+1,j+1+cfg.next).map(x=>x.text);
        const metadata=cfg.auto?{title:mediaInfo?.title||'',tags:mediaInfo?.tags||[],description:(mediaInfo?.description||'').slice(0,600)}:{};
        return {metadata,previous,next,style:cfg.style};
    }
    let keyMemo=new WeakMap();
    function translationKey(c){const hit=keyMemo.get(c);if(hit!==undefined)return hit;const key=JSON.stringify([provider('primaryProvider'),provider('fallbackProvider'),$('fallbackEnabled').checked,DEFAULT_MODEL,customFor(provider('primaryProvider'))?.revision,customFor(provider('fallbackProvider'))?.revision,mediaInfo?.key,tracks[Number($('tracks').value)]?.lan,c.contextIndex,c.text,(usesChat(provider('primaryProvider'))||($('fallbackEnabled').checked&&usesChat(provider('fallbackProvider'))))?[contextData([c]),prompts.single,prompts.batch]:null]);keyMemo.set(c,key);return key;}
    function translatedContext(c){return sentences.slice(Math.max(0,c.contextIndex-3),c.contextIndex).map(x=>({source:x.text,target:translations.get(translationKey(x))})).filter(x=>x.target);}
    function applyContext(){
        contextConfig={auto:$('contextAuto').checked,prev:Number($('contextPrev').value),next:Number($('contextNext').value),style:$('contextStyle').value};
        invalidateTranslation();stop();reposition();try{localStorage.setItem('bili-ai-context-v042',JSON.stringify(contextConfig));}catch{}$('contextStatus').textContent='Đã lưu context';
    }
    const providerSamples={};const retryCues=new Map();
    function sample(name,ms){const a=providerSamples[name]||(providerSamples[name]=[]);a.push(ms);if(a.length>500)a.shift();}
    function routeProviders(main,fallback,on){return on&&main!==fallback?[main,fallback]:[main];}
    function requestProvider(p,input,callback){
        const custom=customFor(p);if(custom)return requestCustomChat(custom,input,callback);if(!['index','index9','stv'].includes(p)){callback('Unknown provider',null,'',{provider:p});return {abort(){}};}
        const index=isIndex(p),timeout=index?20000:3000,start=performance.now();
        const payload=index?JSON.stringify({model:modelFor(p),messages:[{role:'user',content:input}],stream:false}):new URLSearchParams({ajax:'trans',content:input}).toString();
        const diagnostics={provider:p,requestPayload:payload,contextSent:false};
        let done=false,req;
        const finish=(err,text=null,raw='')=>{if(done)return;done=true;clearTimeout(timer);diagnostics.latencyMs=Math.round(performance.now()-start);sample(p,diagnostics.latencyMs);callback(err,text,raw,diagnostics);};
        const timer=setTimeout(()=>{finish('Timeout');req?.abort?.();},timeout+1000);
        try{req=GM_xmlhttpRequest({method:'POST',url:index?DEFAULT_API_BASE+'/chat/completions':'https://sangtacviet.com/index.php?ngmar=trans&langhint=chinese',anonymous:true,headers:{'Content-Type':index?'application/json':'application/x-www-form-urlencoded'},data:payload,timeout,onload:r=>{
            const raw=String(r.responseText||'');if(r.status<200||r.status>=300)return finish('HTTP '+r.status,null,raw);
            let text;try{text=index?JSON.parse(raw).choices?.[0]?.message?.content:raw;if(typeof text!=='string'||!text.trim()||/<\/?(?:html|body|script)\b/i.test(text))throw Error('Invalid response');}catch(e){return finish(e.message,null,raw);}finish(null,text,raw);
        },onerror:()=>finish('Network error'),ontimeout:()=>finish('Timeout'),onabort:()=>finish('Aborted')});}catch(e){finish(String(e));}
        return {abort(){if(done)return;done=true;clearTimeout(timer);req?.abort?.();}};
    }
    function providerBatch(p,group,prompt,callback){
        const index=usesChat(p),input=index?prompt:group.map(c=>'['+c.contextIndex+'] '+c.text.replace(/\s+/g,' ')).join('\n');
        return requestProvider(p,input,(err,text,raw,d)=>{d.contextSent=index&&!!prompt?.includes('PREVIOUS CONTEXT (reference only):');let values=[];if(!err){try{values=index&&group.length===1?[cleanTranslation(text)]:parseBatch(text,group,d);if(!values.some(Boolean))err='No valid IDs';}catch(e){err=e.message;}}callback(err,values,raw,d);});
    }
    function translate(c,size=1){
        if(!c||!verified||verified.key!==videoKey()||new Set(pending.values()).size>=bufferConfig.translationParallel)return;
        const now=Date.now(),eligible=x=>{const k=translationKey(x);return !translations.has(k)&&!pending.has(k)&&(retryCues.get(k)||0)<=now;};if(!eligible(c))return;
        const group=sentences.slice(c.contextIndex,Math.max(c.contextIndex+1,sharedEnd(cueStart(video.currentTime)))).filter(eligible).slice(0,Math.min(size,bufferConfig.batchMax));if(!group.length)return;
        const epoch=translationEpoch,route=videoKey(),keys=group.map(translationKey),job={abort:null};keys.forEach(k=>pending.set(k,job));
        const valid=()=>epoch===translationEpoch&&route===videoKey()&&verified?.key===route;let handles=[],closed=false;job.abort=()=>{closed=true;handles.forEach(h=>h.abort());};
        const providers=routeProviders(provider('primaryProvider'),provider('fallbackProvider'),$('fallbackEnabled').checked);let remaining=group.slice();
        const release=()=>{closed=true;handles.forEach(h=>h.abort());keys.forEach(k=>{if(pending.get(k)===job)pending.delete(k);if(!translations.has(k))retryCues.set(k,Date.now()+3000);});nextAudio=nextTranslation=0;wake();};
        const run=(i)=>{if(closed||!valid())return;if(!remaining.length||i>=providers.length){release();return;}const g=remaining.slice(),p=providers[i],multi=g.length>1;
            const prompt=usesChat(p)?(multi?prompts.batch+'\nReturn one [id] translation per line. No commentary.':prompts.single+'\nReturn only translated dialogue.')+'\n'+plainContext({...contextData(g),previousTranslated:translatedContext(g[0])})+'\nTARGET:\n'+(multi?g.map(x=>'['+x.contextIndex+'] '+x.text).join('\n'):g[0].text):null;
            if(i>0)batchFallbacks++;else if(multi)batchRequests++;else singleRequests++;
            const h=providerBatch(p,g,prompt,(err,values,raw,diagnostics)=>{if(closed||!valid())return;inspect({type:multi?'Batch':'Single',status:err|| (values.filter(Boolean).length===g.length?'OK':'Partial'),provider:p,video:route,latencyMs:diagnostics.latencyMs,prompt:usesChat(p)?prompt:null,requestPayload:diagnostics.requestPayload,contextSent:diagnostics.contextSent,response:raw,parsed:values,targets:g.map(x=>({id:x.contextIndex,text:x.text})),diagnostics});g.forEach((x,j)=>{const v=values[j],k=translationKey(x);if(v&&!translations.has(k)){remember(k,v);apiTranslated++;}});remaining=remaining.filter(x=>!translations.has(translationKey(x)));if(err)translationError=err;else translationError='';run(i+1);});handles.push(h);
        };run(0);
    }
    function cueStart(t){let i=Math.min(active?.contextIndex??cursor,sentences.length);while(i<sentences.length&&sentences[i].end<=t)i++;return i;}
    function prefetch(t){
        if(!$('translate').checked){bufferCues=readyCount=missingCount=0;return;}
        const start=cueStart(t),window=sentences.slice(start,sharedEnd(start));measuredAhead=window.length;
        const keys=window.map(translationKey);
        let ready=0;while(ready<keys.length&&translations.has(keys[ready]))ready++;
        bufferCues=ready;
        readyCount=keys.filter(k=>translations.has(k)).length;missingCount=keys.length-readyCount;
        if(!missingCount)return;
        const size=bufferConfig.batchMax;
        for(let j=0;j<window.length&&new Set(pending.values()).size<bufferConfig.translationParallel;j++){
            const k=keys[j];if(translations.has(k)||pending.has(k))continue;
            translate(window[j],size);
        }
    }
    const ttsStore='wv-tts-providers-v1';
    let customTts=[];try{const v=GM_getValue(ttsStore,[]);if(Array.isArray(v))customTts=v.filter(x=>x&&typeof x.id==='string'&&typeof x.endpoint==='string');}catch{}
    const currentTts=()=>customTts.find(p=>p.id===$('engine').value);
    function ttsEndpoint(p){const u=new URL(p.endpoint);if(u.username||u.password||u.hash||!(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('Dùng HTTPS hoặc HTTP localhost');if(p.type==='openai'){u.pathname=u.pathname.replace(/\/+$/,'');if(!u.pathname.endsWith('/audio/speech'))u.pathname+=(u.pathname.endsWith('/v1')?'':'/v1')+'/audio/speech';}return u.href;}
    function ttsTemplate(v,vars){if(typeof v==='string')return v.replace(/\{\{(text|voice|model|speed)\}\}/g,(_,k)=>String(vars[k]));if(Array.isArray(v))return v.map(x=>ttsTemplate(x,vars));if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,ttsTemplate(x,vars)]));return v;}
    function customTtsAudio(p,text,signal){return new Promise((resolve,reject)=>{
        let req,done=false;const finish=(err,blob)=>{if(done)return;done=true;signal?.removeEventListener('abort',abort);err?reject(Error(err)):resolve(blob);};const abort=()=>{finish('Aborted');req?.abort?.();};
        if(signal?.aborted)return abort();signal?.addEventListener('abort',abort,{once:true});
        try{const headers={'Content-Type':'application/json'};if(p.apiKey)headers.Authorization='Bearer '+p.apiKey;
        const vars={text,voice:p.voice,model:p.model,speed:1},body=p.type==='openai'?{model:p.model,input:text,voice:p.voice,response_format:p.format||'mp3',speed:1}:ttsTemplate(JSON.parse(p.template),vars);
        req=GM_xmlhttpRequest({method:'POST',url:ttsEndpoint(p),headers,data:JSON.stringify(body),anonymous:true,redirect:'error',responseType:'arraybuffer',timeout:18000,onload:r=>{if(r.status<200||r.status>=300)return finish('HTTP '+r.status);const b=r.response;if(!(b instanceof ArrayBuffer)||!b.byteLength||b.byteLength>32*1024*1024)return finish('Invalid audio');finish(null,new Blob([b],{type:p.format==='wav'?'audio/wav':p.format==='opus'?'audio/ogg':'audio/mpeg'}));},onerror:()=>finish('Network error'),ontimeout:()=>finish('Timeout'),onabort:()=>finish('Aborted')});}catch(e){finish(e.message);}
    });}
    function refreshTtsVoiceUI(){const p=currentTts(),edge=$('engine').value==='edge'&&voiceLanguage()==='vi';$('edgeVoice').hidden=!edge;$('voices').hidden=!!p||edge;const voice=$('customTtsVoice');if(voice){voice.hidden=!p;voice.textContent=p?'Giọng: '+p.voice:'';}const fallback=$('speechFallback').closest('label');if(fallback)fallback.hidden=!p&&!edge;if(p)$('voiceStatus').textContent=p.name+' · '+p.voice;else if(edge)$('voiceStatus').textContent='Edge TTS · '+$('edgeVoice').selectedOptions[0]?.textContent;}
    function installCustomTtsEditor(voiceTest){
        const engine=$('engine'),wrap=document.createElement('div');wrap.className='group';const make=(t,v)=>{const e=document.createElement(t);if(v)e.textContent=v;return e;};
        const voice=make('small');voice.id='customTtsVoice';engine.after(voice);
        const add=make('button','+ TTS Provider'),list=make('div'),form=make('div'),statusLine=make('small');wrap.append(add,list,form,statusLine);engine.closest('.group').after(wrap);form.hidden=true;
        const fields={};for(const [k,title,type,initial] of [['name','Tên Provider','text',''],['type','Giao thức','select','openai'],['endpoint','API Endpoint','url',''],['apiKey','API Key (tùy chọn)','password',''],['model','Model','text',''],['voice','Voice ID','text',''],['format','Audio','select','mp3'],['template','JSON Body (HTTP)','textarea','{"text":"{{text}}","voice":"{{voice}}"}']]){
            const l=make('label',title),f=make(type==='select'?'select':type==='textarea'?'textarea':'input');if(type==='select'){for(const [v,n] of (k==='type'?[['openai','OpenAI-compatible'],['http','Custom HTTP · Binary audio']]:[['mp3','MP3'],['wav','WAV'],['opus','Opus']]))f.add(new Option(n,v));}else if(type!=='textarea'){f.type=type;f.autocomplete='off';}f.value=initial;f.style.width='100%';l.append(f);form.append(l);fields[k]=f;
        }
        let edit='',testCtrl=null,testAudio=null,testUrl=null;
        const save=make('button','Lưu'),cancel=make('button','Hủy');form.append(save,cancel);
        function syncFields(){fields.template.closest('label').hidden=fields.type.value!=='http';}
        fields.type.onchange=syncFields;
        function stopTest(){testCtrl?.abort();testCtrl=null;if(testAudio){testAudio.pause();testAudio=null;}if(testUrl){URL.revokeObjectURL(testUrl);testUrl=null;}}
        function options(initial=false){let selected=engine.value;if(initial)try{selected=localStorage.getItem('bili-ai-engine')||selected;}catch{}for(const o of [...engine.options])if(o.value.startsWith('tts:'))o.remove();for(const p of customTts)engine.add(new Option(p.name,p.id));engine.value=[...engine.options].some(o=>o.value===selected)?selected:'system';if(engine.value==='speech')engine.value='system';}
        function apply(){try{localStorage.setItem('bili-ai-engine',engine.value);}catch{}edgeCooldownUntil=0;cancelAudioJobs();stop();reposition();loadVoices();wake();}
        function persist(next){GM_setValue(ttsStore,next);customTts=next;}
        function open(p){stopTest();edit=p?.id||'';for(const k of Object.keys(fields))fields[k].value=p?.[k]??({type:'openai',format:'mp3',template:'{"text":"{{text}}","voice":"{{voice}}"}'}[k]||'');form.hidden=false;syncFields();}
        function close(){form.hidden=true;edit='';fields.apiKey.value='';}
        function render(){list.replaceChildren();for(const p of customTts){const row=make('div'),n=make('span',p.name+' · '+p.voice),e=make('button','Sửa'),d=make('button','Xóa');e.onclick=()=>open(p);d.onclick=()=>{if(!confirm('Xóa '+p.name+'?'))return;try{persist(customTts.filter(x=>x.id!==p.id));close();options();render();apply();}catch{statusLine.textContent='Không lưu được';}};row.append(n,e,d);list.append(row);}}
        add.onclick=()=>open();cancel.onclick=close;
        save.onclick=()=>{try{const p=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value.trim()]));if(!p.name||!p.voice||p.type==='openai'&&!p.model)throw Error('Nhập tên, voice và model (OpenAI)');p.endpoint=ttsEndpoint(p);if(p.type==='http')JSON.parse(p.template);p.id=edit||'tts:'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);p.revision=Date.now();persist([...customTts.filter(x=>x.id!==p.id),p]);options();engine.value=p.id;close();render();apply();statusLine.textContent='Đã lưu';}catch(e){statusLine.textContent=e.message;}};
        const systemTest=voiceTest.onclick;voiceTest.textContent='Nghe thử';voiceTest.onclick=async()=>{stopTest();if(enabled||active){statusLine.textContent='Tắt TTS trước khi nghe thử';return;}if(!currentTts()&&!edgeEnabled()){systemTest();return;}const ctrl=new AbortController();testCtrl=ctrl;try{statusLine.textContent='Đang tạo audio...';const text=voiceLanguage()==='vi'?'Xin chào, đây là giọng đọc thử.':'Hello, this is a voice test.';let blob;const p=currentTts();if(p)blob=await customTtsAudio(p,text,ctrl.signal);else{const lib=typeof EdgeTTS!=='undefined'?EdgeTTS:pageWindow.EdgeTTS;const r=await new lib().generate(text,$('edgeVoice').value,{rate:'0%',outputFormat:'audio-24khz-48kbitrate-mono-mp3',signal:ctrl.signal});blob=new Blob([r.audio],{type:'audio/mpeg'});}if(ctrl.signal.aborted)return;testUrl=URL.createObjectURL(blob);testAudio=new Audio(testUrl);testAudio.volume=ttsVolume;testAudio.onended=()=>stopTest();await testAudio.play();statusLine.textContent='Đang đọc thử';}catch(e){if(!ctrl.signal.aborted)statusLine.textContent=e.message;}};
        engine.addEventListener('change',stopTest);$('ttsToggle').addEventListener('click',stopTest);options(true);render();refreshTtsVoiceUI();
    }

    let decodeContext=null;
    const audioCache=new Map(), audioJobs=new Map(), audioFailures=new Map();
    let audioEpoch=0,audioBytes=0,audioPlayer=null,audioUrl=null,audioHits=0,audioErrors=0,audioUnderruns=0,audioLatency=0,audioDuration=0,audioGenerated=0,audioWait=0;
    let edgeCooldownUntil=0;
    const edgeEnabled=()=> !!currentTts()||$('engine').value==='edge' && voiceLanguage()==='vi';
    function audioKey(c,text){return JSON.stringify([mediaInfo?.key,c.start,c.end,$('engine').value,currentTts()?.revision,currentTts()?.voice,$('edgeVoice').value,text]);}
    function cancelAudioJobs(){audioEpoch++;for(const j of audioJobs.values())j.abort();audioJobs.clear();audioFailures.clear();audioWait=0;}
    function clearAudioPlayer(){if(audioPlayer){audioPlayer.onended=audioPlayer.onerror=null;audioPlayer.pause();audioPlayer.removeAttribute('src');audioPlayer.load();audioPlayer=null;}if(audioUrl){URL.revokeObjectURL(audioUrl);audioUrl=null;}}
    let speedHold=null, preferredRate=null, videoVolume=null, ttsVolume=1;
    try{for(const k of ['video','tts']){const raw=localStorage.getItem('bili-ai-'+k+'-volume');if(raw!==null&&Number.isFinite(Number(raw))){if(k==='video')videoVolume=clamp(Number(raw),0,1);else ttsVolume=clamp(Number(raw),0,1);}}}catch{}
    function renderVolumes(){if(!$||!$('videoVolume'))return;const v=$('videoVolume'),t=$('ttsVolume');v.disabled=!video;v.value=String(Math.round((video?.volume??videoVolume??1)*100));t.value=String(Math.round(ttsVolume*100));$('videoVolumeOut').textContent=v.value+'%';$('ttsVolumeOut').textContent=t.value+'%';}
    function onVideoVolumeChange(){if(video){videoVolume=video.volume;try{localStorage.setItem('bili-ai-video-volume',String(videoVolume));}catch{}}renderVolumes();}
    try{const r=Number(localStorage.getItem('bili-ai-video-rate'));if(r>=.5&&r<=2)preferredRate=r;}catch{}
    function saveVideoRate(r){preferredRate=r;try{localStorage.setItem('bili-ai-video-rate',String(r));}catch{}}
    function formatVideoTime(t){if(!Number.isFinite(t)||t<0)return '--:--';const n=Math.floor(t);return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');}
    function renderVideoControls(){if(!$||!$('videoPlay'))return;const p=$('videoPlay'),r=$('videoRate'),t=$('videoTime');const playing=!!video&&!video.paused&&!video.ended,rate=preferredRate??video?.playbackRate??1;p.disabled=!video;r.disabled=!video;if(![...r.options].some(o=>Number(o.value)===rate))r.add(new Option(rate+'x',String(rate)));r.value=String(rate);const label=playing?'Pause':'Play';p.title=label;p.setAttribute('aria-label',label);p.textContent=playing?'Ⅱ':'▶';const time=formatVideoTime(video?.currentTime)+' / '+formatVideoTime(video?.duration);if(t.textContent!==time)t.textContent=time;}
    const baseVideoRate=()=>speedHold&&speedHold.video===video?speedHold.base:(video?.playbackRate||1);
    const videoFloor=()=> $('adaptiveRate').checked?clamp(Number($('videoFloor').value)||80,50,100)/100:1;
    function adaptVideo(c,t,duration){
        const base=baseVideoRate(), slot=Math.max(0,c.end-Math.max(t,c.start));
        const target=Math.min(base,Math.max(base*videoFloor(),slot*maxRate()/Math.max(.001,duration)));
        if(target>=base-.005){restoreVideoRate();return;}
        if(!speedHold)speedHold={video,base,applied:target};
        speedHold.applied=target;video.playbackRate=target;
    }
    function restoreVideoRate(){const h=speedHold;speedHold=null;if(h&&Math.abs(h.video.playbackRate-h.applied)<.005)h.video.playbackRate=h.base;}
    function onVideoRateChange(){if(!video)return;if(speedHold&&Math.abs(video.playbackRate-speedHold.applied)>=.005)speedHold=null;if(!speedHold&&Math.abs(video.playbackRate-(preferredRate??1))>=.005)saveVideoRate(video.playbackRate);renderVideoControls();wake();}
    function requestAudio(c,text){const k=audioKey(c,text);if(Date.now()<edgeCooldownUntil||audioCache.has(k)||audioJobs.has(k)||audioJobs.size>=bufferConfig.audioParallel||(audioFailures.get(k)?.until||0)>Date.now())return;
        const epoch=audioEpoch,ctrl=new AbortController(),start=performance.now();audioJobs.set(k,ctrl);
        let timer;const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{ctrl.abort();reject(Error("TTS hard timeout"));},20000);});
        (async()=>{try{const lib=typeof EdgeTTS!=='undefined'?EdgeTTS:pageWindow.EdgeTTS; if(!lib&&!currentTts())throw Error('EdgeTTS library unavailable');
            const p=currentTts();const result=await Promise.race([deadline,p?customTtsAudio(p,text,ctrl.signal):new lib().generate(text,$('edgeVoice').value,{rate:'0%',outputFormat:'audio-24khz-48kbitrate-mono-mp3',signal:ctrl.signal})]);
            if(ctrl.signal.aborted||epoch!==audioEpoch)return;
            const blob=result instanceof Blob?result:new Blob([result.audio],{type:'audio/mpeg'});if(!blob.size)throw Error('Empty audio');
            const ac=decodeContext||(decodeContext=new AudioContext());const decoded=await Promise.race([deadline,ac.decodeAudioData(await blob.arrayBuffer())]);const duration=decoded.duration;
            if(epoch!==audioEpoch||ctrl.signal.aborted)return;
            if(blob.size>cacheLimit())throw Error('Audio too large');
            while(audioBytes+blob.size>cacheLimit()&&audioCache.size){const old=audioCache.keys().next().value;audioBytes-=audioCache.get(old).blob.size;audioCache.delete(old);}
            audioCache.set(k,{blob,duration,end:c.end,media:videoKey(),played:false});audioBytes+=blob.size;audioGenerated++;audioLatency+=performance.now()-start;audioDuration+=duration;audioFailures.delete(k);nextAudio=0;
        }catch(e){if(epoch===audioEpoch){audioErrors++;if(/websocket|network|timeout|socket/i.test(String(e)))edgeCooldownUntil=Date.now()+30000;const count=(audioFailures.get(k)?.count||0)+1;audioFailures.set(k,{count,until:Date.now()+(count>=3?60000:2000)});console.warn('[Web Voice-over] Audio TTS',e);}}finally{clearTimeout(timer);if(audioJobs.get(k)===ctrl){audioJobs.delete(k);nextAudio=0;wake();}}})();
    }
    function audioPrefetch(t){if(!edgeEnabled()){ $('audioStats').textContent='Audio buffer đang tắt';return;}
        const start=cueStart(t),limit=sharedEnd(start);
        let first=null;
        for(let i=start;i<limit;i++){const c=sentences[i];if(c.end<=t)continue;const text=$('translate').checked?translations.get(translationKey(c)):c.text;const a=text&&audioCache.get(audioKey(c,text));if(!a){if(first===null)first=i-start;if(text)requestAudio(c,text);}}
        const continuous=first??(limit-start);
        $('audioStats').textContent=`Audio buffer: ${continuous} / ${bufferCapacity(start)} cue | Pending: ${audioJobs.size} | RAM: ${(audioBytes/1048576).toFixed(2)} / ${bufferConfig.audioMB} MB`;
    }
    let lastSyncRate=1;
    function updateSync(t,rate=lastSyncRate){lastSyncRate=rate;const lag=active?Math.max(0,t-active.end):0;const text=`TTS lag: ${lag.toFixed(1)}s | ${rate.toFixed(2)}x | Video: ${(video?.playbackRate||1).toFixed(2)}x`;if($('sync').textContent!==text)$('sync').textContent=text;}
    function playCached(c,a,t){cursor++;active=c;if(a.played)audioHits++;a.played=true;audioUrl=URL.createObjectURL(a.blob);const p=new Audio(audioUrl);audioPlayer=p;p.volume=ttsVolume;p.preservesPitch=true;adaptVideo(c,t,a.duration);p.playbackRate=clamp(a.duration/Math.max(.25,(c.end-Math.max(t,c.start))/Math.max(.1,video.playbackRate)),minRate(),maxRate());
        const finish=err=>{if(audioPlayer!==p)return;clearAudioPlayer();active=null;if(err)errors++;else completed++;releaseHold();wake();};p.onended=()=>finish(false);p.onerror=()=>finish(true);p.play().catch(()=>finish(true));updateSync(t,p.playbackRate);}
    function releaseHold(){hold=null;restoreVideoRate();}
    let skippedMusic=0, completed=0, errors=0, skippedLate=0;
    function isMusicCue(text){return /[♪♫♬♩🎵🎶]/u.test(text)||/^[\s\[【(（]*(?:背景音乐|背景音樂|音乐|音樂|纯音乐|純音樂|歌曲|歌声|歌聲|music|background music|instrumental)[\s\]】)）.。]*$/iu.test(text);}
    function buildSentences(items){const out=[];let a=null;for(const c of items){if($('skipMusic').checked&&isMusicCue(c.text)){if(a){out.push(a);a=null;}continue;}if(a&&(!$('mergeCue').checked||c.start-a.end>Number($('mergeGap').value)/1000||c.end-a.start>Number($('mergeLength').value)||/[。！？!?…]$/.test(a.text))){out.push(a);a=null;}if(!a)a={...c};else{a.text+=(/\p{Script=Han}$/u.test(a.text)&&/^\p{Script=Han}/u.test(c.text)?'':' ')+c.text;a.end=Math.max(a.end,c.end);}}if(a)out.push(a);return out;}
    function rebuildSpeech(){invalidateTranslation();stop();skippedMusic=$('skipMusic').checked?segments.filter(c=>isMusicCue(c.text)).length:0;sentences=buildSentences(segments);sentences.forEach((c,i)=>c.contextIndex=i);completed=errors=skippedLate=0;reposition();status(`Đã tải ${sentences.length.toLocaleString('vi-VN')} cue${skippedMusic?` · Bỏ ${skippedMusic} cue nhạc`:""}`);}
    function reposition(){for(const c of sentences)c.audioWaited=false;cursor=sentences.findIndex(c=>c.end>(video?.currentTime||0));if(cursor<0)cursor=sentences.length;}
    function units(text){return Math.max(1,[...text].filter(c=>/[^\s\p{P}]/u.test(c)).length);}

    function status(t) { if ($) $('status').textContent = t; console.log('[Web Voice-over]', t); }
    function updateStatusByCapture() { if ($) $('capture').textContent = siteAdapter.capture(); }
    let speechDeadline=0;
    function stop(resume=true) { speechDeadline=0; clearAudioPlayer(); audioWait=0; utterance = null; active=null; synth?.cancel(); synth?.resume(); releaseHold(resume); }
    function reset() { verified=null; mediaInfo=null; if($) $('contextMeta').textContent=''; if($) $('verified').textContent="Chưa xác minh — TTS khóa"; invalidateTranslation(); ++generation; stop(false); segments = []; sentences=[]; cursor=0; skippedMusic=completed=errors=skippedLate=0; tracks = []; last = -1; busy = false; if ($) { $('tracks').replaceChildren();  $('load').disabled = false; } if (overlay) overlay.textContent = ''; }
    async function analyze() {
        if (busy) return;
        reset(); busy = true; $('load').disabled = true;
        const token = generation, key = videoKey();
        const valid = () => token === generation && key === videoKey();
        try {
            const info=await siteAdapter.getMedia(valid);
            if(!valid())return;
            $('contextMeta').textContent=[info.title,...info.tags].join(' | ');
            mediaInfo={...info, key}; $('media').textContent=siteAdapter.describe(info);
            status('Dang tim subtitle...');
            const found=await siteAdapter.getTracks(info,{key,valid,allowApi:$('api').checked});
            if(!valid())return;
            tracks=found;
            if (!tracks.length) throw Error('Không tìm thấy phụ đề có sẵn; hãy bật CC và thử lại.');
            tracks.forEach((t,i)=>$('tracks').add(new Option(`${t.lan_doc || t.lan || 'Subtitle'} (${t.lan || '?'})`,i)));
            const preferred = tracks.findIndex(t=>/^(ai-zh|zh)/i.test(t.lan || ''));
            $('tracks').value = String(Math.max(0,preferred));
            await loadTrack(Number($('tracks').value));
        } catch(e) { if(valid()) status(e.message); }
        finally { if(key === videoKey() && (token===generation || token+1===generation)) { busy=false; $('load').disabled=false; } }
    }
    async function loadTrack(i) {
        const token=++generation, key=videoKey(); verified=null; $('verified').textContent="Đang xác minh — TTS khóa"; invalidateTranslation(); stop(); last=-1; segments=[]; sentences=[]; cursor=0;
        if (overlay) overlay.textContent='';
        try {
            status('Đang tải phụ đề...');
            const track=tracks[i], info=mediaInfo;
            if(!track || !info || info.key!==key)throw Error('Subtitle identity mismatch');
            const cues=await siteAdapter.getCues(track,info);
            if(token!==generation || key!==videoKey()) return;
            segments=cues.filter(s=>Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>s.start&&s.text).sort((a,b)=>a.start-b.start);
            const rawCount=segments.length;
            const duration=Number(info.duration);
            const limit=Number.isFinite(duration)&&duration>0?duration:Infinity;
            const outside=segments.filter(c=>c.end<=0||c.start>=limit||c.start< -2||c.end>limit+2).length;
            if(!rawCount || outside/rawCount>0.2){segments=[];throw Error(`Timeline không hợp lệ: ${outside}/${rawCount} cue ngoài phạm vi, video ${duration}s`);}
            segments=segments.filter(c=>c.end>0&&c.start<limit&&c.start>=-2&&c.end<=limit+2).map(c=>({...c,start:Math.max(0,c.start),end:Math.min(limit,c.end)})).filter(c=>c.end>c.start);
            if(!segments.length)throw Error('Timeline không hợp lệ: không còn cue hợp lệ');
            if(outside)console.warn('[Bilibili AI] Timeline: bỏ cue ngoài phạm vi',outside,rawCount,duration);
            verified={key};
            $('verified').textContent=`Đã xác minh | ${track.source} | ${siteAdapter.id}`;
            loadVoices(); rebuildSpeech(); console.table(segments.slice(0,10));
        } catch(e) { if(token===generation) status(e.message); }
    }
    function voiceLanguage(){
        if($('translate').checked)return 'vi';
        const lan=String(tracks[Number($('tracks').value)]?.lan||'zh').toLowerCase().replace(/^ai-/, '').replace(/_/g,'-');
        return lan.split('-')[0] || 'zh';
    }
    function systemSpeechAvailable(){return !!synth && typeof pageWindow.SpeechSynthesisUtterance==='function';}
    function speechEngineLabel(){return $('engine').value==='speech'?'Web Speech':'System TTS (Web Speech)';}
    function loadVoices() {
        const lang=voiceLanguage(), select=$('voices');
        let old=null;try{old=localStorage.getItem('bili-ai-voice-'+lang);}catch{}
        voices=Array.from(synth?.getVoices?.()||[]);
        const matches=v=>v.lang.toLowerCase().split('-')[0]===lang;
        voices.sort((a,b)=>Number(matches(b))-Number(matches(a))||Number(b.localService)-Number(a.localService));
        select.replaceChildren(new Option('Mặc định hệ thống ('+lang+')',''));
        voices.forEach(v=>select.add(new Option(v.name.replace(/^Microsoft\s+/i,'').replace(/\s+Online\s*\(Natural\)/i,'').replace(/\s+-\s+.*$/,'')+' ('+v.lang+')'+(v.localService?' · Local':''),v.voiceURI)));
        select.value=old!==null&&[...select.options].some(o=>o.value===old)?old:(voices.find(v=>matches(v)&&v.localService)?.voiceURI||voices.find(matches)?.voiceURI||'');
        select.disabled=!systemSpeechAvailable();
        $('voiceStatus').textContent=systemSpeechAvailable()?voices.length+' voices · '+voices.filter(matches).length+' ('+lang+')':'Trình duyệt không hỗ trợ Web Speech';
        if(systemSpeechAvailable()&&!voices.length)$('voiceStatus').textContent='Danh sách giọng trống; thử giọng mặc định '+lang;
        refreshTtsVoiceUI();
    }
    function renderMetrics(){if(!enabled||!verified){$('bufferDetail').textContent=$('audioStats').textContent='Chưa bật TTS hoặc chưa tải phụ đề';}for(const id of ['bufferDetail','audioStats','debug']){const target=$(id+'Cards'),raw=$(id).textContent;if(target.closest('[data-pane]').hidden||target.closest('.wvContent')?.hidden)continue;if(target.dataset.raw===raw)continue;target.dataset.raw=raw;target.replaceChildren();for(const part of raw.split(' | ')){if(id!=='debug'&&part==='Pending: 0')continue;if(!/^(Buffer|Audio buffer|Coverage|Missing translation|Missing audio|First missing|Ready|Missing|Pending|Avg latency|Avg successful API latency|RTF|Thiếu audio khi phát|Lỗi tạo audio|Lỗi phát TTS|Quá hạn|Đã đọc|Lỗi|Formats|Failed|Partial|Last batch error|Limit|RAM|Mode|Cửa sổ|Ngưỡng tải|Lỗi audio|Cue|Câu|Nhạc bỏ|Video):/.test(part)&&raw.includes(' | '))continue;const n=part.indexOf(':');const card=document.createElement('div');card.className='metric';const label=document.createElement('span'),value=document.createElement('strong');label.textContent=n<0?'Trạng thái':id!=='debug'&&part.startsWith('Pending:')?'Đang tải':id==='audioStats'&&part.startsWith('Audio buffer:')?'Buffer':id==='audioStats'&&part.startsWith('RAM:')?'RAM audio':part.slice(0,n);value.textContent=n<0?part:part.slice(n+1).trim();card.append(label,value);const m=value.textContent.match(/^(\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?) cue$/);if(m){card.classList.add('wide');const bar=document.createElement('div'),fill=document.createElement('i');bar.className='meter';fill.style.width=clamp(Number(m[1])/Math.max(1,Number(m[2]))*100,0,100)+'%';bar.append(fill);card.append(bar);}target.append(card);}}}
    let nextTranslation=0,nextAudio=0,nextMetrics=0,nextCaption=0,nextBind=0;
    const bufferCapacity=start=>Math.min(bufferConfig.bufferMax,Math.max(0,sentences.length-start));
    let tickQueued=false;
    function wake(){if(tickQueued)return;tickQueued=true;queueMicrotask(()=>{tickQueued=false;tick();});}
    function tick() {
        if(!video || !verified || verified.key!==videoKey()) return;
        const t=video.currentTime, now=performance.now(); if(now>=nextCaption){nextCaption=now+100; let lo=0,hi=segments.length-1,i=-1;
        while(lo<=hi){const m=(lo+hi)>>1;if(segments[m].start<=t){i=m;lo=m+1;}else hi=m-1;}
        if(i>=0 && t>=segments[i].end)i=-1;
        const text=i<0||(!$('showMusic').checked&&isMusicCue(segments[i].text))?'':segments[i].text; let sl=0,sr=sentences.length-1,si=-1;while(sl<=sr){const m=(sl+sr)>>1;if(sentences[m].start<=t){si=m;sl=m+1;}else sr=m-1;}const sc=si>=0&&t<sentences[si].end?sentences[si]:null;const vi=$('translate').checked&&sc?translations.get(translationKey(sc)):null;if(overlay){const mode=$('subMode').value;const caption=mode==='zh'?text:mode==='both'?[text,vi].filter(Boolean).join('\n'):vi||text;if(overlay.textContent!==caption)overlay.textContent=caption;const display=$('subVisible').checked&&caption?'':'none';if(overlay.style.display!==display)overlay.style.display=display;}}
        if(now>=nextMetrics){$('debug').textContent=`Đã đọc: ${completed} | Quá hạn: ${skippedLate} | Thiếu audio khi phát: ${audioUnderruns} | Lỗi tạo audio: ${audioErrors} | Lỗi phát TTS: ${errors}`;
        }
        if(!enabled||video.seeking){$('bufferDetail').textContent=enabled?'Đang tua':'TTS đang tắt';$('audioStats').textContent=enabled?'Đang tua':'TTS đang tắt';return;}
        if(now>=nextAudio){nextAudio=now+250;audioPrefetch(t);}if(now>=nextTranslation){nextTranslation=now+500;prefetch(t);}
        if(now>=nextMetrics){nextMetrics=now+500;
        $('bufferDetail').textContent=$('translate').checked?`Buffer: ${bufferCues} / ${bufferCapacity(cueStart(t))} cue | Pending: ${new Set(pending.values()).size}`:'Translation off';
        $('translationStatus').textContent=$('translate').checked?`${translations.size} cached | Batch: ${batchRequests} / Single: ${singleRequests} / Fallback: ${batchFallbacks}${translationError?' | '+translationError:''}`:'Translation off';
        }
        if(active && utterance && speechDeadline && now>speechDeadline && !video.paused && !buffering){stop();errors++;$('voiceStatus').textContent='System TTS timeout';}
        if(active){
            if(audioPlayer&&!video.paused&&!buffering&&!audioPlayer.paused&&audioPlayer.readyState>=2&&Number.isFinite(audioPlayer.duration)){const remaining=Math.max(0,audioPlayer.duration-audioPlayer.currentTime);const target=clamp(remaining/Math.max(.25,(active.end-t)/Math.max(.1,video.playbackRate)),minRate(),maxRate());if(target>audioPlayer.playbackRate+.05)audioPlayer.playbackRate=target;}
            updateSync(t,audioPlayer?.playbackRate??utterance?.rate??1);
            return;
        }
        updateSync(t,lastSyncRate);
        if(video.paused||buffering||video.ended)return;
        while(cursor<sentences.length&&sentences[cursor].end<=t){cursor++;skippedLate++;}
        const c=sentences[cursor];if(!c||c.start>t+0.05)return;
        let speechText=c.text;
        if($('translate').checked){const translated=translations.get(translationKey(c));if(!translated){translate(c,bufferConfig.batchMax);if(t<c.end)return;cursor++;skippedLate++;return;}speechText=translated;}
        if(edgeEnabled()){const a=audioCache.get(audioKey(c,speechText));if(a){playCached(c,a,t);return;}requestAudio(c,speechText);if(!c.audioWaited){c.audioWaited=true;audioUnderruns++;}if(!$('speechFallback').checked){if(t>=c.end){cursor++;skippedLate++;}return;}}
        const v=voices.find(v=>v.voiceURI===$('voices').value);
        if(!systemSpeechAvailable()){$('voiceStatus').textContent='Web Speech không khả dụng';return;}
        if($('translate').checked){const k=translationKey(c);if(spokenKeys.has(k))ramHits++;spokenKeys.add(k);if(spokenKeys.size>10000)spokenKeys.delete(spokenKeys.values().next().value);}cursor++;active=c;
        const u=new pageWindow.SpeechSynthesisUtterance(speechText);utterance=u;
        if(v)u.voice=v;u.volume=ttsVolume;u.lang=v?.lang||({vi:'vi-VN',zh:'zh-CN',en:'en-US'}[voiceLanguage()]||voiceLanguage());
        const key=v?.voiceURI||'default:'+u.lang;const n=units(speechText);const cps=speedByVoice.get(key)||(/zh/i.test(u.lang)?4.5:12);
        adaptVideo(c,t,n/cps);
        const available=Math.max(.25,(c.end-Math.max(t,c.start))/Math.max(.1,video.playbackRate));
        u.volume=ttsVolume;u.rate=clamp(n/cps/available,minRate(),maxRate());
        let started=0,pausedAt=0,pausedTotal=0;speechDeadline=performance.now()+Math.max(10000,n/cps/u.rate*2000+5000);u.onstart=()=>{started=performance.now();speechDeadline=started+Math.max(10000,n/cps/u.rate*2000+5000);$('voiceStatus').textContent=speechEngineLabel()+' · '+(v?.name||u.lang+' mặc định');};
        u.onpause=()=>{pausedAt=performance.now();};u.onresume=()=>{if(pausedAt){const delta=performance.now()-pausedAt;pausedTotal+=delta;speechDeadline+=delta;}pausedAt=0;};
        function finish(error){if(utterance!==u)return;const elapsed=(performance.now()-started-pausedTotal)/1000;if(!error&&started&&elapsed>.2&&!pausedAt){const measured=n/elapsed/u.rate;speedByVoice.set(key,.8*cps+.2*clamp(measured,1,40));}if(error)errors++;else completed++;utterance=null;active=null;speechDeadline=0;releaseHold();$('voiceStatus').textContent=error?speechEngineLabel()+' · '+error:speechEngineLabel()+' · '+u.rate.toFixed(2)+'x';wake();}
        u.onend=()=>finish();u.onerror=e=>finish(e.error);try{synth.resume();synth.speak(u);}catch(e){finish(e.message);}
        updateSync(t,u.rate);
    }
    const events={volumechange:onVideoVolumeChange,timeupdate:()=>{renderVideoControls();wake();},durationchange:renderVideoControls,loadedmetadata:renderVideoControls,play:renderVideoControls,ratechange:onVideoRateChange,pause:()=>{renderVideoControls();if(utterance&&!hold)synth.pause();if(audioPlayer&&!hold)audioPlayer.pause();},playing:()=>{buffering=false;hold=null;if(utterance)synth.resume();if(audioPlayer)audioPlayer.play().catch(()=>{});},waiting:()=>{buffering=true;if(utterance&&!hold)synth.pause();if(audioPlayer&&!hold)audioPlayer.pause();},seeking:()=>{invalidateTranslation();stop(false);reposition();},seeked:()=>{buffering=false;reposition();},ended:()=>{stop(false);renderVideoControls();}};
    // Flat control registry: move existing live DOM fields, never clone handlers.
    function installControlLayout(position){
        const section=root.querySelector('section'),bar=root.querySelector('header'),body=$('body'),collapse=$('collapse');
        const pane=n=>root.querySelector('[data-pane="'+n+'"]');
        const label=id=>$(id).closest('label')||$(id);
        const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
        const iconPaths={play:'m8 5 12 7-12 7z',pause:'M9 5v14M15 5v14',cc:'M3 4h18v16H3zM10 9a3 3 0 1 0 0 6m8-6a3 3 0 1 0 0 6',speed:'M4 18a9 9 0 1 1 16 0zM12 14l5-5',volume:'M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-5 3v4',time:'M12 3a9 9 0 1 0 .01 0M12 6v6l4 2',tts:'M3 9v6h4l5 4V5L7 9H3zm13-1q6 4 0 8',mute:'M3 9v6h4l5 4V5L7 9H3zm13 0 6 6m0-6-6 6',source:'M5 3h10l4 4v14H5zM8 11h8M8 15h8',engine:'M3 11v2m4-6v10m5-14v18m5-14v10m4-6v2',translate:'M3 5h12M9 2v3m3 0q-1 9-9 12M5 7q3 7 10 10m0 4 4-10 4 10m-7-3h6',font:'M3 5h18M12 5v15M8 20h8',sync:'M4 7h16l-4-4M20 17H4l4 4',merge:'M4 5h5l9 14m-14 0h5L18 5m-5 0h5v5m-5 9h5v-5',buffer:'M3 4h18v5H3zM3 15h18v5H3z',debug:'M8 8h8v10H8zM4 9l4 2m8 0 4-2M4 16h4m8 0h4M9 8V5m6 3V5',settings:'M10 2h4l.7 3 2 .9 2.7-1.2 2 3.5-2.3 2v2.3l2.3 2-2 3.5-2.7-1.2-2 .9-.7 3h-4l-.7-3-2-.9-2.7 1.2-2-3.5 2.3-2v-2.3l-2.3-2 2-3.5 2.7 1.2 2-.9zM15 11.5a3 3 0 1 0-6 0 3 3 0 1 0 6 0',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',close:'m6 6 12 12M18 6 6 18',plus:'M12 5v14M5 12h14'};
        const svg=id=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+iconPaths[id]+'"/></svg>';
        const defs={play:'Phát video',cc:'Bật/tắt phụ đề',speed:'Tốc độ video',volume:'Âm lượng',time:'Thời gian video',tts:'Bật/tắt TTS',source:'Nguồn phụ đề',engine:'Giọng đọc',translate:'Dịch thuật',font:'Kiểu phụ đề',sync:'Đồng bộ TTS',merge:'Xử lý phụ đề',buffer:'Buffer',debug:'Debug'};
        const keys=Object.keys(defs),defaults={quick:['play','speed','time','volume','tts','cc'],grid:['source','font','merge','translate','engine','sync','buffer','debug'],hidden:[],cols:2,direction:'auto',uiHidden:false,dockSide:'',restoreX:null};
        const key='wv-control-layout-v1';
        let config=JSON.parse(JSON.stringify(defaults)),editing=false,activePanel='',drag=null,ghost=null,ignore=0,holdTimer=0,menuId='',lastSide='right';
        try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(saved){const seen=new Set();for(const zone of ['quick','grid','hidden'])config[zone]=(Array.isArray(saved[zone])?saved[zone]:defaults[zone]).filter(id=>keys.includes(id)&&!seen.has(id)&&(seen.add(id),true));for(const id of keys)if(!seen.has(id))config.grid.push(id);config.cols=Math.max(1,Math.min(6,Math.round(Number(saved.cols)||2)));config.direction=['auto','up','down'].includes(saved.direction)?saved.direction:'auto';config.uiHidden=saved.uiHidden===true;config.dockSide=['left','right'].includes(saved.dockSide)?saved.dockSide:'';config.restoreX=Number.isFinite(saved.restoreX)?saved.restoreX:null;for(const [zone,legacy] of Object.entries({quick:['speed','volume','time','tts','play','cc'],grid:['source','engine','translate','font','sync','merge','buffer','debug']})){if(JSON.stringify(config[zone])===JSON.stringify(legacy))config[zone]=[...defaults[zone]];}}}catch{}
        const save=()=>{try{localStorage.setItem(key,JSON.stringify(config));}catch{}};
        const style=make('style');style.textContent=`
        :host([data-wv-native]) section{display:none!important}:host([data-wv-native]) .wvPanel{position:static!important;transform:none!important;width:100%!important;max-height:none!important;background:transparent;border:0;box-shadow:none;padding:4px}:host([data-wv-native]) .wvPanel button{border-radius:12px;background:transparent}:host([data-wv-native]) .wvPanel .group,:host([data-wv-native]) .wvPanel details{background:transparent;border-color:#ffffff20}:host([data-wv-native]) .wvPanel>.wvRow{display:none}:host([data-wv-native]) .wvMenu{display:none!important}
        section,section.collapsed{position:relative;width:max-content;max-width:calc(100vw - 16px);max-height:none;overflow:visible;padding:4px;box-sizing:border-box}header{gap:3px;justify-content:flex-start;flex-wrap:wrap;min-height:30px;touch-action:none}
        section.wvMinimized{padding:0!important;background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0!important}section.wvMinimized header{min-height:0;padding:0;gap:0;background:transparent!important;border:0;box-shadow:none}section.wvMinimized .wvVisibility{width:30px;min-width:30px;height:30px;padding:0;margin:0;border:1px solid #414650;border-radius:7px;box-sizing:border-box;box-shadow:0 2px 5px #0003;display:grid;place-items:center}#collapse{display:none!important}header .wvQuick{display:flex;flex:0 1 auto;flex-wrap:wrap;gap:3px;align-items:center;min-width:0;min-height:30px}
        .wvQuick button,.wvEdit,.wvVisibility,#collapse{margin:0;height:30px;min-width:30px;padding:3px 5px;background:#292d35;border:1px solid #414650;border-radius:5px;touch-action:none}
        .wvGrip{display:none;touch-action:none;user-select:none;flex:none;width:22px;height:34px;min-width:22px;align-items:center;justify-content:center;padding:0;margin:0;border:0;background:transparent;color:#aeb6c2;cursor:grab;font-size:20px;line-height:1} .wvGrip[hidden],.wvQuick[hidden],.wvEdit[hidden],.wvMenu[hidden]{display:none!important} @media (any-pointer:coarse){.wvGrip:not([hidden]){display:flex}section:not(.wvMinimized){padding:3px;max-width:calc(100vw - 8px)}header,.wvQuick{gap:2px!important}.wvQuick button,.wvEdit,.wvVisibility{padding:3px;min-width:28px}} section.wvMinimized .wvVisibility{width:24px;min-width:24px;height:38px}section.wvMinimized[data-dock=left] .wvVisibility{border-radius:0 7px 7px 0}section.wvMinimized[data-dock=right] .wvVisibility{border-radius:7px 0 0 7px}
        .wvQuick button.on{background:#14566c;color:#c5f0ff}.wvQuick button[data-id=tts].on{background:#173d30;color:#65e6a5}
        .wvQuick svg,.wvTile svg,.wvEdit svg,.wvVisibility svg,.wvClose svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;vertical-align:middle;pointer-events:none}
        #body{position:absolute;z-index:4;width:min(420px,calc(100vw - 16px));box-sizing:border-box;overflow:auto;min-height:0;overscroll-behavior:contain;background:#191b20;border:1px solid #414650;border-radius:7px;padding:5px;box-shadow:0 4px 18px #0005}#body>*{flex:none}.wvGrid{display:grid;gap:3px;margin:3px 0;min-height:20px}
        .wvTile{position:relative;min-width:0;display:flex;align-items:center;justify-content:center;gap:5px;min-height:30px;padding:3px 5px;background:#292d35;border:1px solid #414650;border-radius:5px;cursor:pointer}
        .wvTile.vertical{flex-direction:column;gap:2px}.wvTile .wvName{font-size:11px;text-align:center;overflow:hidden;text-overflow:ellipsis;max-width:100%}.wvValue{color:#aab1bc;font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
        .wvTile.selected{background:#14566c}.wvTile .wvHide{position:absolute;top:0;right:0;margin:0;padding:3px;border:0;background:transparent;color:#b9c2cf;line-height:1}.wvEditing .wvTile{padding-right:19px}.wvHide svg{width:12px;height:12px}
        .wvTile,.wvQuick [data-id]{touch-action:none;cursor:grab}.wvMenu{position:fixed;z-index:2147483647;display:grid;gap:3px;padding:5px;background:#23272e;color:#e4e7ec;border:1px solid #525b68;border-radius:6px;font:12px Arial;box-shadow:0 5px 20px #0008}.wvMenu button{margin:0;text-align:left;padding:6px 9px}.wvQuick:empty{min-width:30px}.wvQuick.wvDrop:empty{background:#14566c}.wvHidden{border:1px dashed #414650;border-radius:5px;padding:3px}.wvHidden .wvTile{opacity:.65;border-style:dashed}.wvHidden:empty{min-height:24px}
        .wvRow{display:flex;align-items:center;gap:5px;justify-content:space-between}.wvRow select{width:45px;margin:0}.wvRow button{margin:0}
        .wvPanel{position:fixed;z-index:2147483646;left:50%;top:50%;transform:translate(-50%,-50%);width:min(390px,calc(100vw - 24px));max-height:calc(100dvh - 24px);box-sizing:border-box;overflow:auto;overscroll-behavior:contain;background:#23272e;color:#e4e7ec;font:12px/1.35 Arial,sans-serif;border:1px solid #525b68;border-radius:8px;padding:8px;box-shadow:0 8px 35px #0009}.wvPanel>.wvRow{padding-bottom:5px;border-bottom:1px solid #414650;margin-bottom:5px}.wvPanel .wvContent{min-width:0}.wvPanel .tabpane{overflow:visible}.wvPanel .group{margin:3px 0}
        .wvFooter{color:#9ca5b3;font-size:10px;border-top:1px solid #383d46;padding-top:4px;margin-top:4px}
        .wvDrop{outline:2px solid #58bce3;outline-offset:-2px}.wvGhost{position:fixed;z-index:2147483647;pointer-events:none;background:#175b76;color:white;padding:7px;border-radius:5px}
        .wvStash[hidden],.wvContent[hidden]{display:none!important}.wvQuick button[data-id=time]{font-size:10px;white-space:nowrap}.wvPanel input[type=range]{max-width:none}
        `;root.append(style);
        const stash=make('div','wvStash');stash.hidden=true;body.append(stash);
        const quickBox=make('div','wvQuick');quickBox.dataset.zone='quick';
        const editButton=make('button','wvEdit');editButton.innerHTML=svg('settings');editButton.title='Tùy chỉnh Control';editButton.setAttribute('aria-label',editButton.title);
        bar.querySelector('b')?.remove();stash.append($('ttsToggle'),$('videoPlay'),$('captionToggle'),$('videoTime'));
        const visibility=make('button','wvVisibility');visibility.type='button';const menu=make('div','wvMenu');menu.hidden=true;root.append(menu);const grip=make('button','wvGrip','⠿');grip.type='button';grip.title='Kéo để di chuyển';grip.setAttribute('aria-label',grip.title);bar.prepend(grip,quickBox,editButton);bar.append(visibility);
        const originalNav=root.querySelector('.tabbar');originalNav.hidden=true;
        const gridBox=make('div','wvGrid');gridBox.dataset.zone='grid';
        const hiddenBox=make('div','wvGrid wvHidden');hiddenBox.dataset.zone='hidden';
        const hiddenLabel=make('small','','Đã ẩn');
        const editor=make('div','wvRow');const heading=make('b','','Tùy chỉnh Control');const cols=make('select');cols.setAttribute('aria-label','Số cột');for(let n=1;n<=6;n++)cols.add(new Option(String(n),String(n)));const done=make('button','','Xong');const direction=make('select');direction.title='Hướng mở';direction.setAttribute('aria-label','Hướng mở');direction.style.width='58px';for(const [value,name] of [['auto','Auto'],['up','↑'],['down','↓']])direction.add(new Option(name,value));editor.append(heading,direction,cols,done);
        const resetRow=make('div','wvRow');const reset=make('button','','Mặc định'),hint=make('small','','Nhấn để ghim / bỏ ghim · Kéo để sắp xếp');resetRow.append(reset,hint);
        const panel=make('div','wvPanel'),panelHead=make('div','wvRow'),panelTitle=make('b'),close=make('button','wvClose');close.innerHTML=svg('close');close.title='Đóng';panelHead.append(panelTitle,close);panel.append(panelHead);
        const footer=make('div','wvFooter wvRow');footer.append(make('span','',siteAdapter.id),make('span','','Web Voice-over v'+VERSION));
        body.append(editor,gridBox,hiddenLabel,hiddenBox,resetRow,footer);root.append(panel);panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Cài đặt Control');panel.hidden=true;
        const contents={};
        function content(id,nodes){const p=make('div','wvContent');p.hidden=true;p.append(...nodes);panel.append(p);contents[id]=p;}
        // Split existing TTS and caption panes by moving their actual groups.
        const syncGroups=[label('minRate').closest('.group'),label('adaptiveRate').closest('.group'),$('sync')].filter(Boolean);
        const mergeGroup=label('mergeCue').closest('.group');
        const musicGroup=label('skipMusic').closest('details');
        content('sync',[...new Set(syncGroups)]);content('merge',[mergeGroup,musicGroup].filter(Boolean));
        $('status').style.maxHeight='none';$('status').style.overflow='visible';pane(0).prepend($('status'));
        for(const [id,n] of [['source',0],['translate',1],['engine',2],['buffer',3],['debug',4],['font',5]]){const p=pane(n);p.hidden=false;content(id,[p]);}
        content('speed',[$('videoRate')]);content('volume',[$('volumeControls')]);
        const seek=make('input');seek.type='range';seek.min='0';seek.step='0.1';seek.style.width='100%';seek.setAttribute('aria-label','Vị trí video');const seekText=make('small');content('time',[seekText,seek]);seek.oninput=()=>{if(video&&Number.isFinite(video.duration))video.currentTime=Number(seek.value);};
        $('videoControls').hidden=true;
        function status(id){switch(id){case'play':return $('videoPlay').getAttribute('aria-label')==='Pause'?'Đang phát':'Tạm dừng';case'cc':return $('subVisible').checked?'Bật':'Tắt';case'tts':return enabled?'Bật':'Tắt';case'speed':return $('videoRate').value+'×';case'time':return $('videoTime').textContent;case'volume':return $('videoVolumeOut').textContent+' / '+$('ttsVolumeOut').textContent;case'source':return $('tracks').selectedOptions[0]?.textContent||'Chưa có';case'engine':return $('engine').selectedOptions[0]?.textContent||'';case'translate':return $('translate').checked?$('primaryProvider').selectedOptions[0]?.textContent:'Tắt';case'font':return $('subSize').value+'px';case'sync':return $('adaptiveRate').checked?'Auto':'Tắt';case'merge':return $('mergeCue').checked?'Bật':'Tắt';default:return '';}}
        function pict(id){return svg(id==='play'&&$('videoPlay').getAttribute('aria-label')==='Pause'?'pause':id==='tts'&&!enabled?'mute':id);}
        function updateTile(el){const id=el.dataset.id,q=el.dataset.origin==='quick';const val=el.querySelector('.wvValue'),pic=el.querySelector('.wvPic');if(val){const t=status(id)||'';if(val.textContent!==t)val.textContent=t;}if(pic){const s=q&&(id==='speed'||id==='time')?status(id):pict(id);if(q&&(id==='speed'||id==='time')){if(pic.textContent!==s)pic.textContent=s;}else if(pic.dataset.last!==s){pic.innerHTML=s;pic.dataset.last=s;}}el.classList.toggle('on',id==='tts'&&enabled||id==='cc'&&$('subVisible').checked);}
        function tile(id,zone){const q=zone==='quick',e=make(q?'button':'div',q?'':'wvTile'+(config.cols>2?' vertical':''));e.dataset.id=id;e.dataset.origin=zone;e.title=defs[id];if(!q){e.tabIndex=0;e.setAttribute('role','button');e.setAttribute('aria-label',defs[id]);}const pic=make('span','wvPic');e.append(pic);if(!q){const name=make('div','wvName',defs[id]);if(!editing)name.append(make('div','wvValue'));e.append(name);if(editing&&zone==='grid'){const x=make('button','wvHide');x.innerHTML=svg('close');x.title='Ẩn';x.setAttribute('aria-label','Ẩn '+defs[id]);x.onclick=ev=>{ev.stopPropagation();move(id,'hidden');render();};e.append(x);}if(zone==='hidden')e.append(make('span','','+'));}e.onclick=()=>{if(performance.now()<ignore)return;if(editing){move(id,zone==='quick'||zone==='hidden'?'grid':'quick');render();}else activate(id);};e.onkeydown=ev=>{if(!q&&ev.target===e&&['Enter',' '].includes(ev.key)){ev.preventDefault();e.click();}};updateTile(e);return e;}
        function move(id,zone,target){if(target===id)return;for(const z of ['quick','grid','hidden'])config[z]=config[z].filter(x=>x!==id);const a=config[zone],i=a.indexOf(target);a.splice(i<0?a.length:i,0,id);save();}
        function activate(id){const direct={play:'videoPlay',cc:'captionToggle',tts:'ttsToggle'}[id];if(direct){$(direct).click();refresh();return;}if(!contents[id])return;activePanel=activePanel===id?'':id;render();}
        function placeGrid(){
            const sr=section.getBoundingClientRect();lastSide=config.uiHidden&&config.dockSide?config.dockSide:(sr.left+sr.width/2<position.viewport().left+position.viewport().width/2?'left':'right');const arrowPath=visibility.querySelector('path');if(config.uiHidden){const arrowName=lastSide==='right'?'left':'right';if(arrowPath&&arrowPath.getAttribute('d')!==iconPaths[arrowName])arrowPath.setAttribute('d',iconPaths[arrowName]);}
            if(config.uiHidden)return;
            const bounds=position.viewport(),r=section.getBoundingClientRect(),w=Math.max(24,Math.min(420,bounds.width-16)),above=r.top-bounds.top-8,below=bounds.top+bounds.height-r.bottom-8;body.style.width=w+'px';if(!root.host.hasAttribute('data-wv-native')){panel.style.left=(bounds.left+bounds.width/2)+'px';panel.style.top=(bounds.top+bounds.height/2)+'px';panel.style.width=Math.max(24,Math.min(390,bounds.width-16))+'px';panel.style.maxHeight=Math.max(24,bounds.height-16)+'px';}
            const up=config.direction==='up'||(config.direction==='auto'&&above>=below);
            const available=Math.max(0,up?above:below);
            // Fall back to the opposite edge when the chosen side has no usable room.
            const actualUp=available<48&&(up?below:above)>available?!up:up;
            body.style.left=Math.max(bounds.left+8,Math.min(bounds.left+bounds.width-w-8,r.right-w))-r.left+'px';
            body.style.top=actualUp?'auto':'calc(100% + 4px)';
            body.style.bottom=actualUp?'calc(100% + 4px)':'auto';
            body.style.maxHeight=Math.max(24,(actualUp?above:below)-4)+'px';
            const arrow=body.hidden?actualUp:!actualUp;
            const d=arrow?'m6 15 6-6 6 6':'m6 9 6 6 6-6';
            const path=visibility.querySelector('path');if(path&&path.getAttribute('d')!==d)path.setAttribute('d',d);visibility.setAttribute('aria-expanded',String(!body.hidden));visibility.title=(body.hidden?(actualUp?'Mở lên':'Mở xuống'):'Thu gọn')+' · Giữ để ẩn giao diện';visibility.setAttribute('aria-label',visibility.title);
            collapse.title=body.hidden?(actualUp?'Mở lên':'Mở xuống'):'Thu gọn';
            collapse.setAttribute('aria-label',collapse.title);
        }
        function refresh(){placeGrid();for(const e of [...quickBox.children,...gridBox.children])updateTile(e);if(activePanel==='time'){seekText.textContent=$('videoTime').textContent;seek.disabled=!video||!Number.isFinite(video.duration);if(!seek.disabled){seek.max=String(video.duration);if(root.activeElement!==seek)seek.value=String(video.currentTime);}}}
        function render(){section.classList.toggle('wvMinimized',config.uiHidden);grip.hidden=quickBox.hidden=editButton.hidden=config.uiHidden;section.dataset.dock=config.uiHidden?config.dockSide:'';root.host.dataset.wvDock=config.uiHidden?config.dockSide:'';collapse.hidden=true;visibility.innerHTML=svg(config.uiHidden?'left':'right');visibility.title=config.uiHidden?'Hiện Quick Settings':'Mở / thu gọn · Giữ để ẩn';visibility.setAttribute('aria-expanded',String(!config.uiHidden&&collapse.getAttribute('aria-expanded')==='true'));visibility.setAttribute('aria-label',visibility.title);if(config.uiHidden){body.hidden=true;panel.hidden=true;}else body.hidden=collapse.getAttribute('aria-expanded')!=='true';bar.dataset.editing=String(editing);section.classList.toggle('wvEditing',editing);editButton.classList.toggle('on',editing);quickBox.replaceChildren(...config.quick.map(id=>tile(id,'quick')));gridBox.style.gridTemplateColumns=hiddenBox.style.gridTemplateColumns='repeat('+config.cols+',minmax(0,1fr))';gridBox.replaceChildren(...config.grid.map(id=>tile(id,'grid')));hiddenBox.replaceChildren(...(editing?config.hidden.map(id=>tile(id,'hidden')):[]));editor.hidden=resetRow.hidden=!editing;hiddenLabel.hidden=hiddenBox.hidden=!editing;hiddenLabel.textContent='Đã ẩn ('+config.hidden.length+')';cols.value=String(config.cols);direction.value=config.direction;panel.hidden=config.uiHidden||editing||!activePanel;for(const [id,p] of Object.entries(contents))p.hidden=id!==activePanel||editing;panelTitle.textContent=defs[activePanel]||'';panel.setAttribute('aria-label',panelTitle.textContent||'Cài đặt Control');footer.hidden=editing;if(activePanel==='debug')renderInspector();if(activePanel==='buffer'||activePanel==='debug')renderMetrics();refresh();}
        function dockToEdge(animate=false,previous=null){
            if(!config.uiHidden)return;
            const host=root.host,b=position.viewport(),r=host.getBoundingClientRect();
            if(!config.dockSide)config.dockSide=r.left+r.width/2<b.left+b.width/2?'left':'right';
            section.dataset.dock=host.dataset.wvDock=config.dockSide;
            position.place(config.dockSide==='left'?b.left:b.left+b.width-r.width,r.top);
            position.save();save();placeGrid();
            if(animate&&previous&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const n=host.getBoundingClientRect();section.animate?.([{transform:'translateX('+(previous.left-n.left)+'px)'},{transform:'translateX(0)'}],{duration:180,easing:'ease-out'});}
        }
        function toggleVisibility(){
            const host=root.host,before=host.getBoundingClientRect(),b=position.viewport();
            if(!config.uiHidden){config.dockSide=before.left+before.width/2<b.left+b.width/2?'left':'right';config.restoreX=before.left;config.uiHidden=true;editing=false;activePanel='';closeMenu();save();render();dockToEdge(true,before);}
            else{config.uiHidden=false;editing=false;activePanel='';closeMenu();const x=config.restoreX;save();render();const r=host.getBoundingClientRect();position.place(Number.isFinite(x)?x:(config.dockSide==='left'?b.left:b.left+b.width-r.width),before.top);position.save();placeGrid();}
        }
        // Tap toggles the grid, hold hides the UI, and movement remains panel drag.
        let togglePress=null,toggleTimer=0,toggleIgnore=0;
        function clearToggle(){clearTimeout(toggleTimer);toggleTimer=0;togglePress=null;}
        visibility.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button!==0)return;clearToggle();togglePress={p:e.pointerId,x:e.clientX,y:e.clientY,held:false};if(!config.uiHidden)toggleTimer=setTimeout(()=>{if(togglePress){togglePress.held=true;toggleIgnore=performance.now()+700;}},550);});
        bar.addEventListener('pointermove',e=>{if(togglePress&&e.pointerId===togglePress.p&&Math.hypot(e.clientX-togglePress.x,e.clientY-togglePress.y)>=6){clearToggle();toggleIgnore=performance.now()+450;}});
        root.addEventListener('pointerup',e=>{if(!togglePress||e.pointerId!==togglePress.p)return;const held=togglePress.held;clearToggle();if(held){toggleIgnore=performance.now()+700;toggleVisibility();}});
        root.addEventListener('pointercancel',clearToggle);visibility.addEventListener('pointerleave',()=>{if(togglePress&&!togglePress.held)clearToggle();});
        visibility.addEventListener('contextmenu',e=>{e.preventDefault();});
        visibility.onclick=e=>{if(performance.now()<toggleIgnore)return;if(config.uiHidden){toggleVisibility();return;}if(e.shiftKey){toggleVisibility();return;}collapse.click();};
        editButton.onclick=()=>{if(body.hidden)collapse.click();editing=!editing;activePanel='';render();};
        done.onclick=()=>{editing=false;render();};close.onclick=()=>{activePanel='';render();};
        cols.onchange=()=>{config.cols=Number(cols.value);save();render();};direction.onchange=()=>{config.direction=direction.value;save();render();};reset.onclick=()=>{config=JSON.parse(JSON.stringify(defaults));save();render();};
        collapse.addEventListener('click',()=>{editing=false;activePanel='';render();});
        document.addEventListener('pointerdown',e=>{if(!activePanel||editing)return;const path=e.composedPath();if(path.includes(panel)||path.includes(section))return;activePanel='';render();},true);
        document.addEventListener('keydown',e=>{if(e.key==='Escape'&&activePanel){activePanel='';render();e.stopPropagation();}},true);
        function onViewportChange(){if(config.uiHidden)dockToEdge();else placeGrid();}window.addEventListener('resize',onViewportChange);window.visualViewport?.addEventListener('resize',onViewportChange);window.visualViewport?.addEventListener('scroll',onViewportChange);bar.addEventListener('pointermove',()=>requestAnimationFrame(placeGrid));
        function closeMenu(){menu.hidden=true;menuId='';}
        function showMenu(id,x,y){closeMenu();menuId=id;const zone=['quick','grid','hidden'].find(z=>config[z].includes(id));menu.replaceChildren();const options=zone==='hidden'?[['Khôi phục','grid']]:[[zone==='quick'?'Bỏ ghim':'Ghim lên Quick Settings',zone==='quick'?'grid':'quick'],['Ẩn Control','hidden']];for(const [title,to] of options){const b=make('button','',title);b.onclick=()=>{move(id,to);closeMenu();render();};menu.append(b);}menu.hidden=false;const r=menu.getBoundingClientRect();menu.style.left=Math.max(4,Math.min(innerWidth-r.width-4,x))+'px';menu.style.top=Math.max(4,Math.min(innerHeight-r.height-4,y))+'px';}
        document.addEventListener('pointerdown',e=>{if(menuId&&!e.composedPath().includes(menu))closeMenu();},true);document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu();},true);
        section.addEventListener('contextmenu',e=>{const el=e.target.closest('[data-id][data-origin]');if(!el)return;e.preventDefault();clearTimeout(holdTimer);if(drag){drag.held=true;}ignore=performance.now()+450;showMenu(el.dataset.id,e.clientX,e.clientY);});
        // Pointer editing: one threshold distinguishes a tap from a drag, also on touch.
        section.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button!==0||e.target.closest('.wvHide'))return;const el=e.target.closest('[data-id][data-origin]');if(!el)return;drag={id:el.dataset.id,zone:el.dataset.origin,p:e.pointerId,x:e.clientX,y:e.clientY,moved:false,held:false,el};el.setPointerCapture(e.pointerId);clearTimeout(holdTimer);holdTimer=setTimeout(()=>{if(drag&&!drag.moved){drag.held=true;ignore=performance.now()+450;showMenu(drag.id,drag.x,drag.y);}},520);});
        function hit(e){return root.elementFromPoint?.(e.clientX,e.clientY)||null;}
        section.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.p||drag.held)return;if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;if(!drag.moved){clearTimeout(holdTimer);drag.moved=true;closeMenu();if(body.hidden&&!config.uiHidden){body.hidden=false;collapse.setAttribute('aria-expanded','true');section.classList.remove('collapsed');try{localStorage.setItem('bili-ai-collapsed','false');}catch{}placeGrid();}ghost=make('div','wvGhost',defs[drag.id]);root.append(ghost);}ghost.style.left=e.clientX+8+'px';ghost.style.top=e.clientY+8+'px';root.querySelectorAll('.wvDrop').forEach(x=>x.classList.remove('wvDrop'));hit(e)?.closest('[data-id],[data-zone]')?.classList.add('wvDrop');e.preventDefault();});
        function end(e,cancel){if(!drag||drag.p!==e.pointerId)return;const d=drag;drag=null;clearTimeout(holdTimer);if(d.held){ignore=performance.now()+450;return;}if(d.moved&&!cancel){const at=hit(e),zone=at?.closest('[data-zone]')?.dataset.zone,target=at?.closest('[data-id]')?.dataset.id;if(zone){let insert=target;const tile=at?.closest('[data-id]');if(tile&&target!==d.id&&zone!=='hidden'){const rect=tile.getBoundingClientRect();const after=zone==='quick'?e.clientX>rect.left+rect.width/2:e.clientX>rect.left+rect.width/2; if(after){const list=config[zone].filter(x=>x!==d.id);insert=list[list.indexOf(target)+1];}}move(d.id,zone,insert);}}ghost?.remove();ghost=null;root.querySelectorAll('.wvDrop').forEach(x=>x.classList.remove('wvDrop'));if(d.moved){ignore=performance.now()+350;render();}}
        section.addEventListener('pointerup',e=>end(e,false));section.addEventListener('pointercancel',e=>end(e,true));section.addEventListener('lostpointercapture',e=>end(e,true));
        // Initial state and live values remain synchronized with the original controls.
        render();if(config.uiHidden)dockToEdge();setInterval(refresh,500);
        return {fields:id=>contents[id],value:status,open(id){editing=false;activePanel=id;render();if(root.host.hasAttribute('data-wv-native')){panel.hidden=!contents[id];for(const [key,p] of Object.entries(contents))p.hidden=key!==id; if(id==='buffer')renderMetrics();if(id==='debug')renderInspector();}},close(){activePanel='';panel.hidden=true;},busy(){return editing||!panel.hidden||!body.hidden;}};
    }

    function applyOverlayStyle(){
        const cc=$('captionToggle');if(cc){cc.setAttribute('aria-pressed',String($('subVisible').checked));cc.title=$('subVisible').checked?'Ẩn phụ đề':'Hiện phụ đề';cc.setAttribute('aria-label',cc.title);}
        const style={fontFamily:$('subFont').value,fontWeight:$('subWeight').value,fontSize:$('subSize').value+'px',color:$('subColor').value,backgroundColor:$('subBg').value+Math.round(Number($('subOpacity').value)*2.55).toString(16).padStart(2,'0'),lineHeight:$('subSpacing').value,webkitTextStroke:$('subOutline').value+'px black',paintOrder:'stroke fill',width:$('subWidth').value+'%',left:'50%',transform:'translateX(-50%)',borderRadius:'4px',boxSizing:'border-box',padding:'3px 8px',whiteSpace:'pre-wrap',textAlign:'center'};
        if(overlay)Object.assign(overlay.style,style,{bottom:$('subBottom').value+'px',display:$('subVisible').checked&&overlay.textContent?'':'none'});
        const sample=$('captionSample');Object.assign(sample.style,style,{position:'absolute',bottom:'auto',top:'50%',transform:'translate(-50%,-50%)',maxHeight:'100%',overflow:'auto'});sample.textContent=$('subMode').value==='zh'?'你就是鬼帝吗？':$('subMode').value==='both'?'你就是鬼帝吗？\nNgươi chính là Quỷ Đế sao?':'Ngươi chính là Quỷ Đế sao?';sample.hidden=!$('subVisible').checked;
    }
    function bind(){const v=siteAdapter.selectVideo();if(v===video)return;if(video)Object.entries(events).forEach(([k,f])=>video.removeEventListener(k,f));stop(false);last=-1;video=v;buffering=false;reposition();if(overlay)overlay.remove();if(!v){renderVideoControls();renderVolumes();return;}if(preferredRate!==null)v.playbackRate=preferredRate;if(videoVolume!==null){try{v.volume=videoVolume;}catch{}}renderVideoControls();renderVolumes();Object.entries(events).forEach(([k,f])=>v.addEventListener(k,f));const parent=v.closest('.bpx-player-container')||v.parentElement||v.getRootNode().host;if(!parent)return;overlay=document.createElement('div');overlay.style.cssText='position:absolute;bottom:65px;left:5%;width:90%;text-align:center;color:white;font:600 16px Arial;line-height:1.35;overflow-wrap:anywhere;white-space:pre-wrap;text-shadow:0 2px 4px black;pointer-events:none;z-index:999';if(getComputedStyle(parent).position==='static')parent.style.position='relative';parent.append(overlay);applyOverlayStyle();}
    function findPlayerContainer(v){if(!v)return null;const full=document.fullscreenElement;if(full&&full!==v&&full.contains(v))return full;const known=v.closest('.bpx-player-container,.video-js,.plyr,.jwplayer,.art-video-player');if(known)return known;let node=v.parentElement||v.getRootNode().host, best=node;const vr=v.getBoundingClientRect();for(let i=0;node&&i<7&&node!==document.body;i++,node=node.parentElement){const r=node.getBoundingClientRect();if(r.width>vr.width*1.2+24||r.height>vr.height*1.3+40)break;if(node.querySelector('button[aria-label*="setting" i],button[title*="setting" i],button[data-tour*="setting" i],button:has(svg[class*="settings" i]),button:has(svg.lucide-captions)'))return node;best=node;}return best;}
    let uiStarted=false;
    function init(){
        if(uiStarted)return;
        if(window!==window.top&&siteAdapter.id==='bilibili')return;
        if(window!==window.top&&(innerWidth<240||innerHeight<140))return;
        if(siteAdapter.id==='html5'&&!siteAdapter.selectVideo()){let timer=0;const observer=new MutationObserver(()=>{if(timer)return;timer=setTimeout(()=>{timer=0;if(siteAdapter.selectVideo()){observer.disconnect();init();}},500);});observer.observe(document.documentElement,{childList:true,subtree:true});const probe=setInterval(()=>{if(siteAdapter.selectVideo()){clearInterval(probe);observer.disconnect();clearTimeout(timer);init();}},1500);return;}
        if(root)return;
        const host=document.createElement('div');host.style.cssText='position:fixed;right:16px;top:8px;z-index:2147483647';host.hidden=true;document.body.append(host);root=host.attachShadow({mode:'open'});$=id=>root.getElementById(id);
        uiStarted=true;
        root.innerHTML=`<style>:host{all:initial}textarea{width:100%;box-sizing:border-box;background:#292929;color:white}section{width:320px;background:#181818;color:white;padding:14px;border-radius:12px;font:14px Arial;box-shadow:0 4px 20px #0006}button,select,input{font:inherit;color:white;background:#333;border:1px solid #555;border-radius:5px;padding:6px}select{width:100%;margin:6px 0}button{cursor:pointer;margin:4px 2px}small{display:block;color:#aaa;margin:6px 0}#status{color:#00aeec;overflow-wrap:anywhere}header{display:flex;align-items:center;justify-content:space-between;gap:8px}header b{flex:1}section.collapsed header b{display:none}#ttsToggle{flex:none;margin:0;padding:6px 9px;white-space:nowrap}#ttsToggle{display:grid;place-items:center;width:30px;height:28px;padding:0;background:#272a31;border:1px solid #555;color:#aaa}#ttsToggle[aria-checked=true]{color:#5ee0a0;background:#173d30;border-color:#269866}#ttsToggle .ttsWaves{display:none}#ttsToggle[aria-checked=true] .ttsWaves{display:inline}#ttsToggle[aria-checked=true] .ttsMute{display:none} .switchTrack{display:inline-block;width:34px;height:20px;border-radius:12px;background:#666;position:relative} .switchTrack:after{content:"";position:absolute;left:3px;top:3px;width:14px;height:14px;border-radius:50%;background:white;transition:transform .15s} #ttsToggle[aria-checked=true] .switchTrack{background:#16864c} #ttsToggle[aria-checked=true] .switchTrack:after{transform:translateX(14px)}#collapse{flex:none;width:30px;height:30px;margin:0;padding:0}section.collapsed{width:max-content;padding:8px 10px}#body[hidden]{display:none!important}section{max-height:90vh;overflow:auto;box-sizing:border-box;max-width:calc(100vw - 32px)}select{box-sizing:border-box}.tabbar{display:flex;flex-wrap:wrap;gap:3px;margin:8px 0}.tabbar button{flex:1;padding:5px 3px;font-size:12px;margin:0}.tabbar button[aria-selected=true]{background:#006d91}.tabpane[hidden]{display:none!important} .group{background:#242424;padding:10px;border-radius:8px;margin:8px 0}.group label,[data-pane="5"] label{display:block;margin:8px 0}section{width:390px}section.collapsed{width:max-content}#captionPreview{height:150px;position:relative;background:linear-gradient(140deg,#304c54,#17252c);overflow:hidden;border-radius:8px;margin:8px 0} .metrics{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0}.metric{background:#262626;border-radius:7px;padding:8px;min-width:0;overflow-wrap:anywhere}.metric span{display:block;color:#aaa;font-size:11px;margin-bottom:4px}.metric strong{font-size:14px;font-weight:600}.meter{height:7px;background:#444;border-radius:5px;overflow:hidden;margin-top:6px}.meter i{display:block;height:100%;background:#38bdf8}details{margin:8px 0}summary{cursor:pointer}input[type=number]{width:65px}input[type=range]{max-width:100%}pre{font-size:12px} .rawMetric{display:none!important}section{width:370px;padding:12px;background:#191b20;font:13px/1.45 Arial}header{position:sticky;top:-12px;background:#191b20;z-index:3;padding:8px 0}header b{font-size:14px}.tabbar{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}.tabbar button{padding:8px 4px;background:#272a31;border-color:#383c45}.tabbar button[aria-selected=true]{background:#075d78;border-color:#2796b5}.group,details{background:#22252b;border:1px solid #343841;border-radius:8px;padding:10px;margin:8px 0}details details{padding:7px;background:#191b20}summary{font-weight:600;color:#e1e5eb}label{display:block;margin:7px 0}input[type=checkbox]{accent-color:#26a8c7;vertical-align:middle}input[type=range]{accent-color:#38bdf8;width:100%;padding:0}input[type=color]{width:42px;height:28px;padding:2px;vertical-align:middle}select{margin:4px 0 8px}button{padding:7px 10px}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #38bdf8}small{line-height:1.5;overflow-wrap:anywhere}.metrics{gap:7px}.metric{background:#22252b;border:1px solid #343841}.metric strong{font-size:16px}.metric.wide{grid-column:1/-1}.metric.wide strong{font-size:23px}.meter{height:8px}.meter i{background:#39b98a}#status{border-top:1px solid #343841;padding-top:8px}#inspectSummary{background:#191b20;padding:8px;border-radius:6px} .pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pair label{min-width:0}.sectionTitle{font-weight:600;margin:12px 0 4px;color:#e1e5eb} .muted{color:#aab1bc;font-size:12px} [hidden]{display:none!important}</style><section><header><b>Web Voice-over v${VERSION}</b><button id="ttsToggle" role="switch" aria-checked="false" aria-label="TTS" title="Bật/tắt TTS"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3z"/><g class="ttsWaves"><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/></g><path class="ttsMute" d="m16 9 5 6m0-6-5 6"/></svg></button><button id="collapse" aria-label="Thu gon" aria-expanded="true" title="Thu gon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg></button></header><div id="body"><div id="videoControls"><button id="videoPlay" aria-label="Play">▶</button><button id="captionToggle" aria-pressed="true" aria-label="Ẩn phụ đề">CC</button><select id="videoRate" aria-label="Tốc độ video mặc định"></select><span id="videoTime">--:-- / --:--</span></div><div id="volumeControls"><label>Video <output id="videoVolumeOut">100%</output><input type="range" id="videoVolume" min="0" max="100" value="100" aria-label="Âm lượng video"></label><label>TTS <output id="ttsVolumeOut">100%</output><input type="range" id="ttsVolume" min="0" max="100" value="100" aria-label="Âm lượng TTS"></label></div><nav class="tabbar" role="tablist"><button role="tab" data-tab="0">Video</button><button role="tab" data-tab="1">Dịch</button><button role="tab" data-tab="2">TTS</button><button role="tab" data-tab="3">Buffer</button><button role="tab" data-tab="4">Debug</button><button role="tab" data-tab="5">Caption</button></nav><div class="tabpane" data-pane="0"><small id="media"></small><small id="verified" style="color:#4ade80;overflow-wrap:anywhere">Chưa xác minh — TTS khóa</small><small id="capture"></small><label><input id="api" type="checkbox" checked> API fallback</label><button id="load">Lấy subtitle</button><select id="tracks"></select><div class="group"><b>Gộp phụ đề</b><label><input id="mergeCue" type="checkbox" checked> Gộp cue thành câu</label><label>Khoảng cách tối đa (ms) <input id="mergeGap" type="number" min="0" max="1500" step="50" value="500"></label><label>Thời lượng tối đa (s) <input id="mergeLength" type="number" min="2" max="20" value="8"></label></div></div><div class="tabpane" data-pane="1" hidden><div><label><input id="translate" type="checkbox" checked> Dịch → Tiếng Việt</label></div><small id="translationStatus"></small><div><label><input id="fallbackEnabled" type="checkbox" checked> Bật fallback</label> </div><details><summary>Translation Context</summary><small id="contextMeta"></small><label><input type="checkbox" id="contextAuto"> Title / Tags / Description</label><div>Trước <select id="contextPrev"></select> Sau <select id="contextNext"></select></div><select id="contextStyle"><option value="auto">Auto</option><option value="modern">Hiện đại</option><option value="wuxia">Võ hiệp</option><option value="xianxia">Tiên hiệp</option><option value="historical">Cổ trang</option><option value="technical">Kỹ thuật</option><option value="literal">Sát nghĩa</option></select><small id="contextStatus"></small></details><details><summary>Prompt Editor</summary><label>Single</label><textarea id="promptSingle" rows="5"></textarea><label>Batch</label><textarea id="promptBatch" rows="5"></textarea><button id="promptSave">Áp dụng</button><button id="promptReset">Mặc định</button><small id="promptStatus"></small></details></div><div class="tabpane" data-pane="2" hidden><select id="engine"><option value="edge">Edge TTS Audio</option><option value="system">Web Speech (hệ thống)</option></select><select id="edgeVoice"><option value="vi-VN-HoaiMyNeural">Hoài My · Tiếng Việt</option><option value="vi-VN-NamMinhNeural">Nam Minh · Tiếng Việt</option></select><label><input id="speechFallback" type="checkbox" checked> Web Speech dự phòng</label><select id="voices"></select><small id="voiceStatus"></small><label>Tốc độ tối thiểu <input id="minRate" type="number" min="0.5" max="2" step="0.1" value="0.8"></label><br><label>Tốc độ tối đa <input id="rate" type="number" min="0.5" max="2" step="0.1" value="1.5"></label><label><input id="adaptiveRate" type="checkbox" checked> Tự giảm tốc video</label><label>Tốc độ video tối thiểu (%) <input id="videoFloor" type="number" min="50" max="100" step="5" value="80"></label><small>Video luôn chạy — bỏ câu đã hết thời gian, không dừng video để chờ TTS.</small><small id="sync"></small></div><div class="tabpane" data-pane="3" hidden><small class="rawMetric" id="bufferDetail">Chưa phát</small><b>Bản dịch</b><div class="metrics" id="bufferDetailCards"></div><small class="rawMetric" id="audioStats">Audio buffer: 0</small><b>Audio TTS</b><div class="metrics" id="audioStatsCards"></div></div><div class="tabpane" data-pane="4" hidden><details open><summary>Debug Monitor</summary><small class="rawMetric" id="debug"></small><b>Phát video</b><div class="metrics" id="debugCards"></div></details><details><summary>Translation Inspector</summary><select id="inspectFilter"><option value="all">Tất cả</option><option value="error">Lỗi / một phần</option><option>Batch</option><option>Single</option></select><select id="inspectList"></select><button id="inspectCopy">Sao chép chi tiết</button><button id="inspectExport">Export JSON</button><button id="inspectClear">Xóa</button><pre id="inspectSummary" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre><details><summary>Prompt và JSON đầy đủ</summary><pre id="inspectDetail" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow:auto"></pre></details></details></div><div class="tabpane" data-pane="5" hidden><details open><summary>Subtitle trên video</summary><div id="captionPreview"><span id="captionSample">Ngươi chính là Quỷ Đế sao?</span></div><label>Font <select id="subFont"><option value="Arial" selected>Arial</option><option value="Segoe UI">Segoe UI</option><option value="Tahoma">Tahoma</option><option value="Verdana">Verdana</option><option value="Times New Roman">Times New Roman</option></select></label><label>Kiểu chữ <select id="subWeight"><option value="400">Thường</option><option value="600" selected>Vừa</option><option value="700">Đậm</option></select></label><label>Ngôn ngữ <select id="subMode"><option value="vi" selected>Tiếng Việt</option><option value="zh">Tiếng Trung</option><option value="both">Song ngữ</option></select></label><label>Màu chữ <input id="subColor" type="color" value="#ffffff"></label><label>Màu nền <input id="subBg" type="color" value="#000000"></label><label>Độ đậm nền (%) <input id="subOpacity" type="range" value="50" min="0" max="100" step="1"> <output id="subOpacityOut"></output></label><label>Viền chữ (px) <input id="subOutline" type="range" value="1" min="0" max="4" step="1"> <output id="subOutlineOut"></output></label><label>Chiều rộng (%) <input id="subWidth" type="range" value="90" min="30" max="100" step="1"> <output id="subWidthOut"></output></label><label>Khoảng cách dòng <input id="subSpacing" type="range" value="1.3" min="1" max="2" step="0.1"> <output id="subSpacingOut"></output></label><button id="captionReset">Khôi phục mặc định</button><div><label><input id="subVisible" type="checkbox" checked> Hiện subtitle trên video</label></div><div><label>Cỡ chữ: <output id="subSizeOut">16</output> px <input id="subSize" type="range" min="10" max="48" value="16"></label></div><div><label>Vị trí từ đáy: <output id="subBottomOut">65</output> px <input id="subBottom" type="range" min="0" max="200" value="65"></label></div></details><div><label><input id="skipMusic" type="checkbox" checked> Bỏ TTS lời bài hát / nhạc</label></div><div><label><input id="showMusic" type="checkbox" checked> Hiện subtitle nhạc</label></div><button id="export">JSON</button></div><small id="status">Ready</small></div></section>`;
        for(const r of [.5,.75,.8,.9,1,1.1,1.25,1.5,1.75,2])$('videoRate').add(new Option(r+'x',String(r)));
        $('videoRate').onchange=()=>{saveVideoRate(Number($('videoRate').value));speedHold=null;if(video)video.playbackRate=preferredRate;renderVideoControls();wake();};
        $('videoPlay').onclick=()=>{if(video){if(video.paused||video.ended)video.play().catch(e=>status(String(e)));else video.pause();}};renderVideoControls();
        $('videoVolume').oninput=()=>{if(video){try{video.volume=Number($('videoVolume').value)/100;}catch{}onVideoVolumeChange();}};
        $('ttsVolume').oninput=()=>{ttsVolume=Number($('ttsVolume').value)/100;try{localStorage.setItem('bili-ai-tts-volume',String(ttsVolume));}catch{}if(audioPlayer)audioPlayer.volume=ttsVolume;renderVolumes();};renderVolumes();
        const pane=n=>root.querySelector('[data-pane="'+n+'"]');
        const nav=root.querySelector('.tabbar');
        for(const n of [0,2,5,1,3,4])nav.append(root.querySelector('[data-tab="'+n+'"]'));
        const group=(parent,title,nodes)=>{const g=document.createElement('div');g.className='group';const b=document.createElement('b');b.textContent=title;g.append(b,...nodes);parent.append(g);return g;};
        const labelOf=id=>$(id).closest('label')||$(id);
        const vp=pane(0), merge=vp.querySelector('.group');
        group(vp,'Nguồn phụ đề',[$('tracks'),$('load'),labelOf('api')]);
        const tech=document.createElement('details');tech.innerHTML='<summary>Thông tin xác minh</summary>';tech.append($('verified'),$('capture'));vp.append(tech);
        const tp=pane(2);
        const voiceTest=document.createElement('button');voiceTest.textContent='Thử giọng hệ thống';voiceTest.onclick=()=>{if(!systemSpeechAvailable()){$('voiceStatus').textContent='Web Speech không khả dụng';return;}if(active||enabled){$('voiceStatus').textContent='Tắt TTS trước khi thử giọng';return;}const v=voices.find(v=>v.voiceURI===$('voices').value),u=new pageWindow.SpeechSynthesisUtterance(voiceLanguage()==='vi'?'Xin chào, đây là giọng đọc hệ thống.':voiceLanguage()==='zh'?'你好，这是系统语音。':'Hello, this is a system voice test.');if(v)u.voice=v;u.volume=ttsVolume;u.lang=v?.lang||({vi:'vi-VN',zh:'zh-CN',en:'en-US'}[voiceLanguage()]||voiceLanguage());u.onstart=()=>{$('voiceStatus').textContent='System TTS · '+(v?.name||u.lang);};u.onerror=e=>{$('voiceStatus').textContent='System TTS lỗi: '+e.error;};u.onend=()=>{$('voiceStatus').textContent='Đã đọc thử';};try{synth.cancel();synth.speak(u);}catch(e){$('voiceStatus').textContent=e.message;}};
        group(tp,'Giọng đọc',[$('engine'),$('edgeVoice'),$('voices'),labelOf('speechFallback'),voiceTest,$('voiceStatus')]);
        const rates=document.createElement('div');rates.className='pair';rates.append(labelOf('minRate'),labelOf('rate'));group(tp,'Tốc độ đọc (x)',[rates]);
        group(tp,'Khớp thời lượng',[labelOf('adaptiveRate'),labelOf('videoFloor')]);tp.append($('sync'));for(const el of [...tp.children])if(el.tagName==='BR')el.remove();
        const cp=pane(5), cd=cp.querySelector('details');cd.replaceWith(...cd.children);cp.querySelector('summary')?.remove();
        labelOf('subVisible').hidden=true;cp.prepend(labelOf('subMode'),$('captionPreview'));cp.append(merge);merge.classList.add('mergeCompact');
        group(cp,'Hiển thị',[labelOf('subSize'),labelOf('subBottom')]);
        group(cp,'Kiểu chữ và nền',[labelOf('subFont'),labelOf('subWeight'),labelOf('subColor'),labelOf('subBg'),labelOf('subOpacity'),labelOf('subOutline'),labelOf('subWidth'),labelOf('subSpacing')]).classList.add('captionAdvanced');
        group(cp,'Nhạc và xuất phụ đề',[labelOf('skipMusic'),labelOf('showMusic'),$('export')]);cp.append($('captionReset'));for(const el of [...cp.children])if(el.tagName==='DIV'&&!el.children.length)el.remove();
        const dp=pane(4), inspectorPanel=$('inspectList').closest('details');inspectorPanel.open=true;dp.prepend(inspectorPanel);dp.querySelector('details:nth-child(2)')?.removeAttribute('open');
        const bp=pane(3);
        const cfgPanel=document.createElement('details');cfgPanel.open=true;cfgPanel.innerHTML='<summary>Cài đặt buffer</summary>';bp.append(cfgPanel);
        const configFields=[['batchMax','Batch (cue)',1,15],['bufferMax','Tải trước tối đa (cue)',1,600]];
        const cfgGrid=document.createElement('div');cfgGrid.className='compactGrid';cfgPanel.append(cfgGrid);
        for(const [id,label,min,max] of configFields){const l=document.createElement('label');l.textContent=label;const e=document.createElement('input');Object.assign(e,{id,type:'number',min,max,step:1,defaultValue:bufferDefaults[id],value:bufferConfig[id]});l.append(e);cfgGrid.append(l);}
        function saveBuffer(){for(const [id,,min,max] of configFields){const e=$(id);bufferConfig[id]=clamp(e.value!==''&&Number.isFinite(+e.value)?Math.round(+e.value):bufferDefaults[id],min,max);}normalizeBuffer();for(const [id] of configFields)$(id).value=bufferConfig[id];bufferEnd=-1;nextTranslation=nextAudio=nextMetrics=0;try{localStorage.setItem('bili-ai-buffer-unified',JSON.stringify({batchMax:bufferConfig.batchMax,bufferMax:bufferConfig.bufferMax}));}catch{status('Không lưu được cài đặt');}wake();}
        for(const [id] of configFields)$(id).onchange=()=>saveBuffer(id);saveBuffer();
        const resetCfg=document.createElement('button');resetCfg.textContent='Mặc định';resetCfg.onclick=()=>{for(const [id] of configFields)$(id).value=bufferDefaults[id];saveBuffer();};cfgPanel.append(resetCfg);
        const style=document.createElement('style');style.textContent=`section{width:420px;max-height:calc(100vh - 40px);overflow:hidden;display:flex;flex-direction:column;padding:9px;font-size:12px}header,.tabbar{flex:none}.tabbar{display:grid;grid-template-columns:repeat(3,1fr);position:sticky;top:0;background:#181818;z-index:2;margin:5px 0}#body{min-height:0;overflow:hidden;display:flex;flex-direction:column}.tabpane{min-height:0;overflow:auto;overscroll-behavior:contain}.group{padding:6px;margin:4px 0}.group label,[data-pane="5"] label{margin:3px 0}button,select,input{padding:3px;font-size:12px}select{margin:2px 0}small{margin:3px 0}details{margin:3px 0;padding:4px}#captionPreview{height:78px;margin:4px 0}.compactGrid,.pair{display:grid;grid-template-columns:1fr 1fr;gap:4px 8px}.compactGrid label{display:flex;flex-direction:column;gap:2px}.compactGrid input{width:100%;box-sizing:border-box}.metric{padding:5px}.metrics{gap:4px;margin:4px 0}.metric strong{font-size:12px}#status{flex:none;max-height:32px;overflow:hidden}input[type=range]{max-width:100px}input[type=number]{max-width:90px}textarea{max-height:100px}#inspectSummary{max-height:130px;overflow:auto}section.collapsed{width:max-content}`;root.append(style);
        for(const g of cp.querySelectorAll('.group')){const labels=[...g.querySelectorAll(':scope > label')];if(labels.length>1){const grid=document.createElement('div');grid.className='compactGrid';grid.append(...labels);g.append(grid);}}
        // Compact controls, preserving existing IDs and persistence handlers.
        for(const id of ['subSize','subSpacing','subOpacity','subOutline','subBottom','subWidth']){const input=$(id),label=labelOf(id),output=label.querySelector('output');const titles={subSize:'Cỡ chữ',subSpacing:'Khoảng cách dòng',subOpacity:'Độ đậm nền',subOutline:'Viền chữ',subBottom:'Vị trí đáy',subWidth:'Chiều rộng'};const units={subSize:'px',subSpacing:'×',subOpacity:'%',subOutline:'px',subBottom:'px',subWidth:'%'};const line=document.createElement('span');line.className='rangeHead';const name=document.createElement('span');name.textContent=titles[id];const val=document.createElement('span');val.append(output,document.createTextNode(' '+units[id]));line.append(name,val);label.replaceChildren(line,input);label.classList.add('rangeLabel');}
        for(const [id,title] of configFields){const input=$(id),label=input.parentElement;const match=title.match(/^(.*?) \((.*?)\)$/);const name=document.createElement('span');name.textContent=match?match[1]:title;const unit=document.createElement('span');unit.textContent=match?match[2]:'';label.replaceChildren(name,input,unit);}
        const music=labelOf('skipMusic').closest('.group');const musicDetails=document.createElement('details');musicDetails.innerHTML='<summary>Nhạc và xuất phụ đề</summary>';musicDetails.append(...[...music.children].filter(x=>x.tagName!=='B'));music.replaceWith(musicDetails);
        const compact=document.createElement('style');compact.textContent=`section{font:12px/1.3 Arial,sans-serif;padding:7px;max-height:calc(100vh - 24px)}header{position:static;padding:2px 0;min-height:30px}#collapse{width:26px;height:26px}.tabbar{gap:3px;margin:4px 0}.tabbar button{height:28px;padding:3px}.tabpane{scrollbar-width:thin;scrollbar-color:#555 #191b20}.tabpane::-webkit-scrollbar{width:5px}.tabpane::-webkit-scrollbar-thumb{background:#555;border-radius:4px}.group,details{padding:5px;margin:3px 0}.group>b{font-size:11px;color:#b8c2ce}.compactGrid{gap:3px 8px}.compactGrid label{margin:1px 0;gap:1px}select,button,input{box-sizing:border-box}select,input[type=number]{height:26px}button{margin:2px;padding:3px 6px}#captionPreview{height:64px;margin:3px 0}.rangeHead{display:flex;justify-content:space-between;gap:3px;font-size:11px}.rangeLabel input[type=range]{width:100%;max-width:none;height:16px;margin:0}.rangeLabel output{display:inline}input[type=color]{height:22px;width:100%}#status{padding:2px 0;margin:2px 0;font-size:11px}.metric{padding:3px 5px;border:0;background:transparent}.metric span{display:inline;margin-right:5px}.metric.wide{background:#22252b}.metric.wide strong{font-size:18px}.metrics{gap:2px}.metric.wide span{display:block}.meter{height:5px;margin-top:3px}[data-pane="3"] .compactGrid{display:block}[data-pane="3"] .compactGrid label{display:grid;grid-template-columns:1fr 65px 48px;align-items:center;gap:5px;margin:2px 0}[data-pane="3"] .compactGrid input{height:24px}[data-pane="3"] .metric:has(strong:empty){display:none}#inspectSummary{white-space:normal!important;font:12px/1.35 Arial;max-height:240px;padding:4px}.inspectRow{padding:5px 0;border-bottom:1px solid #343841}.inspectRow small{color:#aab1bc;margin:0 0 2px}#inspectDetail{scrollbar-width:thin}section.collapsed{width:max-content}`;root.append(compact);
        const advanced=cp.querySelector('.captionAdvanced'), advancedDetails=document.createElement('details');advancedDetails.innerHTML='<summary>Kiểu chữ và nền</summary>';advancedDetails.append(...[...advanced.children].filter(x=>x.tagName!=='B'),$('captionReset'));advanced.replaceWith(advancedDetails);
        const controlsStyle=document.createElement('style');controlsStyle.textContent='#videoControls{display:flex;align-items:center;gap:5px;flex:none}#volumeControls{display:grid;grid-template-columns:1fr 1fr;gap:8px;flex:none}#volumeControls label{display:grid;grid-template-columns:1fr auto;gap:0 4px;margin:2px 0;font-size:11px}#volumeControls input{grid-column:1/-1;width:100%;max-width:none;height:18px;margin:0}#volumeControls output{color:#bbb}#videoControls button{width:30px;height:28px;margin:0;display:grid;place-items:center}#videoRate{width:auto;max-width:75px}#videoTime{margin-left:auto;font-size:11px;font-variant-numeric:tabular-nums;color:#bbb}#captionToggle[aria-pressed=true]{background:#075d78;border-color:#2796b5}#captionPreview{height:48px}.mergeCompact label:has(#mergeCue){grid-column:1/-1}.mergeCompact input[type=number]{max-width:none;width:100%}';root.append(controlsStyle);
        const tabs=[...root.querySelectorAll('[data-tab]')],panes=[...root.querySelectorAll('[data-pane]')];
        function selectTab(i){try{localStorage.setItem('bili-ai-tab',i);}catch{}tabs.forEach(b=>b.setAttribute('aria-selected',String(Number(b.dataset.tab)===i)));panes.forEach(p=>p.hidden=Number(p.dataset.pane)!==i);if(i===4)renderInspector();renderMetrics();}tabs.forEach(b=>b.onclick=()=>selectTab(Number(b.dataset.tab)));selectTab(clamp(Number(localStorage.getItem('bili-ai-tab')||0),0,5));

        const captionDefaults={"subSize": "16", "subBottom": "65", "subVisible": true, "subFont": "Arial", "subWeight": "600", "subMode": "vi", "subColor": "#ffffff", "subBg": "#000000", "subOpacity": "50", "subOutline": "1", "subWidth": "90", "subSpacing": "1.3"};
        function saveCaption(id){const el=$(id);if($(id+'Out'))$(id+'Out').textContent=el.value;try{localStorage.setItem('bili-ai-'+id,el.type==='checkbox'?String(el.checked):el.value);}catch{}}
        for(const id of Object.keys(captionDefaults)){const el=$(id);try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null){if(el.type==='checkbox')el.checked=v==='true';else el.value=v;}}catch{}el.oninput=()=>{saveCaption(id);applyOverlayStyle();};saveCaption(id);}
        $('captionToggle').onclick=()=>{const el=$('subVisible');el.checked=!el.checked;saveCaption('subVisible');applyOverlayStyle();wake();};
        $('captionReset').onclick=()=>{for(const [id,v] of Object.entries(captionDefaults)){const el=$(id);if(el.type==='checkbox')el.checked=v;else el.value=v;saveCaption(id);}applyOverlayStyle();};applyOverlayStyle();
        for(const id of ['mergeCue','mergeGap','mergeLength','skipMusic','showMusic']){const el=$(id);try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null){if(el.type==='checkbox')el.checked=v==='true';else el.value=v;}}catch{}el.addEventListener('change',()=>{if(el.type==='number')el.value=clamp(el.value!==''&&Number.isFinite(Number(el.value))?Number(el.value):Number(el.defaultValue),Number(el.min),Number(el.max));try{localStorage.setItem('bili-ai-'+id,el.type==='checkbox'?String(el.checked):el.value);}catch{}if(id.startsWith('merge')){ $('mergeGap').disabled=$('mergeLength').disabled=!$('mergeCue').checked;if(segments.length)rebuildSpeech();}});} $('mergeGap').disabled=$('mergeLength').disabled=!$('mergeCue').checked;

        for(const id of ['adaptiveRate','videoFloor']){const el=$(id);try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null){if(el.type==='checkbox')el.checked=v==='true';else el.value=v;}}catch{}el.onchange=()=>{try{localStorage.setItem('bili-ai-'+id,el.type==='checkbox'?String(el.checked):el.value);}catch{}if(id==='videoFloor')el.value=clamp(Number(el.value)||80,50,100);restoreVideoRate();cancelAudioJobs();wake();};}
        const promptFields={single:'promptSingle',batch:'promptBatch'};
        const fillPrompts=()=>{for(const [k,id] of Object.entries(promptFields))$(id).value=prompts[k];};fillPrompts();
        const savePrompts=()=>{invalidateTranslation();stop();translations.clear();reposition();try{localStorage.setItem('bili-ai-prompts',JSON.stringify(prompts));}catch{}$('promptStatus').textContent='Đã áp dụng; cache dịch đã xóa';};
        $('promptSave').onclick=()=>{for(const [k,id] of Object.entries(promptFields))prompts[k]=$(id).value.trim()||promptDefaults[k];savePrompts();};$('promptReset').onclick=()=>{prompts={...promptDefaults};fillPrompts();savePrompts();};
        $('inspectFilter').onchange=renderInspector;$('inspectCopy').onclick=async()=>{try{await navigator.clipboard.writeText($('inspectDetail').textContent);status('Đã sao chép');}catch{status('Không thể sao chép; dùng Export JSON');}};$('inspectList').onchange=showInspection;$('inspectExport').onclick=()=>download('translation-inspector.json',JSON.stringify(inspector,null,2),false);$('inspectClear').onclick=()=>{inspector.length=0;renderInspector();};
        for(const id of ['minRate','rate']){try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null)$(id).value=v;}catch{}$(id).onchange=()=>{const lo=minRate(),hi=maxRate();$('minRate').value=lo;$('rate').value=hi;try{localStorage.setItem('bili-ai-minRate',lo);localStorage.setItem('bili-ai-rate',hi);}catch{}};}
        $('contextAuto').checked=contextConfig.auto;$('contextStyle').value=contextConfig.style;
        for(const [id,k] of [['contextPrev','prev'],['contextNext','next']]){for(let i=0;i<=10;i++)$(id).add(new Option(String(i),String(i)));$(id).value=String(contextConfig[k]);}

        for(const id of ['engine','edgeVoice'])$(id).onchange=()=>{edgeCooldownUntil=0;cancelAudioJobs();stop();reposition();loadVoices();};

        $('fallbackEnabled').onchange=()=>{invalidateTranslation();stop();reposition();wake();};$('translate').onchange=()=>{invalidateTranslation();stop();reposition();$('voices').value='';loadVoices();};$('collapse').onclick=()=>{const anchor=host.getBoundingClientRect();const collapsed=!$('body').hidden;$('body').hidden=collapsed;root.querySelector('section').classList.toggle('collapsed',collapsed);$('collapse').innerHTML=collapsed?'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>':'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>';$('collapse').setAttribute('aria-expanded',String(!collapsed));$('collapse').title=collapsed?'Mo rong':'Thu gon';$('collapse').setAttribute('aria-label',$('collapse').title);if(positionMoved){const r=host.getBoundingClientRect();placePanel(anchor.right-r.width,anchor.top);savePanelPosition();}};$('skipMusic').onchange=()=>{if(segments.length)rebuildSpeech();};$('load').onclick=analyze;$('tracks').onchange=()=>loadTrack(Number($('tracks').value));$('ttsToggle').onclick=()=>{enabled=!enabled;$('ttsToggle').setAttribute('aria-checked',String(enabled));if(enabled){synth?.resume();loadVoices();reposition();tick();}else{invalidateTranslation();stop();}};$('export').onclick=()=>{if(segments.length)download('subtitle.json',JSON.stringify(segments,null,2),false);};
        // Persist controls previously missing storage; existing handlers remain intact.
        for(const [id,title,anchor] of [['primaryProvider','Dịch chính',$('fallbackEnabled')],['fallbackProvider','Fallback',$('fallbackEnabled')]]){const label=document.createElement('label');label.textContent=title;const sel=document.createElement('select');sel.id=id;sel.innerHTML='<option value="index">Index 35B</option><option value="index9">Index 9B</option>'+'<option value="stv">Sáng Tác Việt</option>';try{const saved=localStorage.getItem('bili-ai-'+id);sel.value=['index','index9','stv'].includes(saved)?saved:(saved==='vp'||id==='fallbackProvider')?'stv':'index';if(!saved?.startsWith('custom:'))localStorage.setItem('bili-ai-'+id,sel.value);}catch{}label.append(sel);anchor.closest('label').before(label);sel.onchange=()=>{try{localStorage.setItem('bili-ai-'+id,sel.value);}catch{}invalidateTranslation();stop();reposition();wake();};}
        for(const id of ['engine','edgeVoice','speechFallback','translate','api','fallbackEnabled']){const el=$(id);try{const v=localStorage.getItem('bili-ai-'+id)??(id==='fallbackEnabled'?localStorage.getItem('bili-ai-stvEnabled'):null);if(v!==null){if(el.type==='checkbox')el.checked=v==='true';else if([...el.options].some(o=>o.value===v))el.value=v;}}catch{}el.addEventListener('change',()=>{try{localStorage.setItem('bili-ai-'+id,el.type==='checkbox'?String(el.checked):el.value);}catch{status('Không lưu được cài đặt');}});}
        $('voices').addEventListener('change',()=>{try{localStorage.setItem('bili-ai-voice-'+voiceLanguage(),$('voices').value);}catch{}});
        for(const id of ['contextAuto','contextPrev','contextNext','contextStyle'])$(id).addEventListener('change',applyContext);
        for(const id of Object.values(promptFields))$(id).addEventListener('change',()=>{$('promptSave').click();});
        $('ttsToggle').addEventListener('click',()=>{try{localStorage.setItem('bili-ai-enabled',String(enabled));}catch{}});
        try{enabled=siteAdapter.id==='bilibili'&&localStorage.getItem('bili-ai-enabled')==='true';$('ttsToggle').setAttribute('aria-checked',String(enabled));}catch{}
        // Drag the header without interfering with interactive controls.
        const dragHandle=root.querySelector('header');dragHandle.style.touchAction='none';dragHandle.style.cursor='grab';dragHandle.style.userSelect='none';$('collapse').style.touchAction='none';
        let drag=null,ignoreDragClickUntil=0,positionMoved=false;
        function panelViewport(){const v=window.visualViewport, p=findPlayerContainer(video||siteAdapter.selectVideo()),r=p?.getBoundingClientRect();return r&&r.width>0&&r.height>0?{left:r.left,top:r.top,width:r.width,height:r.height}:{left:v?.offsetLeft||0,top:v?.offsetTop||0,width:v?.width||innerWidth,height:v?.height||innerHeight};}
        function placePanel(x,y){
            const r=host.getBoundingClientRect();
            const b=panelViewport(),dock=host.dataset.wvDock;
            if(dock==='left')x=b.left;else if(dock==='right')x=b.left+b.width-r.width;
            host.style.left=Math.max(b.left,Math.min(Math.max(b.left,b.left+b.width-r.width),x))+'px';
            host.style.top=Math.max(b.top,Math.min(Math.max(b.top,b.top+b.height-r.height),y))+'px';
            host.style.right='auto';host.style.bottom='auto';
        }
        function savePanelPosition(){const r=host.getBoundingClientRect();try{localStorage.setItem('bili-ai-panel-position',JSON.stringify({x:r.left,y:r.top}));}catch{}}
        dragHandle.addEventListener('pointerdown',e=>{
            if(drag||!e.isPrimary||e.button!==0)return;
            if(e.target.closest('[data-id][data-origin],.wvEdit'))return;
            const r=host.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false,grip:!!e.target.closest('.wvGrip')};
            if(drag.grip){dragHandle.setPointerCapture(e.pointerId);e.preventDefault();}
            // Capture only after a real drag, preserving normal button taps.
        });
        dragHandle.addEventListener('pointermove',e=>{
            if(!drag||drag.id!==e.pointerId)return;
            const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
            if(!drag.moved&&Math.hypot(dx,dy)<(drag.grip?1:6))return;
            if(!drag.moved&&!dragHandle.hasPointerCapture(e.pointerId))dragHandle.setPointerCapture(e.pointerId);
            drag.moved=true;positionMoved=true;dragHandle.style.cursor='grabbing';placePanel(drag.left+dx,drag.top+dy);if(e.cancelable)e.preventDefault();
        });
        function endPanelDrag(e){
            if(!drag||drag.id!==e.pointerId)return;
            if(drag.moved){ignoreDragClickUntil=performance.now()+350;savePanelPosition();}
            drag=null;dragHandle.style.cursor='grab';
            if(dragHandle.hasPointerCapture(e.pointerId))dragHandle.releasePointerCapture(e.pointerId);
        }
        root.addEventListener('pointerup',endPanelDrag);dragHandle.addEventListener('pointercancel',endPanelDrag);dragHandle.addEventListener('lostpointercapture',endPanelDrag);
        dragHandle.addEventListener('click',e=>{if(e.isTrusted&&performance.now()<ignoreDragClickUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
        function clampPanel(){if(positionMoved){const r=host.getBoundingClientRect();placePanel(r.left,r.top);}}
        $('collapse').addEventListener('click',()=>requestAnimationFrame(clampPanel));
        dragHandle.addEventListener('pointerleave',e=>{if(drag&&!drag.moved)endPanelDrag(e);});
        window.addEventListener('resize',clampPanel);window.visualViewport?.addEventListener('resize',clampPanel);window.visualViewport?.addEventListener('scroll',clampPanel);
        $('collapse').addEventListener('click',()=>{try{localStorage.setItem('bili-ai-collapsed',String($('body').hidden));}catch{}});try{if(localStorage.getItem('bili-ai-collapsed')==='true')$('collapse').click();}catch{}
        try{const pos=JSON.parse(localStorage.getItem('bili-ai-panel-position')||'null');if(pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.y)){positionMoved=true;placePanel(pos.x,pos.y);}}catch{}
        try{if(/Android/i.test(navigator.userAgent)&&localStorage.getItem('bili-ai-engine')===null)$('engine').value='system';}catch{}synth?.addEventListener?.('voiceschanged',loadVoices);loadVoices();setTimeout(loadVoices,1000);setTimeout(loadVoices,3000);updateStatusByCapture();
        const testBox=document.createElement('div');testBox.style.cssText='padding:6px;border:1px solid #555';const runButton=document.createElement('button'),exportButton=document.createElement('button'),testStatus=document.createElement('pre');runButton.textContent='Run provider tests';exportButton.textContent='Export report JSON';testStatus.style.whiteSpace='pre-wrap';testBox.append(runButton,exportButton,testStatus);$('inspectList').parentElement.append(testBox);
        let report=[];runButton.onclick=async()=>{runButton.disabled=true;report=[];try{for(const p of ['index','index9','stv']){const started=performance.now();const result=await new Promise(resolve=>providerBatch(p,[{contextIndex:1,text:'你是谁？'}],'Translate into Vietnamese. Return only dialogue: 你是谁？',(error,values)=>resolve({provider:p,error,values,ms:performance.now()-started})));report.push(result);testStatus.textContent=JSON.stringify(report,null,2);}}finally{runButton.disabled=false;}};
        exportButton.onclick=()=>download('bilibili-runtime-report.json',JSON.stringify({version:VERSION,tests:report,latencies:providerSamples,audio:{generated:audioGenerated,errors:audioErrors,underruns:audioUnderruns,bytes:audioBytes},skippedLate},null,2),false);
        installCustomProviderEditor();
        installCustomTtsEditor(voiceTest);
        const layout=installControlLayout({viewport:panelViewport,place:(x,y)=>{positionMoved=true;placePanel(x,y);},save:savePanelPosition});
        let nativeButton=null, nativeMenu=null, nativeItem=null, nativeNav=null, playerRoot=null, lastAction=performance.now(), nativeOpen=false, nativePage='', nativeOriginal=new Map();
        const nativeIds=[['source','Nguồn phụ đề'],['translate','Dịch thuật'],['engine','Giọng đọc'],['font','Kiểu phụ đề'],['sync','Đồng bộ'],['merge','Gộp cue'],['volume','Âm lượng TTS'],['buffer','Buffer'],['debug','Debug']];
        const activity=()=>{lastAction=performance.now();if(!host.hasAttribute('data-wv-native'))host.style.opacity='1';};
        function restoreNativeOriginal(){for(const [el,display] of nativeOriginal)el.style.display=display;nativeOriginal.clear();}
        function removeNativeMenu(){restoreNativeOriginal();host.hidden=true;if(nativeNav?.contains(host))(playerRoot||document.body).append(host);nativeItem?.remove();nativeNav?.remove();nativeMenu=nativeItem=nativeNav=null;nativeOpen=false;nativePage='';nativeRefresh=[];layout.close();}
        // Render the live settings model as light-DOM controls, without cloning IDs or handlers.
        // Player-independent style sampling. Never clone event handlers, IDs or data attributes.
        const visualProps=['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','color','backgroundColor','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','borderStyle','borderColor','borderRadius','paddingTop','paddingRight','paddingBottom','paddingLeft','boxShadow','gap','alignItems','justifyContent','textAlign','transition','accentColor'];
        function sampleStyle(el){if(!el)return {};const s=getComputedStyle(el);return Object.fromEntries(visualProps.map(k=>[k,s[k]]));}
        function sampleClass(el){return el?.getAttribute('class')||'';}
        function visibleElement(el){if(!el?.isConnected||!el.getClientRects().length)return false;const s=getComputedStyle(el);return s.display!=='none'&&s.visibility!=='hidden';}
        function ownUI(el){return !!el?.closest('[data-wv-ui]');}
        function settingsAnchor(p){
            if(!p)return null;
            const candidates=[...p.querySelectorAll('button,[role="button"]')].filter(e=>!ownUI(e));
            const score=e=>{const name=[e.getAttribute('aria-label'),e.title,e.getAttribute('data-tour'),e.getAttribute('data-testid'),e.getAttribute('data-plyr'),e.getAttribute('class'),e.querySelector('svg')?.getAttribute('class')].filter(Boolean).join(' ');return /settings|setting|cog|gear|设置|設定|cài đặt|paramètres|configuración|einstellungen/i.test(name)?(e.getAttribute('aria-label')||e.title?3:1):0;};
            return candidates.map(e=>[e,score(e)]).filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1])[0]?.[0]||null;
        }
        function discoverMenu(anchor,p){
            if(!anchor)return null;
            const controls=anchor.getAttribute('aria-controls');const linked=controls&&document.getElementById(controls);
            if(linked&&p.contains(linked)&&visibleElement(linked)&&!ownUI(linked)&&linked.querySelectorAll('button,[role="menuitem"],[role="button"]').length>=2)return linked;
            let node=anchor.parentElement;
            for(let level=0;node&&level<3&&node!==p;level++,node=node.parentElement){
                const candidates=[...node.querySelectorAll('div,section,ul,[role="menu"],[role="dialog"]')].filter(e=>{
                    if(e.contains(anchor)||ownUI(e)||!visibleElement(e)||e.querySelector('video'))return false;
                    const r=e.getBoundingClientRect(),s=getComputedStyle(e),count=[...e.querySelectorAll('button,[role="menuitem"],[role="button"]')].filter(b=>!ownUI(b)).length;
                    return count>=2&&r.width>=120&&r.height>=45&&(/^(menu|dialog)$/.test(e.getAttribute('role')||'')||/^(absolute|fixed)$/.test(s.position));
                });
                if(candidates.length){const box=candidates[0];const child=[...box.children].find(e=>visibleElement(e)&&!ownUI(e)&&e.querySelectorAll('button,[role="menuitem"],[role="button"]').length>=2&&e.getBoundingClientRect().width>=box.getBoundingClientRect().width*.7);return child||box;}
            }
            return null;
        }
        function deriveTheme(menu,anchor){
            const buttons=[...menu.querySelectorAll('button,[role="menuitem"],[role="button"]')].filter(e=>!ownUI(e)&&visibleElement(e));
            const mw=menu.getBoundingClientRect().width;
            const row=buttons.find(e=>e.getBoundingClientRect().width>=mw*.65&&e.textContent.trim().length>1)||buttons.find(e=>e.textContent.trim())||anchor;
            const card=buttons.find(e=>{const r=e.getBoundingClientRect();return r.width>=mw*.35&&r.width<=mw*.62&&r.height>=45&&e.textContent.trim();});
            const grid=card?.parentElement;const muted=(card||row)?.querySelector('span,small');
            const selected=buttons.find(e=>e.getAttribute('aria-checked')==='true'||e.getAttribute('aria-selected')==='true'||e.getAttribute('data-state')==='checked');
            const input=menu.querySelector('input:not([type=file]),select,textarea');
            return {row:sampleClass(row),rowStyle:sampleStyle(row),card:sampleClass(card||row),cardStyle:sampleStyle(card||row),muted:sampleClass(muted),mutedStyle:sampleStyle(muted),grid:!!card,gridClass:sampleClass(grid),gridStyle:grid?{gap:getComputedStyle(grid).gap}: {},inputStyle:sampleStyle(input||row),accent: selected?getComputedStyle(selected).backgroundColor:getComputedStyle(anchor).color,selectedStyle:sampleStyle(selected)};
        }
        let theme=null,nativeRefresh=[];
        function nativeElement(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;}
        function styled(el,style){Object.assign(el.style,style||{});return el;}
        function nativeRow(parent,label,action,value){
            const b=styled(nativeElement('button',theme.row),theme.rowStyle);b.type='button';Object.assign(b.style,{display:'flex',width:'100%',alignItems:'center',justifyContent:'space-between',gap:theme.rowStyle.gap==='normal'?'8px':theme.rowStyle.gap||'8px',textAlign:'left'});
            b.append(nativeElement('span','',label));if(value!==undefined)b.append(styled(nativeElement('span',theme.muted,value),theme.mutedStyle));
            b.onclick=e=>{e.stopPropagation();action();};parent.append(b);return b;
        }
        function fieldLabel(el){
            const label=el.closest('label');if(label){const copy=label.cloneNode(true);copy.querySelectorAll('input,select,textarea,output,button').forEach(x=>x.remove());const t=copy.textContent.trim();if(t)return t;}
            return el.getAttribute('aria-label')||el.title||({tracks:'Nguồn phụ đề',engine:'Engine TTS',edgeVoice:'Giọng Edge',voices:'Giọng hệ thống',primaryProvider:'Provider chính',fallbackProvider:'Provider dự phòng',ttsVolume:'Âm lượng TTS',videoVolume:'Âm lượng video'}[el.id])||el.id||'Giá trị';
        }
        function nativeFieldTree(source,dest,page){
            for(const el of source.children){
                if(el.hidden||el.matches('[hidden],.rawMetric,style,script,#api')||el.id==='videoVolume'||(el.tagName==='LABEL'&&el.querySelector('#api,#videoVolume')))continue;
                if(el.matches('input,select,textarea,button')){
                    const label=fieldLabel(el);
                    if(el.tagName==='SELECT'){
                        const b=nativeRow(dest,label,()=>showNativePage(page+'::'+el.id),'');const v=b.lastElementChild;
                        const sync=()=>{v.textContent=(el.selectedOptions[0]?.textContent||'Chưa chọn')+' ›';b.disabled=el.disabled;b.hidden=el.hidden;};nativeRefresh.push(sync);sync();
                    }else if(el.type==='checkbox'){
                        const b=nativeRow(dest,label,()=>{el.click();sync();});b.setAttribute('role','switch');const pill=nativeElement('span');pill.style.cssText='width:36px;height:20px;border-radius:12px;position:relative;flex:none';const dot=nativeElement('span');dot.style.cssText='position:absolute;width:16px;height:16px;border-radius:50%;background:white;top:2px;transition:left .15s';pill.append(dot);b.append(pill);
                        const sync=()=>{b.setAttribute('aria-checked',String(el.checked));pill.style.background=el.checked?(theme.accent||'currentColor'):'rgba(127,127,127,.35)';dot.style.left=el.checked?'18px':'2px';b.disabled=el.disabled;};nativeRefresh.push(sync);sync();
                    }else if(el.tagName==='BUTTON'){
                        const b=nativeRow(dest,el.textContent.trim()||label,()=>{el.click();},'');const sync=()=>{b.disabled=el.disabled;b.hidden=el.hidden;};nativeRefresh.push(sync);sync();
                    }else{
                        const wrap=nativeElement('label');Object.assign(wrap.style,{display:'flex',flexDirection:'column',gap:'4px',padding:'4px'});wrap.append(nativeElement('span',theme.muted,label));const input=document.createElement(el.tagName.toLowerCase());if(el.tagName==='INPUT'){input.type=el.type;for(const attr of ['min','max','step','placeholder'])if(el.hasAttribute(attr))input.setAttribute(attr,el.getAttribute(attr));}else input.rows=el.rows||4;
                        styled(input,theme.inputStyle);Object.assign(input.style,{width:'100%',boxSizing:'border-box',color:'inherit',accentColor:theme.accent||'auto'});input.value=el.value;input.oninput=()=>{el.value=input.value;el.dispatchEvent(new Event('input',{bubbles:true}));};input.onchange=()=>{el.value=input.value;el.dispatchEvent(new Event('change',{bubbles:true}));};wrap.append(input);dest.append(wrap);nativeRefresh.push(()=>{if(document.activeElement!==input)input.value=el.value;input.disabled=el.disabled;});
                    }
                }else if(el.tagName==='LABEL'){nativeFieldTree(el,dest,page);}
                else if(el.tagName==='DETAILS'){
                    const d=styled(nativeElement('details'),theme.cardStyle);const title=el.querySelector(':scope > summary');d.append(styled(nativeElement('summary','',title?.textContent||'Chi tiết'),{cursor:'pointer',fontWeight:theme.rowStyle.fontWeight}));nativeFieldTree(el,d,page);dest.append(d);
                }else if(el.tagName==='SUMMARY')continue;
                else if(el.matches('small,pre,output')||el.classList.contains('metrics')){
                    const out=nativeElement(el.tagName==='PRE'?'pre':'div',theme.muted);out.style.whiteSpace='pre-wrap';out.style.overflowWrap='anywhere';dest.append(out);const sync=()=>{const t=el.innerText||el.textContent;if(out.textContent!==t)out.textContent=t;out.hidden=!t;};nativeRefresh.push(sync);sync();
                }else if(el.tagName==='B'||el.classList.contains('sectionTitle'))dest.append(nativeElement('div',theme.muted,el.textContent));
                else if(el.children.length)nativeFieldTree(el,dest,page);
            }
        }
        function showNativePage(id){
            if(!nativeMenu||!nativeNav)return;
            host.hidden=true;layout.close();if(nativeNav.contains(host))(playerRoot||document.body).append(host);
            nativeNav.replaceChildren();nativeRefresh=[];nativePage=id;
            nativeOpen=id!=='settings';
            if(!nativeOpen){restoreNativeOriginal();nativeItem.hidden=false;nativeItem.style.setProperty('display','flex');nativeNav.hidden=true;nativeNav.style.display='none';nativeMenu.scrollTop=0;return;}
            for(const el of nativeMenu.children){if(el===nativeItem||el===nativeNav)continue;if(!nativeOriginal.has(el))nativeOriginal.set(el,el.style.display);el.style.display='none';}
            nativeItem.hidden=true;nativeItem.style.setProperty('display','none','important');nativeNav.hidden=false;nativeNav.style.display='flex';
            const [page,field]=id.split('::'),title=page==='home'?'Web Voice-over':nativeIds.find(x=>x[0]===page)?.[1]||'Web Voice-over';
            const back=nativeRow(nativeNav,'‹  '+(field?fieldLabel($(field)||document.createElement('select')):title),()=>showNativePage(field?page:page==='home'?'settings':'home'));back.setAttribute('aria-label','Quay lại');back.style.justifyContent='flex-start';
            if(page==='home'){
                const grid=styled(nativeElement('div',theme.grid?theme.gridClass:''),theme.gridStyle);Object.assign(grid.style,{display:theme.grid?'grid':'flex',gridTemplateColumns:theme.grid?'repeat(2,minmax(0,1fr))':'',flexDirection:'column',gap:theme.gridStyle.gap||'6px'});nativeNav.append(grid);
                for(const [key,label] of [['tts','TTS'],['source','Nguồn phụ đề'],['translate','Dịch thuật'],['engine','Giọng đọc']]){
                    const card=styled(nativeElement('button',theme.card),theme.cardStyle);Object.assign(card.style,{display:'flex',flexDirection:theme.grid?'column':'row',justifyContent:'space-between',alignItems:theme.grid?'flex-start':'center',minWidth:'0',textAlign:'left'});card.type='button';card.append(nativeElement('span',theme.muted,label.toUpperCase()));const value=nativeElement('strong');card.append(value);card.onclick=e=>{e.stopPropagation();if(key==='tts')$('ttsToggle').click();else showNativePage(key);};grid.append(card);const sync=()=>{value.textContent=key==='tts'?(enabled?'Bật':'Tắt'):layout.value(key)||'Chưa chọn';};nativeRefresh.push(sync);sync();
                }
                for(const [key,label] of nativeIds.filter(x=>!['source','translate','engine'].includes(x[0])))nativeRow(nativeNav,label,()=>showNativePage(key),'›');
            }else if(field){
                const el=$(field);if(el?.tagName==='SELECT'){for(const opt of el.options){const b=nativeRow(nativeNav,opt.textContent,()=>{el.value=opt.value;el.dispatchEvent(new Event('change',{bubbles:true}));showNativePage(page);},opt.selected?'✓':'');b.disabled=opt.disabled;if(opt.selected){if(theme.selectedStyle.backgroundColor)b.style.backgroundColor=theme.selectedStyle.backgroundColor;else b.style.outline='1px solid currentColor';}}}
            }else{
                layout.open(page);const source=layout.fields(page);if(source)nativeFieldTree(source,nativeNav,page);if(page==='source'){const note=nativeElement('div',theme.muted);nativeNav.prepend(note);nativeRefresh.push(()=>{note.textContent=$('status').textContent;});note.textContent=$('status').textContent;}
            }
            nativeMenu.scrollTop=0;
        }
        function mountNativeUI(){
            const p=findPlayerContainer(video);
            if(p!==playerRoot){if(playerRoot){playerRoot.removeEventListener('pointermove',activity);playerRoot.removeEventListener('pointerdown',activity);}playerRoot=p;nativeButton?.remove();nativeButton=null;removeNativeMenu();if(p){p.addEventListener('pointermove',activity,{passive:true});p.addEventListener('pointerdown',activity,{passive:true});}activity();}
            if(!p){host.hidden=true;return;}
            const anchor=settingsAnchor(p);
            if(anchor){
                host.setAttribute('data-wv-native','');host.style.opacity='1';host.style.pointerEvents='auto';
                if(!nativeButton?.isConnected||nativeButton.parentElement!==anchor.parentElement){nativeButton?.remove();nativeButton=document.createElement('button');nativeButton.type='button';nativeButton.dataset.wvUi='button';nativeButton.className=sampleClass(anchor);styled(nativeButton,sampleStyle(anchor));nativeButton.textContent='WV';nativeButton.title='Web Voice-over TTS';nativeButton.onclick=e=>{e.stopPropagation();$('ttsToggle').click();};anchor.before(nativeButton);}
                nativeButton.style.color=enabled?'#65e6a5':'';nativeButton.setAttribute('aria-pressed',String(enabled));
                const menu=nativeMenu&&nativeMenu.isConnected&&p.contains(nativeMenu)&&visibleElement(nativeMenu)?nativeMenu:discoverMenu(anchor,p);
                if(menu!==nativeMenu||(menu&&!nativeItem?.isConnected)){removeNativeMenu();nativeMenu=menu;if(menu){nativeItem=document.createElement('button');nativeItem.type='button';theme=deriveTheme(menu,anchor);nativeItem.dataset.wvUi='entry';nativeItem.className=theme.row;styled(nativeItem,theme.rowStyle);Object.assign(nativeItem.style,{display:'flex',width:'100%',justifyContent:'space-between',alignItems:'center'});nativeItem.append(nativeElement('span','','Web Voice-over'),nativeElement('span',theme.muted,'›'));nativeNav=document.createElement('div');nativeNav.dataset.wvUi='page';Object.assign(nativeNav.style,{display:'flex',flexDirection:'column',gap:theme.gridStyle.gap||'4px'});nativeNav.hidden=true;nativeNav.style.display='none';nativeItem.onclick=e=>{e.stopPropagation();showNativePage('home');};menu.prepend(nativeItem,nativeNav);}}
                if(nativeOpen&&nativeMenu){for(const sync of nativeRefresh)try{sync();}catch{}for(const el of nativeMenu.children){if(el===nativeItem||el===nativeNav)continue;if(!nativeOriginal.has(el))nativeOriginal.set(el,el.style.display);el.style.display='none';}}
                if(!nativeOpen){host.hidden=true;if(host.parentElement!==p)p.append(host);}host.style.position='static';host.style.width='100%';if(menu)return; // Keep overlay available until a settings menu has been identified.
            }
            if(!anchor){nativeButton?.remove();nativeButton=null;}if(nativeMenu)removeNativeMenu();
            const wasNative=host.hasAttribute('data-wv-native');host.removeAttribute('data-wv-native');host.hidden=false;host.style.position='fixed';host.style.width='max-content';host.style.maxWidth='100%';
            if(host.parentElement!==p){p.append(host);const r=p.getBoundingClientRect();placePanel(r.right-host.offsetWidth-5,r.top+5);}
            else if(wasNative){const r=p.getBoundingClientRect();placePanel(r.right-host.offsetWidth-5,r.top+5);}
            const r=host.getBoundingClientRect();placePanel(r.left,r.top);
            const idle=!video.paused&&!layout.busy()&&performance.now()-lastAction>2500;host.style.opacity=idle?'0':'1';host.style.pointerEvents=idle?'none':'auto';host.style.transition='opacity 180ms';
        }
        document.addEventListener('fullscreenchange',mountNativeUI);
        window.addEventListener('scroll',mountNativeUI,{passive:true});
        
        let nextRender=0;
        setInterval(()=>{const k=videoKey();if(k!==route){route=k;reset();siteAdapter.resetCapture(k);updateStatusByCapture();status('Video changed; verifying subtitle...');clearTimeout(autoTimer);autoTimer=setTimeout(()=>{if(videoKey()===k)analyze();},800);}const now=performance.now();if(now>=nextBind){nextBind=now+500;bind();mountNativeUI();}tick();if(now>=nextRender){nextRender=now+500;renderMetrics();}},250);
        document.addEventListener('visibilitychange',()=>{nextTranslation=nextAudio=nextMetrics=nextCaption=0;wake();});
        bind();mountNativeUI();
        autoTimer=setTimeout(analyze,800);
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
