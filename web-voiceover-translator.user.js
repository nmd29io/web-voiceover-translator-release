// ==UserScript==
// @name         Web Voice-over Translator (Preview)
// @namespace    https://github.com/nmd29io/web-voiceover-translator
// @version      0.1.68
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
    const VERSION = '0.1.68';

    // With @grant, the script runs in an isolated sandbox.
    // Use unsafeWindow to access page data and hook fetch/XHR.
    const pageWindow = (typeof unsafeWindow !== 'undefined' && unsafeWindow) || window;


    // Shared subtitle and target language registry. Unknown metadata stays unknown.
    const languageCodes='vi en zh zh-Hant ja ko th id ms tl fr de es pt it ru uk ar hi bn ur tr nl pl cs sk sv da no fi el he fa ro hu sr bg hr lt lv et ta te ml mr ne sw km lo my'.split(' ');
    const languageAliases={english:'en',eng:'en',vietnamese:'vi',vie:'vi',vietnam:'vi','tiếng việt':'vi',vietnamita:'vi',chinese:'zh',chi:'zh',zho:'zh',mandarin:'zh','中文':'zh','简体中文':'zh','繁體中文':'zh-Hant','traditional chinese':'zh-Hant','simplified chinese':'zh',japanese:'ja',jpn:'ja','日本語':'ja',korean:'ko',kor:'ko','한국어':'ko',french:'fr',fra:'fr',fre:'fr',spanish:'es',spa:'es',german:'de',deu:'de',ger:'de',russian:'ru',rus:'ru',arabic:'ar',ara:'ar',thai:'th',tha:'th',indonesian:'id',ind:'id',malay:'ms',turkish:'tr',czech:'cs',portuguese:'pt',italian:'it',hindi:'hi',filipino:'tl',tagalog:'tl',polish:'pl',dutch:'nl',ukrainian:'uk',heb:'he',farsi:'fa',fil:'tl',iw:'he',in:'id',jp:'ja',kr:'ko',cn:'zh'};
    function languageName(code,locale='vi'){
        if(!code||code==='und')return locale==='vi'?'Chưa xác định':'Auto-detect';
        try{return new Intl.DisplayNames([locale],{type:'language'}).of(code)||code;}catch{return code;}
    }
    function normalizeLanguage(value){
        const raw=String(value||'').trim().toLowerCase().replace(/^ai-/,'').replace(/_/g,'-');if(!raw)return 'und';
        if(languageAliases[raw])return languageAliases[raw];
        if(!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(raw))return 'und';
        if(/^zh-(tw|hk|mo|hant)(?:-|$)/.test(raw))return 'zh-Hant';
        const base=raw.split('-')[0];return languageAliases[base]|| (languageCodes.includes(base)?base:'und');
    }
    function languageFromLabel(value){const raw=String(value||'').trim(),direct=normalizeLanguage(raw);if(direct!=='und')return direct;const lower=raw.toLowerCase();for(const code of languageCodes){for(const locale of ['en','vi',code]){const name=languageName(code,locale).toLowerCase();if(name.length>2&&lower===name)return code;}}for(const name of Object.keys(languageAliases).filter(n=>n.length>=4).sort((a,b)=>b.length-a.length)){if(new RegExp('(^|[^a-z])'+name+'([^a-z]|$)','i').test(lower))return languageAliases[name];}return 'und';}
    function inferSubtitleLanguage(cues){
        const text=cues.slice(0,120).map(c=>c.text).join(' ').slice(0,12000);if(text.length<30)return 'und';
        const rules=[['ja',/[\u3040-\u30ff]/g],['ko',/[\uac00-\ud7af]/g],['th',/[\u0e00-\u0e7f]/g],['km',/[\u1780-\u17ff]/g],['lo',/[\u0e80-\u0eff]/g],['my',/[\u1000-\u109f]/g],['he',/[\u0590-\u05ff]/g],['bn',/[\u0980-\u09ff]/g],['ta',/[\u0b80-\u0bff]/g],['te',/[\u0c00-\u0c7f]/g],['ml',/[\u0d00-\u0d7f]/g]];
        for(const [lang,re] of rules)if((text.match(re)||[]).length>=8)return lang;
        if((text.match(/[ăâêôơưđĂÂÊÔƠƯĐ\u1ea0-\u1ef9]/g)||[]).length>=8&&/\b(không|được|người|của|tôi|anh|chúng|mình|này|vậy|thì|rồi|đang)\b/iu.test(text))return 'vi';
        if((text.match(/[\u3400-\u9fff]/g)||[]).length>=20)return 'zh';
        // Distinctive common words, only when enough evidence exists. Do not guess a language from Latin script alone.
        const wordSets={en:'the and you that is are have what with this not your would was will',es:'que los las una pero como esto para tengo estoy usted gracias',fr:'vous nous avec dans mais pas une est suis sont pour merci',de:'ich nicht und das ist wir sie eine haben mit danke bitte',pt:'você não uma para isso estou muito obrigado também agora',it:'sono non che una questo grazie abbiamo della siamo',id:'yang tidak saya kamu sudah dengan untuk ini itu akan',ru:'что это как меня тебя нет хочу сейчас спасибо',uk:'що це як мене тебе ні хочу зараз дякую',ar:'هذا هذه ماذا أنا أنت نحن نعم ليس شكرا',fa:'این آن من شما نیست هست چرا برای ممنون'};
        const words=text.toLowerCase().match(/\p{L}+/gu)||[],scores=Object.entries(wordSets).map(([k,list])=>[k,words.filter(w=>list.split(' ').includes(w)).length]).sort((a,b)=>b[1]-a[1]);
        return scores[0][1]>=5&&scores[0][1]>=scores[1][1]*1.8?scores[0][0]:'und';
    }
    function targetLanguage(){return $('targetLanguage')?.value||'vi';}
    function sourceLanguage(){const t=tracks[Number($('tracks')?.value)];return t?.overrideLang||t?.detectedLang||normalizeLanguage(t?.lan);}
    function sameLanguage(){const source=normalizeLanguage(sourceLanguage()),target=normalizeLanguage(targetLanguage());return source!=='und'&&source===target;}
    function translationNeeded(){return !!$('translate')?.checked&&!sameLanguage();}
    function translationIdleLabel(){return $('translate')?.checked&&sameLanguage()?'Trùng ngôn ngữ · đọc phụ đề gốc':'Dịch thuật đang tắt';}
    function allowStv(){return sourceLanguage()==='zh'&&targetLanguage()==='vi';}

    // ==================== Constants ====================
    /** Player information endpoint, including subtitle tracks. */
    const PLAYER_API_RE = /\/x\/player\/(?:wbi\/)?v2\b/;
    const SUB_HOST = 'https://aisubtitle.hdslb.com';

    // Runtime state
    const subtitleCaptureListeners=new Set();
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
        for(const fn of subtitleCaptureListeners)try{fn();}catch{}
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
        subscribe:fn=>{subtitleCaptureListeners.add(fn);return()=>subtitleCaptureListeners.delete(fn);},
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
            return tracks.map(t=>({...t,uid:'bilibili:'+subKey(t),revision:normalizeUrl(t.subtitle_url)}));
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
        const ids=new WeakMap(),nativeIds=new WeakMap(),nativeRevisions=new WeakMap(),listeners=new Set(),nativeListeners=new Map();let serial=0,trackSerial=0,selected=null,watchedVideo=null,watchCleanup=[],lastNativeSignature='';
        const notify=()=>{for(const fn of listeners)try{fn();}catch{}};
        const fingerprint=value=>{let n=2166136261;for(let i=0;i<value.length;i++)n=Math.imul(n^value.charCodeAt(i),16777619);return (n>>>0).toString(36);};
        let videoCandidates=[],selectionDirty=true,nextSelectionScan=0,selectionLocation=location.href;
        const observedVideoRoots=new WeakSet();let videoTreeObserver=null;
        function observeVideoRoot(root){if(videoTreeObserver&&!observedVideoRoots.has(root)){observedVideoRoots.add(root);videoTreeObserver.observe(root,{childList:true,subtree:true});}}
        function videos(root=document){observeVideoRoot(root);const out=[...root.querySelectorAll('video')];for(const el of root.querySelectorAll('*'))if(el.shadowRoot)out.push(...videos(el.shadowRoot));return out;}
        if(typeof MutationObserver==='function'&&!['www.bilibili.com','m.bilibili.com'].includes(location.hostname)){
            videoTreeObserver=new MutationObserver(records=>{
                if(selected&&!selected.isConnected)selectionDirty=true;
                for(const record of records)for(const node of record.addedNodes){
                    if(node.nodeType!==1||node.id==='wv-overlay'||node.dataset?.wvCaption)continue;
                    if(node.matches?.('video')||node.shadowRoot||node.querySelector?.('video')){selectionDirty=true;break;}
                }
            });
            observeVideoRoot(document);
        }
        document.addEventListener?.('playing',e=>{if(e.target?.tagName==='VIDEO'&&e.target!==selected){selectionDirty=true;nextSelectionScan=0;}},true);
        document.addEventListener?.('visibilitychange',()=>{if(!document.hidden){selectionDirty=true;nextSelectionScan=0;}},true);
        let userSelected=null;
        function chooseFromGesture(e){
            if(document.hidden||!e.isTrusted||e.composedPath().some(n=>n?.id==='wv-overlay'))return;
            const path=e.composedPath();let candidate=path.find(n=>n?.tagName==='VIDEO');
            if(!candidate){const player=path.find(n=>n?.matches?.('.plyr,.video-js,.jwplayer,.shaka-video-container,.dplayer,.bpx-player-container,[data-player]'));const found=player?[...player.querySelectorAll('video')]:[];if(found.length===1)candidate=found[0];}
            if(!candidate||!candidate.isConnected||candidate===selected)return;
            userSelected=candidate;selectionDirty=true;nextSelectionScan=0;notify();if(typeof wake==='function')wake();
        }
        document.addEventListener?.('pointerdown',chooseFromGesture,{capture:true,passive:true});
        document.addEventListener?.('touchstart',chooseFromGesture,{capture:true,passive:true});
        function selectVideo(){
            // Preserve the current playing media when offscreen/locked. Never measure
            // layout or walk the document on every cue, request or timer callback.
            if(document.hidden&&selected?.isConnected&&!selected.ended)return selected;
            if(userSelected?.isConnected&&!document.hidden){selected=userSelected;userSelected=null;selectionLocation=location.href;selectionDirty=false;nextSelectionScan=performance.now()+2000;return selected;}
            userSelected=null;
            if(selected?.isConnected&&!selected.ended&&(!selected.paused||document.hidden)&&selectionLocation===location.href&&!selectionDirty)return selected;
            const now=performance.now();
            if(!selectionDirty&&now<nextSelectionScan&&selectionLocation===location.href&&(!selected||selected.isConnected))return selected;
            if(selectionLocation!==location.href)selectionDirty=true;
            if(selectionDirty||now>=nextSelectionScan)videoCandidates=videos();
            selectionDirty=false;selectionLocation=location.href;nextSelectionScan=now+(document.hidden?15000:2000);
            const list=videoCandidates.filter(v=>v.isConnected);
            if(document.hidden&&selected?.isConnected&&!selected.ended)return selected;
            const score=v=>{const r=v.getBoundingClientRect();const area=Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0));return area+(area&&!v.paused&&!v.ended?1e9:0);};
            const ranked=list.map(v=>({v,score:score(v)})).sort((a,b)=>b.score-a.score);
            if(selected&&list.includes(selected)&&!selected.ended&&(!selected.paused||score(selected)>0))return selected;
            selected=ranked.find(item=>item.score>0)?.v||(selected?.isConnected?selected:null);return selected;
        }
        function identity(v){if(!v)return location.href+'|no-video';if(!ids.has(v))ids.set(v,++serial);return JSON.stringify([location.href,ids.get(v),v.currentSrc||v.src]);}

        // Capture only subtitle-shaped responses already requested by the page.
        const network=new Map(), MAX=5*1024*1024, MAX_TRACKS=24;
        let scope=location.href, boundKey=null, epoch=0;
        function syncScope(){if(scope!==location.href){scope=location.href;network.clear();boundKey=null;epoch++;}const v=selectVideo();if(v){const k=identity(v);if(boundKey&&boundKey!==k){network.clear();epoch++;}boundKey=k;}return epoch;}
        function candidate(url,type=''){return !/thumbnail|storyboard|sprite|thumb\.vtt|preview\.vtt/i.test(url)&&(/\.(vtt|srt)(?:[?#]|$)|subtitle|caption|timedtext|[?&](?:fmt|format)=(?:vtt|srt)/i.test(url)||/text\/vtt|subrip/i.test(type));}
        function accept(url,text,ticket){
            if(ticket!==syncScope()||typeof text!=='string'||text.length>MAX)return;
            const cues=parseTimedText(text);if(!cues.length)return;
            let name='',lan='und';try{
                const u=new URL(url,location.href),part=decodeURIComponent(u.pathname.split('/').pop()||'').replace(/\.(srt|vtt)$/i,'');
                const hint=u.searchParams.get('lang')||u.searchParams.get('language')||u.searchParams.get('locale')||u.searchParams.get('srclang')||'';
                name=u.searchParams.get('label')||u.searchParams.get('name')||part;
                lan=languageFromLabel(hint)||'und';if(lan==='und')lan=languageFromLabel(name);
                if(lan==='und'){for(const token of part.split(/[._ -]/).reverse()){const x=normalizeLanguage(token);if(x!=='und'){lan=x;break;}}}
                if(!name||/^[\da-f-]{12,}$/i.test(name)||/^(subtitle|subtitles|caption|captions|track)$/i.test(name))name='';
            }catch{}
            const format=text.trimStart().startsWith('WEBVTT')?'VTT':'SRT';
            const detectedLang=lan==='und'?inferSubtitleLanguage(cues):'und';
            const revision=fingerprint(text);if(network.get(url)?.revision===revision)return;
            network.set(url,{uid:'network:'+url,url,revision,lan,detectedLang:detectedLang==='und'?'':detectedLang,lan_doc:name||'Phụ đề '+format,source:'Network '+format,cues});
            while(network.size>MAX_TRACKS)network.delete(network.keys().next().value);notify();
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
        function nativeId(t){if(!nativeIds.has(t))nativeIds.set(t,++trackSerial);return 'native:'+nativeIds.get(t);}
        function nativeRevision(t){const list=t.cues;if(!list?.length)return t.mode==='disabled'?(nativeRevisions.get(t)||'0'):'0';const a=list[0],b=list[list.length-1],revision=list.length+'|'+a.startTime+'|'+b.startTime+'|'+b.endTime+'|'+fingerprint(String(a.text)+'|'+String(b.text));nativeRevisions.set(t,revision);return revision;}
        function nativeSignature(v){const els=Array.from(v?.querySelectorAll('track')||[]);return trackList(v).map(t=>nativeId(t)+'|'+t.language+'|'+t.label+'|'+(els.find(el=>el.track===t)?.src||'')+'|'+nativeRevision(t)).join('\n');}
        function poll(){
            const v=selectVideo();syncScope();
            if(v!==watchedVideo){for(const fn of watchCleanup)fn();watchCleanup=[];for(const [track,fn]of nativeListeners)track.removeEventListener?.('cuechange',fn);nativeListeners.clear();watchedVideo=v;lastNativeSignature='';
                const on=(target,event,fn,capture=false)=>{target?.addEventListener?.(event,fn,capture);watchCleanup.push(()=>target?.removeEventListener?.(event,fn,capture));};
                if(v){on(v,'load',poll,true);on(v.textTracks,'addtrack',poll);on(v.textTracks,'removetrack',poll);on(v.textTracks,'change',poll);on(v,'loadedmetadata',poll);on(v,'loadeddata',poll);on(v,'emptied',poll);}
            }
            const current=trackList(v);for(const [track,fn]of nativeListeners)if(!current.includes(track)){track.removeEventListener?.('cuechange',fn);nativeListeners.delete(track);}
            for(const track of current)if(!nativeListeners.has(track)){track.addEventListener?.('cuechange',poll);nativeListeners.set(track,poll);}
            const signature=nativeSignature(v);
            if(signature!==lastNativeSignature){lastNativeSignature=signature;notify();}
        }
        return {
            id:'html5',selectVideo,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},poll,
            describe:info=>info.title+' | Universal'+(window!==window.top?' · iframe':''),
            capture:()=>{syncScope();return trackList(selectVideo()).length+' native · '+network.size+' network tracks';},
            resetCapture:()=>{syncScope();lastNativeSignature='';},key:()=>identity(selectVideo()),
            async getMedia(valid){const v=selectVideo();if(!v||!valid())throw Error('Không có video HTML5 đang hiển thị');return {key:identity(v),video:v,title:document.title,duration:v.duration,tags:[],description:''};},
            async getTracks(info,{valid}){
                if(!valid()||identity(selectVideo())!==info.key)throw Error('Stale media');syncScope();poll();
                const elements=Array.from(info.video.querySelectorAll('track')),native=trackList(info.video).map(t=>{const el=elements.find(e=>e.track===t);return {uid:nativeId(t),revision:(el?.src||'')+'|'+nativeRevision(t),lan:normalizeLanguage(t.language)||'und',lan_doc:t.label||'Phụ đề HTML5',source:'HTML5',native:t,default:!!el?.default,url:el?.src||'',identity:info.key};});
                const urls=new Set(native.map(t=>t.url).filter(Boolean));
                return [...native,...Array.from(network.values()).filter(t=>!urls.has(t.url)).map(t=>({...t,identity:info.key}))];
            },
            async getCues(track,info){
                syncScope();if(track.cues){if(track.identity!==info.key||identity(selectVideo())!==info.key)throw Error('Stale network track');return track.cues;}
                if(track.identity!==info.key||identity(selectVideo())!==info.key||!trackList(info.video).includes(track.native))throw Error('Stale track');
                const t=track.native,old=t.mode;
                try{if(old==='disabled')t.mode='hidden';
                    for(let i=0;i<60&&!t.cues?.length;i++){await new Promise(r=>setTimeout(r,100));if(identity(selectVideo())!==info.key)throw Error('Stale media');}
                    if(identity(selectVideo())!==info.key||!trackList(info.video).includes(t))throw Error('Stale track');
                    track.revision=(track.url||'')+'|'+nativeRevision(t);return Array.from(t.cues||[],(c,id)=>({id,start:c.startTime,end:c.endTime,text:clean(c)}));
                }finally{if(old==='disabled'&&t.mode==='hidden')t.mode=old;}
            }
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
    // Runtime measurements are independent of the optional diagnostic history.
    const perfGroups=new Map(),perfActive=new Map();
    function perfClock(){return typeof performance!=='undefined'&&typeof performance.now==='function'?performance.now():Date.now();}
    function perfGroupKey(meta){return JSON.stringify([meta.kind||'local',meta.service||'',meta.model||'',meta.scope||'operation',meta.method||'',meta.metric||'']);}
    function perfBegin(id,meta){
        if(!id)return;const key=perfGroupKey(meta);perfActive.set(id,{key,metric:meta.metric||'',method:meta.method||'',kind:meta.kind||'local',service:meta.service||'',model:meta.model||'',scope:meta.scope||'operation'});
        // Diagnostics never retain an unbounded set after a failed integration.
        if(perfActive.size>512)perfActive.delete(perfActive.keys().next().value);
    }
    function perfObserve(span){
        perfActive.delete(span.id);const key=perfGroupKey(span);let group=perfGroups.get(key);
        if(!group){group={metric:span.metric||'',method:span.method||'',kind:span.kind||'local',service:span.service||'',model:span.model||'',scope:span.scope||'operation',count:0,errors:0,aborts:0,deferred:0,total:0,samples:[],last:0};perfGroups.set(key,group);}
        const duration=Math.max(0,Number(span.duration)||0);group.last=Number(span.end)||perfClock();
        if(span.state==='success'){group.count++;group.total+=duration;group.samples.push(duration);if(group.samples.length>128)group.samples.shift();}
        else if(span.state==='error')group.errors++;else if(span.state==='abort')group.aborts++;else if(span.state==='deferred')group.deferred++;
        if(perfGroups.size>128)perfGroups.delete(perfGroups.keys().next().value);
    }
    function perfSnapshot(){
        const active=[...perfActive.values()],groups=[...perfGroups.entries()].map(([key,g])=>{
            const sorted=g.samples.slice().sort((a,b)=>a-b),percentile=q=>sorted.length?sorted[Math.max(0,Math.ceil(sorted.length*q)-1)]:null;
            return {metric:g.metric,method:g.method,kind:g.kind,service:g.service,model:g.model,scope:g.scope,count:g.count,errors:g.errors,aborts:g.aborts,deferred:g.deferred,mean:g.count?g.total/g.count:null,p50:percentile(.5),p95:percentile(.95),sampleCount:sorted.length,active:active.filter(x=>x.key===key).length,last:g.last};
        });
        for(const a of active)if(!groups.some(g=>perfGroupKey(g)===a.key))groups.push({metric:a.metric,method:a.method,kind:a.kind,service:a.service,model:a.model,scope:a.scope,count:0,errors:0,aborts:0,deferred:0,mean:null,p50:null,p95:null,sampleCount:0,active:active.filter(x=>x.key===a.key).length,last:0});
        return {groups,active:active.length,now:perfClock()};
    }

    // A bounded, payload-free diagnostic history. No timer or storage writes.
    const traceLimit=500,traceActiveLimit=256,traceActive=new Map();
    const traceSpans=[],traceEvents=[];let traceSequence=0,traceRecording=true,traceDropped=0;
    function traceClock(){return typeof performance!=='undefined'&&typeof performance.now==='function'?performance.now():Date.now();}
    function traceSafePath(value,p={}){
        if(!value)return '';let raw=String(value),path='';
        try{const u=new URL(raw,'https://trace.invalid');path=u.pathname;}catch{return '[đường dẫn]';}
        // Prefer configured templates: a job or credential interpolated into the path is never retained.
        for(const spec of Object.values(p.requests||{}))if(spec?.path?.includes('{{')){
            const template=String(spec.path).split('?')[0],parts=template.split('/'),actual=path.split('/');
            if(parts.length===actual.length&&parts.every((part,i)=>part.includes('{{')||part===actual[i])){path=parts.map(part=>part.replace(/\{\{[^}]+\}\}/g,':value')).join('/');break;}
        }
        if(typeof serviceRedact==='function')path=serviceRedact(path,p);
        return path.replace(/[^/]*%3[fF][^/]*/g,':value').split('/').map(part=>part.length>64||/^[a-f\d-]{20,}$/i.test(part)?':value':part).join('/').slice(0,240);
    }
    function traceSafeText(value,p={},limit=500){
        let text=String(value??'');if(typeof serviceRedact==='function')text=String(serviceRedact(text,p));
        return text.replace(/https?:\/\/[^\s<>"']+/gi,url=>traceSafePath(url,p)).replace(/data:[^\s,]*;base64,[A-Za-z0-9+/=]+/gi,'[audio]').replace(/[A-Za-z0-9+/=_-]{160,}/g,'[dữ liệu]').replace(/\b(job[_\s-]?id|api[_\s-]?key|authorization|token|secret|password)["']?\s*[:=]\s*["']?[^\s,;"'}]+["']?/gi,'$1=[redacted]').replace(/\bBearer\s+[^\s,;]+/gi,'Bearer [redacted]').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').slice(0,limit);
    }
    function traceKind(value,p={}){const kind=String(value||p.kind||p.capability||'local');return ['asr','translation','tts','media','local','subtitle','voices','models','status','system','playback'].includes(kind)?kind:'local';}
    function traceMeta(meta={}){
        const p=meta.provider||{},result={};
        for(const field of ['name','service','model','error'])if(meta[field]!==undefined)result[field]=traceSafeText(meta[field],p,field==='error'?500:160);
        if(!result.service)result.service=traceSafeText(p.serviceName||p.name||p.serviceId||'',p,100);
        if(!result.model)result.model=traceSafeText(p.model||p.modelName||p.id||'',p,100);
        result.kind=traceKind(meta.kind,p);result.scope=['request','operation','job','local'].includes(meta.scope)?meta.scope:'operation';
        if(['segment','resume','firstCue','firstAudio','cachedCue'].includes(meta.metric))result.metric=meta.metric;
        if(meta.method)result.method=traceSafeText(meta.method,p,12).toUpperCase();
        if(meta.path||meta.url)result.path=traceSafePath(meta.path||meta.url,p);
        for(const field of ['status','bytes','sentBytes','audioSeconds'])if(meta[field]!=null&&meta[field]!==''&&Number.isFinite(Number(meta[field]))&&Number(meta[field])>=0)result[field]=Number(meta[field]);
        return result;
    }
    function traceBegin(meta={}){
        const parent=traceActive.get(meta.parentId);if(parent)meta={...meta,kind:meta.kind||parent.kind,service:meta.service||parent.service,model:meta.model||parent.model};
        const id='t'+(++traceSequence),start=traceClock(),safe=traceMeta(meta),phase=traceSafeText(meta.phase||'local',{},32);
        const span={id,parentId:typeof meta.parentId==='string'?meta.parentId:'',...safe,name:safe.name||safe.method||safe.kind,start,end:null,duration:null,state:'running',phase,phases:[{name:phase,start,end:null}],visible:traceRecording};
        traceActive.set(id,span);if(typeof perfBegin==='function')perfBegin(id,span);
        if(traceActive.size>traceActiveLimit){const oldest=traceActive.keys().next().value;traceEnd(oldest,'abort',{error:'Hết giới hạn tác vụ đang theo dõi'});traceDropped++;}
        return id;
    }
    function tracePhase(id,phase,meta={}){
        const span=traceActive.get(id);if(!span)return;const now=traceClock(),name=traceSafeText(phase,{},32);
        if(span.phase!==name){if(span.phases.length)span.phases.at(-1).end=now;span.phase=name;span.phases.push({name,start:now,end:null});if(span.phases.length>120)span.phases.splice(1,1);}
        const safe=traceMeta(meta);for(const key of ['method','path','status','bytes','sentBytes','audioSeconds','error'])if(safe[key]!==undefined)span[key]=safe[key];
    }
    function traceEnd(id,outcome='success',meta={}){
        const span=traceActive.get(id);if(!span)return;const now=traceClock();tracePhase(id,span.phase,meta);span.end=now;span.duration=Math.max(0,now-span.start);span.state=['success','error','abort','deferred'].includes(outcome)?outcome:'error';if(span.phases.length)span.phases.at(-1).end=now;traceActive.delete(id);
        if(typeof perfObserve==='function')perfObserve(span);
        if(span.visible){traceSpans.push(span);if(traceSpans.length>traceLimit){traceSpans.shift();traceDropped++;}}
    }
    function traceEvent(meta={}){
        if(!traceRecording)return;const p=meta.provider||{},safe=traceMeta(meta),message=traceSafeText(meta.message||meta.name||'',p),now=traceClock(),level=['error','warn','info'].includes(meta.level)?meta.level:'info',last=traceEvents.at(-1);
        if(last&&last.kind===safe.kind&&last.level===level&&last.message===message&&last.model===safe.model&&now-last.time<2000){last.count++;last.time=now;last.wallTime=Date.now();return last.id;}
        const event={id:'e'+(++traceSequence),time:now,wallTime:Date.now(),kind:safe.kind,level,message,service:safe.service,model:safe.model,parentId:typeof meta.parentId==='string'?meta.parentId:'',count:1};traceEvents.push(event);if(traceEvents.length>traceLimit){traceEvents.shift();traceDropped++;}return event.id;
    }
    function traceSnapshot(){
        const now=traceClock(),copy=span=>{const {visible,...safe}=span;return {...safe,duration:span.end===null?Math.max(0,now-span.start):span.duration,phases:span.phases.map(p=>({...p}))};};
        return {spans:[...traceSpans,...traceActive.values()].filter(span=>span.visible).map(copy).sort((a,b)=>a.start-b.start),events:traceEvents.map(event=>({...event})),now,recording:traceRecording,limit:traceLimit,dropped:traceDropped};
    }
    function traceClear(){traceSpans.length=0;traceEvents.length=0;traceDropped=0;}
    function traceSetRecording(value){traceRecording=!!value;return traceRecording;}
    function traceExport(format='json'){
        const snapshot=traceSnapshot();
        // Only structural fields leave the page. Provider names, paths and server messages
        // can contain arbitrary text, even after credential redaction.
        const models=new Map(),alias=item=>{
            const key=JSON.stringify([item.service,item.model]);
            if(!models.has(key))models.set(key,'M'+(models.size+1));
            item.model=models.get(key);delete item.service;
            if(!/^t[0-9]+$/.test(item.parentId))item.parentId='';
        };
        const labels=['Tới phụ đề đầu tiên','Tới audio TTS đầu tiên','Chuẩn bị audio ASR','Giải mã PCM 16 kHz','Tìm và tải audio nguồn','Gửi audio ASR','Lấy kết quả ASR','VAD silero','VAD rms','Chia đoạn ASR','Edge WebSocket'];
        const phaseName=name=>['local','execute','poll','request','websocket','queue','decode','vad'].includes(name)?name:'other';
        for(const span of snapshot.spans){
            alias(span);delete span.error;delete span.path;
            if(!['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(span.method))delete span.method;
            if(!labels.includes(span.name)&&!/^Đoạn [0-9]+ · [0-9.]+–[0-9.]+s$/.test(span.name))span.name=span.method||span.kind+' '+span.scope;
            span.phase=phaseName(span.phase);for(const phase of span.phases)phase.name=phaseName(phase.name);
        }
        for(const event of snapshot.events){alias(event);event.message=event.kind+' '+event.level;}
        if(format!=='chrome')return JSON.stringify({version:1,clock:'performance.now (ms)',...snapshot},null,2);
        const traceEvents=[],kinds=[...new Set([...snapshot.spans,...snapshot.events].map(x=>x.kind))],thread=kind=>kinds.indexOf(kind)+1;
        for(const span of snapshot.spans){for(const phase of span.phases)traceEvents.push({name:span.name+' · '+phase.name,cat:span.kind,ph:'X',ts:phase.start*1000,dur:Math.max(0,(phase.end??snapshot.now)-phase.start)*1000,pid:1,tid:thread(span.kind),args:{state:span.state,service:span.service,model:span.model,method:span.method,path:span.path,status:span.status,parentId:span.parentId}});}
        for(const event of snapshot.events)traceEvents.push({name:event.message,cat:event.kind,ph:'i',s:'t',ts:event.time*1000,pid:1,tid:thread(event.kind),args:{level:event.level,count:event.count}});
        for(const kind of kinds)traceEvents.push({name:'thread_name',ph:'M',pid:1,tid:thread(kind),args:{name:kind}});
        return JSON.stringify({displayTimeUnit:'ms',traceEvents},null,2);
    }

    // Register at document-start, before player hotkeys. Keep native editing defaults.
    function settingsKeyboardTarget(event, settingsRoot) {
        if (!settingsRoot) return null;
        const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
        const inside = path.includes(settingsRoot) || path.includes(settingsRoot.host) || settingsRoot.contains?.(event.target);
        if (!inside) return null;
        const editable = element => element?.nodeType === 1 && (
            /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) || element.isContentEditable
        );
        return path.find(editable) || (editable(settingsRoot.activeElement) ? settingsRoot.activeElement : null);
    }
    function isolateSettingsKeyboard(event) {
        if (!settingsKeyboardTarget(event, root)) return;
        // Do not preventDefault: typing, IME, clipboard, arrows and Tab stay native.
        // Capture on window also shields against document/player capture listeners.
        event.stopImmediatePropagation();
    }
    for (const type of ['keydown', 'keyup', 'keypress']) {
        window.addEventListener(type, isolateSettingsKeyboard, true);
    }

    const servicePresetTransport={openai:'http',gemini:'http',http:'http',stv:'http',android:'http',edge:'websocket',speech:'local'};
    const serviceCapabilities=['translation','tts','subtitle','image','asr','ocr'];
    const serviceAuxiliary=['voices','models','status'];
    const serviceCapabilityLabel={translation:'Dịch văn bản',tts:'TTS',subtitle:'Lấy phụ đề',image:'Dịch ảnh',asr:'ASR',ocr:'OCR',voices:'Lấy giọng',models:'Lấy model',status:'Trạng thái tác vụ'};
    function serviceAllowedCapabilities(type){return ['edge','speech','android'].includes(type)?['tts']:type==='stv'?['translation']:serviceCapabilities;}
    // Opt-in template: no default credentials or automatic switch of active TTS.
    function gemini38TtsTemplate(){
        return {name:'Gemini 3.8 TTS',type:'gemini',endpoint:'https://generativelanguage.googleapis.com/v1beta/interactions',keyRequired:true,method:'POST',models:[
            {name:'Flash TTS',kind:'tts',model:'gemini-3.8-flash-tts',voice:'Kore',format:'auto',limits:{concurrency:2,timeoutMs:60000}},
            {name:'Flash-Lite TTS',kind:'tts',model:'gemini-3.8-flash-lite-tts',voice:'Kore',format:'auto',limits:{concurrency:2,timeoutMs:60000}}
        ]};
    }
    function nativeTtsRecords(){return [{id:'builtin:edge',name:'Microsoft Edge TTS',type:'edge',models:[{id:'edge',name:'Giọng theo ngôn ngữ',kind:'tts',limits:{timeoutMs:20000}}]},{id:'builtin:speech',name:'Web Speech',type:'speech',models:[{id:'system',name:'Giọng hệ thống',kind:'tts',limits:{timeoutMs:15000}}]}];}
    function defaultServiceRecords(){return [
        {id:'builtin:index',name:'Index Translate',type:'openai',endpoint:'https://index-translate.bilibili.com/v1/chat/completions',models:[{id:'index',name:'Index 35B',model:'Index-Translate-35B-A3B',kind:'translation'},{id:'index9',name:'Index 9B',model:'Index-Translate-9B',kind:'translation'}]},
        {id:'builtin:stv',name:'Sáng Tác Việt',type:'stv',endpoint:'https://sangtacviet.com/index.php?ngmar=trans&langhint=chinese',models:[{id:'stv',name:'Trung → Việt',kind:'translation',responseType:'auto',limits:{timeoutMs:10000}}]}
        ,...nativeTtsRecords()
    ];}

    const serviceClone=value=>JSON.parse(JSON.stringify(value));
    function serviceNumber(value,fallback,min,max){const n=Number(value);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;}
    function serviceRegistryJson(value,label){
        if(value==null||value==='')return '';
        let data;try{data=typeof value==='string'?JSON.parse(value):value;}catch{throw Error(label+' phải là JSON hợp lệ');}
        if(!data||typeof data!=='object'||Array.isArray(data))throw Error(label+' phải là JSON object');
        return JSON.stringify(data,null,2);
    }
    function serviceRegistryUrl(value){
        let url;try{url=new URL(String(value).replace(/\{\{(?:model|apiKey|language)\}\}/g,'value'));}catch{throw Error('API Endpoint hoặc proxy không phải URL hợp lệ');}
        if(url.username||url.password||url.hash)throw Error('URL không được chứa tài khoản hoặc fragment');
        if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error('Dùng HTTPS hoặc HTTP localhost');
        return url;
    }
    function normalizeServiceRequests(source,type){
        if(source==null||source==='')return {};
        const raw=typeof source==='string'?JSON.parse(source):source;
        if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Request phải là JSON object');
        if(['edge','speech','android','stv'].includes(type))return {};
        const requests={};
        for(const [kind,entry] of Object.entries(raw)){
            if(![...serviceCapabilities,...serviceAuxiliary].includes(kind)||!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('Request không hợp lệ: '+kind);
            const path=String(entry.path||'').trim(),method=String(entry.method||'').toUpperCase(),responseType=String(entry.responseType||'').trim(),timeUnit=entry.timeUnit==='ms'?'ms':'s';
            if(path&&(!/^\/(?!\/)/.test(path)||/[\\#\r\n]/.test(path)))throw Error('Request path phải bắt đầu bằng / và cùng máy chủ');
            if(method&&!['GET','POST','PUT','PATCH','DELETE'].includes(method))throw Error('HTTP method không được hỗ trợ');
            if(responseType&&!['auto','json','text','binary','base64','url','pcm','srt','vtt'].includes(responseType))throw Error('Kiểu phản hồi không hợp lệ');
            const bodyType=entry.bodyType||'';if(bodyType&&!['multipart','binary','json'].includes(bodyType))throw Error('bodyType không hợp lệ');
            const cueFields=entry.cueFields;if(cueFields!==undefined&&(!cueFields||typeof cueFields!=='object'||Array.isArray(cueFields)||Object.keys(cueFields).length!==3||!['start','end','text'].every(k=>typeof cueFields[k]==='string'&&/^[A-Za-z_][A-Za-z0-9_-]*$/.test(cueFields[k])&&!['__proto__','constructor','prototype'].includes(cueFields[k]))))throw Error('cueFields cần start, end, text là tên trường hợp lệ');
            requests[kind]={...(cueFields?{cueFields:{start:cueFields.start,end:cueFields.end,text:cueFields.text}}:{}),path,method,...(bodyType?{bodyType}:{}),template:serviceRegistryJson(entry.template,'JSON Body'),responseType,responsePath:String(entry.responsePath||'').trim(),timeUnit};
        }
        return requests;
    }
    function normalizeServiceModel(source,type){
        const kind=serviceCapabilities.includes(source.kind)?source.kind:'translation',limits=source.limits||{},prompts=source.prompts||{};
        if(['edge','speech','android'].includes(type)&&kind!=='tts')throw Error('Dịch vụ này chỉ hỗ trợ TTS');
        if(type==='stv'&&kind!=='translation')throw Error('Sáng Tác Việt chỉ hỗ trợ dịch thuật');
        const model={id:String(source.id||serviceId(kind==='tts'?'tts':'custom')),name:String(source.name||source.model||'Model').trim().slice(0,100),kind,model:String(source.model||'').trim().slice(0,250),voice:String(source.voice||'').trim().slice(0,200),format:['auto','mp3','wav','opus','pcm','aac','flac'].includes(source.format)?source.format:'auto',template:serviceRegistryJson(source.template,'JSON Body'),responseType:String(source.responseType||'auto'),responsePath:String(source.responsePath||'').trim(),audioMime:String(source.audioMime||''),sampleRate:serviceNumber(source.sampleRate,24000,8000,192000),channels:serviceNumber(source.channels,1,1,8),prompts:{single:String(prompts.single||''),batch:String(prompts.batch||''),tts:String(prompts.tts||'')},limits:{rpm:serviceNumber(limits.rpm,0,0,1000000),tpm:serviceNumber(limits.tpm,0,0,1000000000),concurrency:serviceNumber(limits.concurrency,2,1,32),timeoutMs:serviceNumber(limits.timeoutMs,30000,1000,300000)},supportsReasoning:!!source.supportsReasoning,reasoning:source.supportsReasoning?String(source.reasoning||'').trim():'',revision:source.revision||nextServiceRevision()};
        if(!model.name)throw Error('Nhập tên model');
        model.capabilities=[...new Set([kind,...(Array.isArray(source.capabilities)?source.capabilities:[])])];
        if(model.capabilities.some(c=>!serviceAllowedCapabilities(type).includes(c)))throw Error('Khả năng không tương thích với preset');
        model.requests=normalizeServiceRequests(source.requests,type);
        if(source.polling!=null){
            const q=source.polling;
            if(!q||typeof q!=='object'||Array.isArray(q)||!model.requests.asr||!model.requests.status||!model.requests.status.path)throw Error('Polling ASR cần requests.asr và requests.status.path');
            const path=k=>{const s=String(q[k]||'').trim();if(s&&!/^\$?\.?[A-Za-z0-9_$-]+(?:\.[A-Za-z0-9_$-]+|\[\d+\])*$/.test(s))throw Error('Polling path không hợp lệ: '+k);return s;};
            const values=k=>{if(!Array.isArray(q[k])||!q[k].length||q[k].some(x=>typeof x!=='string'&&!Number.isFinite(x)&&typeof x!=='boolean'))throw Error('Polling cần '+k);return q[k].map(String);};
            const jobIdPath=path('jobIdPath')||'job_id',statePath=path('statePath'),resultPath=path('resultPath');
            if(!statePath)throw Error('Polling cần statePath');
            model.polling={jobIdPath,statePath,resultPath,doneValues:values('doneValues'),errorValues:values('errorValues'),intervalMs:serviceNumber(q.intervalMs,2000,250,30000),timeoutMs:serviceNumber(q.timeoutMs,180000,1000,1800000)};
            if(model.polling.doneValues.some(x=>model.polling.errorValues.includes(x)))throw Error('Polling done/error trùng nhau');
        }
        return model;
    }
    function normalizeServiceRecord(source){
        const requested=source.type||source.preset,type=Object.hasOwn(servicePresetTransport,requested)?requested:'openai';
        const keys=Array.isArray(source.apiKeys)?source.apiKeys:source.apiKey?[source.apiKey]:[];
        const record={id:String(source.id||serviceId('service')),name:String(source.name||'').trim().slice(0,100),type,endpoint:String(source.endpoint||'').trim(),apiKeys:[...new Set(keys.map(x=>String(x).trim()).filter(Boolean))],keyRequired:!!source.keyRequired,proxy:String(source.proxy||'').trim(),headers:serviceRegistryJson(source.headers,'Headers'),method:String(source.method||'POST').toUpperCase(),models:(source.models||[]).map(m=>normalizeServiceModel(m,type)),revision:source.revision||nextServiceRevision()};
        record.transport=servicePresetTransport[type];record.preset=type;
        if(record.id==='builtin:index'&&type==='openai'&&record.endpoint==='https://index-translate.bilibili.com/v1/chat/completions'){
            for(const m of record.models)if(m.kind==='translation'&&['Index-Translate-35B-A3B','Index-Translate-9B'].includes(m.model)){
                const original=(source.models||[]).find(x=>x.id===m.id);if(!Array.isArray(original?.capabilities))m.capabilities.push('image');
            }
        }
        if(!record.name)throw Error('Nhập tên dịch vụ');
        if(['edge','speech'].includes(type)){record.endpoint=record.proxy=record.headers='';record.apiKeys=[];record.keyRequired=false;return record;}
        if(type==='android'){
            record.endpoint='http://127.0.0.1:8765/tts';record.proxy=record.headers='';record.method='POST';record.keyRequired=true;record.apiKeys=record.apiKeys.slice(0,1);
            if(!/^[a-f0-9]{64}$/.test(record.apiKeys[0]||''))throw Error('Nhập token 64 ký tự từ Android TTS Bridge');
            for(const m of record.models){m.model='';m.format='wav';m.responseType='binary';m.template=m.responsePath=m.audioMime='';m.limits.concurrency=1;}
            return record;
        }
        if(!record.endpoint)throw Error('Nhập API Endpoint');
        serviceRegistryUrl(record.endpoint);
        if(record.proxy){if(!record.proxy.includes('{{url}}'))throw Error('Proxy cần chứa {{url}}');serviceRegistryUrl(record.proxy.replace(/\{\{url\}\}/g,encodeURIComponent('https://example.com/')));}
        if(!['POST','GET','PUT','PATCH','DELETE'].includes(record.method))throw Error('HTTP method không được hỗ trợ');
        for(const [key,value] of Object.entries(record.headers?JSON.parse(record.headers):{})){
            if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key))throw Error('Tên header không hợp lệ');
            if(value!==null&&!['string','number','boolean'].includes(typeof value))throw Error('Giá trị header phải là chuỗi hoặc null');
            if(/[\r\n]/.test(String(value)))throw Error('Header không được chứa ký tự xuống dòng');
        }
        return record;
    }
    function serviceMigrationNotice(){return serviceMigrationSkipped?serviceMigrationSkipped+' mục cấu hình cũ không hợp lệ chưa được chuyển đổi. Dữ liệu cũ vẫn được giữ để khôi phục.':'';}
    function migrateServiceRecords(){
        const records=defaultServiceRecords().map(normalizeServiceRecord),modelIds=new Set(records.flatMap(s=>s.models.map(m=>m.id)));
        for(const [key,kind] of [['wv-custom-providers-v1','translation'],['wv-tts-providers-v1','tts']]){
            let old;try{old=GM_getValue(key,[]);}catch{serviceMigrationSkipped++;continue;}
            if(!Array.isArray(old)){serviceMigrationSkipped++;continue;}
            for(const p of old){
                try{
                    if(!p||typeof p.id!=='string'||!p.id||typeof p.endpoint!=='string'||!p.endpoint.trim()||modelIds.has(p.id))throw Error('Invalid legacy entry');
                    const type=p.type==='gemini'?'gemini':p.type==='http'?'http':'openai';
                    const migrated=normalizeServiceRecord({id:'migrated:'+p.id,name:p.name||p.model||'Dịch vụ',type,endpoint:p.endpoint,apiKeys:p.apiKeys||[p.apiKey||''],keyRequired:!!p.keyRequired,proxy:p.proxy||'',headers:p.headers||'',method:p.method||'POST',revision:p.revision,models:[{...p,kind,name:p.model||p.name||'Model',responseType:p.responseType||'auto'}]});
                    records.push(migrated);modelIds.add(p.id);
                }catch{serviceMigrationSkipped++;}
            }
        }
        return records;
    }
    function validateServiceRecords(records){
        if(!Array.isArray(records))throw Error('Danh sách dịch vụ không hợp lệ');
        const next=records.map(normalizeServiceRecord),services=new Set(),models=new Set();
        for(const service of next){if(services.has(service.id))throw Error('ID dịch vụ bị trùng');services.add(service.id);for(const model of service.models){if(models.has(model.id))throw Error('ID model bị trùng');models.add(model.id);}}
        const routes=new Set();for(const service of next)for(const model of service.models)for(const kind of model.capabilities){const id=serviceRouteId(model,kind);if(routes.has(id))throw Error('ID tác vụ bị trùng');routes.add(id);}
        return next;
    }
    // Compact editable JSON. The normalized registry remains the only runtime schema.
    // API keys and revision stamps are excluded; custom headers/templates may still contain credentials.
    function serviceConfigObject(record){
        const result={name:record.name,preset:record.type||record.preset};
        const json=v=>typeof v==='string'?JSON.parse(v):v;
        if(record.endpoint&&!['edge','speech','android'].includes(result.preset))result.endpoint=record.endpoint;
        if(record.keyRequired&&result.preset!=='android')result.keyRequired=true;
        if(record.method&&record.method!=='POST')result.method=record.method;
        if(record.proxy)result.proxy=record.proxy;
        if(record.headers)result.headers=json(record.headers);
        result.models=(record.models||[]).map(m=>{
            const a={};if(m.id)a.id=m.id;a.name=m.name;a.kind=m.kind;
            if(m.model)a.model=m.model;
            if(m.capabilities?.length>1)a.capabilities=m.capabilities;
            for(const k of ['voice','responsePath','audioMime','reasoning'])if(m[k])a[k]=m[k];
            if(m.format&&m.format!=='auto'&&result.preset!=='android')a.format=m.format;
            if(m.responseType&&m.responseType!=='auto'&&result.preset!=='android')a.responseType=m.responseType;
            if(m.template)a.template=json(m.template);
            if(m.sampleRate&&m.sampleRate!==24000)a.sampleRate=m.sampleRate;
            if(m.channels&&m.channels!==1)a.channels=m.channels;
            if(m.supportsReasoning)a.supportsReasoning=true;
            const prompts=Object.fromEntries(Object.entries(m.prompts||{}).filter(([,v])=>v));
            if(Object.keys(prompts).length)a.prompts=prompts;
            const defaults={rpm:0,tpm:0,concurrency:2,timeoutMs:30000};
            const limits=Object.fromEntries(Object.entries(m.limits||{}).filter(([k,v])=>v!==defaults[k]&&!(result.preset==='android'&&k==='concurrency'&&v===1)));
            if(Object.keys(limits).length)a.limits=limits;
            const requests={};
            for(const [k,v] of Object.entries(m.requests||{})){
                requests[k]={};
                for(const [key,value] of Object.entries(v))if(value&&!(key==='timeUnit'&&value==='s'))requests[k][key]=key==='template'?json(value):value;
            }
            if(Object.keys(requests).length)a.requests=requests;
            if(m.polling)a.polling=serviceClone(m.polling);
            return a;
        });
        return result;
    }
    function serviceConfigText(record){return JSON.stringify(serviceConfigObject(record),null,2);}
    function serviceConfigDraft(text,previous,keys){
        let source;try{source=JSON.parse(text);}catch(e){throw Error('JSON không hợp lệ: '+e.message);}
        const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
        function fields(v,allowed,label){
            if(!object(v))throw Error(label+' phải là JSON object');
            for(const k of Object.keys(v))if(!allowed.includes(k))throw Error(label+': trường không được hỗ trợ '+k);
        }
        fields(source,['name','preset','type','transport','endpoint','keyRequired','method','proxy','headers','models'],'Dịch vụ');
        const type=source.preset||source.type;
        if(!Object.hasOwn(servicePresetTransport,type)||source.type&&source.preset&&source.type!==source.preset)throw Error('Preset không hợp lệ: openai, gemini, http, stv, android, edge, speech');
        if(source.transport&&source.transport!==servicePresetTransport[type])throw Error('Transport không tương thích với preset');
        if(typeof source.name!=='string'||!source.name.trim())throw Error('Nhập name của dịch vụ');
        if(!Array.isArray(source.models))throw Error('models phải là mảng');
        if(!source.models.length&&!previous)throw Error('Thêm ít nhất một model');
        if(source.models.length>100)throw Error('Tối đa 100 model mỗi dịch vụ');
        if(source.keyRequired!==undefined&&typeof source.keyRequired!=='boolean')throw Error('keyRequired phải là true hoặc false');
        if(source.method!==undefined&&!['GET','POST','PUT','PATCH','DELETE'].includes(source.method))throw Error('method không hợp lệ');
        const stringFields=(v,keys,label)=>{for(const k of keys)if(v[k]!==undefined&&typeof v[k]!=='string')throw Error(label+'.'+k+' phải là chuỗi');};
        const range=(v,k,min,max,label)=>{if(v[k]!==undefined&&(!Number.isInteger(v[k])||v[k]<min||v[k]>max))throw Error(label+'.'+k+' phải là số nguyên '+min+'–'+max);};
        stringFields(source,['name','preset','type','transport','endpoint','proxy','method'],'Dịch vụ');
        if(source.keyRequired&&!keys?.some(k=>String(k).trim())&&!['edge','speech'].includes(type))throw Error('Dịch vụ yêu cầu API key');
        const oldModels=new Map((previous?.models||[]).map(m=>[m.id,m]));
        const models=source.models.map((m,i)=>{
            const label='Model '+(i+1);
            fields(m,['id','name','kind','model','capabilities','voice','format','template','responseType','responsePath','audioMime','sampleRate','channels','prompts','limits','supportsReasoning','reasoning','requests','polling'],label);
            if(m.id!==undefined&&(typeof m.id!=='string'||!m.id.trim()))throw Error(label+': id không hợp lệ');
            if(typeof m.name!=='string'||!m.name.trim())throw Error(label+': thiếu name');
            if(!serviceCapabilities.includes(m.kind))throw Error(label+': kind không hợp lệ');
            if(m.capabilities!==undefined&&(!Array.isArray(m.capabilities)||m.capabilities.some(c=>!serviceCapabilities.includes(c))))throw Error(label+': capabilities không hợp lệ');
            const old=oldModels.get(m.id);
            if(old&&old.kind!==m.kind)throw Error(label+': không đổi kind của ID đã có; tạo model mới để đổi chức năng chính');
            stringFields(m,['name','kind','model','voice','format','responseType','responsePath','audioMime','reasoning'],label);
            if(m.supportsReasoning!==undefined&&typeof m.supportsReasoning!=='boolean')throw Error(label+'.supportsReasoning phải là true hoặc false');
            range(m,'sampleRate',8000,192000,label);range(m,'channels',1,8,label);
            if(m.prompts!==undefined){fields(m.prompts,['single','batch','tts'],label+' prompts');stringFields(m.prompts,['single','batch','tts'],label+'.prompts');}
            if(m.limits!==undefined){fields(m.limits,['rpm','tpm','concurrency','timeoutMs'],label+' limits');for(const [k,min,max] of [['rpm',0,1000000],['tpm',0,1000000000],['concurrency',1,32],['timeoutMs',1000,300000]])range(m.limits,k,min,max,label+'.limits');}
            if(m.requests!==undefined){
                fields(m.requests,[...serviceCapabilities,...serviceAuxiliary],label+' requests');
                if(!['http','openai','gemini'].includes(type)&&Object.keys(m.requests).length)throw Error(label+': preset này không hỗ trợ request tùy chỉnh');
                for(const [k,v] of Object.entries(m.requests)){const at=label+'.requests.'+k;fields(v,['path','method','template','responseType','responsePath','timeUnit','bodyType','cueFields'],at);stringFields(v,['path','method','responseType','responsePath','timeUnit','bodyType'],at);if(v.timeUnit!==undefined&&!['s','ms'].includes(v.timeUnit))throw Error(at+'.timeUnit phải là s hoặc ms');}
            }
            if(m.polling!==undefined){const at=label+'.polling';fields(m.polling,['jobIdPath','statePath','resultPath','doneValues','errorValues','intervalMs','timeoutMs'],at);stringFields(m.polling,['jobIdPath','statePath','resultPath'],at);range(m.polling,'intervalMs',250,30000,at);range(m.polling,'timeoutMs',1000,1800000,at);}
            if(m.format!==undefined&&!['auto','mp3','wav','opus','pcm','aac','flac'].includes(m.format))throw Error(label+': format không hợp lệ');
            if(m.responseType!==undefined&&!['auto','json','text','binary','base64','url','pcm','srt','vtt'].includes(m.responseType))throw Error(label+': responseType không hợp lệ');
            const caps=[m.kind,...(m.capabilities||[])];
            if(caps.includes('asr')&&!m.requests?.asr)throw Error(label+': thiếu requests.asr');
            if(caps.includes('subtitle')&&!m.requests?.subtitle)throw Error(label+': thiếu requests.subtitle');
            if(['openai','gemini'].includes(type)&&caps.some(c=>['translation','tts','image','asr','ocr'].includes(c))&&(typeof m.model!=='string'||!m.model.trim()))throw Error(label+': thiếu Model ID (model)');
            // New services pasted from another config receive fresh model IDs.
            const id=previous?m.id:undefined;
            const normalized=normalizeServiceModel({...m,id,revision:old?.revision||nextServiceRevision()},type);
            if(old&&JSON.stringify(normalized)!==JSON.stringify(old))normalized.revision=nextServiceRevision();
            return normalized;
        });
        const record=normalizeServiceRecord({...source,type,id:previous?.id||serviceId('service'),apiKeys:keys||[],models,revision:previous?.revision||nextServiceRevision()});
        // Model-only edits keep the connection revision, preserving unaffected model caches.
        if(previous){const connection=r=>{const {models,revision,...rest}=r;return JSON.stringify(rest);};if(connection(record)!==connection(previous))record.revision=nextServiceRevision();}
        return record;
    }
    // Shareable copy excludes literal configured keys and common credential fields.
    // Preserve template placeholders; the local editor itself is never modified.
    function serviceConfigShareText(text,keys=[]){
        let data;try{data=JSON.parse(text);}catch{throw Error('JSON không hợp lệ; sửa trước khi sao chép');}
        const secrets=keys.filter(Boolean);
        const clean=s=>{let result=s;for(const secret of secrets)for(const value of [secret,encodeURIComponent(secret)])if(value)result=result.split(value).join('[redacted]');
            return result.replace(/([?&](?:key|api_key|apikey|access_token|token|signature|sig)=)([^&#\s]+)/gi,(all,prefix,v)=>v.includes('{{')?all:prefix+'[redacted]').replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+/gi,'$1[redacted]');};
        function walk(v,key=''){
            if(typeof v==='string'){
                if(/authorization|api[-_]?key|token|secret|password|cookie|credential|signature/i.test(key)&&v&&!v.includes('{{'))return '[redacted]';
                return clean(v);
            }
            if(Array.isArray(v))return v.map(x=>walk(x,key));
            if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([k])=>!['apiKeys','apiKey'].includes(k)).map(([k,x])=>[k,walk(x,k)]));
            return v;
        }
        return JSON.stringify(walk(data),null,2);
    }
    function serviceConfigTemplate(preset){
        if(preset==='gemini')return gemini38TtsTemplate();
        if(preset==='edge')return {name:'Microsoft Edge TTS',type:'edge',models:[{name:'Mặc định',kind:'tts'}]};
        if(preset==='speech')return {name:'Web Speech',type:'speech',models:[{name:'Mặc định',kind:'tts'}]};
        if(preset==='android')return {name:'Android TTS Bridge',type:'android',models:[{name:'Mặc định',kind:'tts'}]};
        if(preset==='stv')return {name:'Sáng Tác Việt',type:'stv',endpoint:'https://sangtacviet.com/index.php?ngmar=trans&langhint=chinese',models:[{name:'Trung → Việt',kind:'translation'}]};
        if(preset==='index-echo')return {name:'Index Echo',type:'http',endpoint:'https://index-translate.bilibili.com',keyRequired:false,models:[{name:'Index Echo 9B',kind:'asr',model:'9b',requests:{asr:{method:'POST',path:'/api/echo/s2tt',bodyType:'multipart',template:{file:'{{audioFile}}',lang:'zh',model:'{{model}}',src:'zh',with_ts:'1'},responseType:'json',responsePath:'job_id'},status:{method:'GET',path:'/api/echo/result?job_id={{jobId}}',responseType:'json',responsePath:'echo.segs',timeUnit:'s',cueFields:{start:'st',end:'et',text:'zh'}}},polling:{jobIdPath:'job_id',statePath:'status',resultPath:'echo.segs',doneValues:['done'],errorValues:['failed','error'],intervalMs:2000,timeoutMs:300000},limits:{concurrency:2,timeoutMs:120000}}]};
        if(preset==='asr')return {name:'ASR API',type:'openai',endpoint:'https://api.openai.com/v1',keyRequired:true,models:[{name:'Whisper',kind:'asr',model:'whisper-1',requests:{asr:{method:'POST',path:'/v1/audio/transcriptions',bodyType:'multipart',template:{file:'{{audioFile}}',model:'{{model}}',response_format:'verbose_json'},responseType:'json',responsePath:'segments'}},limits:{concurrency:2,timeoutMs:60000}}]};
        if(preset==='subtitle')return {name:'Subtitle API',type:'http',endpoint:'https://api.example.com',models:[{name:'Phụ đề',kind:'subtitle',requests:{subtitle:{method:'GET',path:'/subtitles?url={{videoUrl}}',responseType:'json',responsePath:'data.cues'}}}]};
        if(preset==='http')return {name:'Custom HTTP',type:'http',endpoint:'https://api.example.com',models:[{name:'Model',kind:'translation',template:{text:'{{text}}'},responseType:'json',responsePath:'text'}]};
        return {name:'OpenAI-compatible',type:'openai',endpoint:'https://api.openai.com/v1',keyRequired:true,models:[{name:'Model',kind:'translation',model:'gpt-4o-mini'}]};
    }

    // Shared service/model registry. Credentials stay in userscript storage.
    const serviceStorageKey='wv-services-v2';
    const serviceListeners=new Set();
    let serviceRegistryIssue='',serviceMigrationSkipped=0,serviceRevision=Date.now();
    const serviceId=prefix=>prefix+':'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9);
    const nextServiceRevision=()=>++serviceRevision;
    function serviceRouteId(model,kind){return kind===model.kind?model.id:model.id+'::'+kind;}
    let services=[];
    try{
        const saved=GM_getValue(serviceStorageKey,null);
        if(saved!==null){
            if(saved?.version!==2||!Array.isArray(saved.services))throw Error('Không đọc được cấu hình dịch vụ đã lưu');
            services=validateServiceRecords(saved.services);if(!saved.nativeTts){const ids=new Set(services.flatMap(s=>[s.id,...s.models.map(m=>m.id)]));services=validateServiceRecords([...services,...nativeTtsRecords().filter(s=>!ids.has(s.id)&&!s.models.some(m=>ids.has(m.id)))]);try{GM_setValue(serviceStorageKey,{...saved,services,nativeTts:true});}catch{}}serviceMigrationSkipped=serviceNumber(saved.migrationSkipped,0,0,1000000);serviceRegistryIssue=serviceMigrationNotice();
        }else{
            services=migrateServiceRecords();serviceRegistryIssue=serviceMigrationNotice();
            try{GM_setValue(serviceStorageKey,{version:2,services,nativeTts:true,migrationSkipped:serviceMigrationSkipped});}catch{serviceRegistryIssue=[serviceRegistryIssue,'Chưa lưu được cấu hình đã chuyển đổi; cấu hình cũ vẫn được giữ.'].filter(Boolean).join(' ');}
        }
    }catch(e){serviceRegistryIssue=e.message;}
    function serviceRecords(){return serviceClone(services);}
    function serviceModelLabel(service,model){return service.models?.length===1?service.name:model.name;}
    function flattenServiceModel(service,model,kind=model.kind){
        const label=serviceModelLabel(service,model);
        const peers=services.flatMap(s=>s.models.filter(m=>m.id!==model.id&&(m.capabilities||[m.kind]).includes(kind)&&serviceModelLabel(s,m)===label).map(m=>({service:s,model:m})));
        const qualified=label===service.name?label+' · '+(model.model||model.name):label+' · '+service.name;
        const duplicate=peers.some(({service:s,model:m})=>(label===s.name?label+' · '+(m.model||m.name):label+' · '+s.name)===qualified);
        return {...service,...model,...(kind!==model.kind?{template:'',responseType:'auto',responsePath:''}:{}),kind,id:serviceRouteId(model,kind),modelId:model.id,serviceId:service.id,serviceName:service.name,modelName:model.name,displayName:peers.length?qualified+(duplicate?' · '+model.id:''):label,name:service.name+' · '+model.name,apiKey:service.apiKeys?.[0]||'',revision:String(service.revision)+':'+String(model.revision),models:undefined};
    }
    function serviceProviders(kind){return services.flatMap(service=>service.models.filter(model=>!kind||(model.capabilities||[model.kind]).includes(kind)).map(model=>flattenServiceModel(service,model,kind||model.kind)));}
    function serviceProviderFor(id){
        if(!id)return undefined;
        for(const service of services)for(const model of service.models){
            if(model.id===id)return flattenServiceModel(service,model);
            for(const kind of model.capabilities||[])if(kind!==model.kind&&serviceRouteId(model,kind)===id)return flattenServiceModel(service,model,kind);
        }
        return undefined;
    }
    function onServiceRegistryChange(listener){serviceListeners.add(listener);return ()=>serviceListeners.delete(listener);}
    function saveServiceRecords(records){
        const next=validateServiceRecords(records);
        const routeVersions=records=>new Map(records.flatMap(s=>s.models.flatMap(m=>m.capabilities.map(k=>[serviceRouteId(m,k),String(s.revision)+':'+String(m.revision)]))));
        const before=routeVersions(services),after=routeVersions(next),changed=new Set([...before.keys(),...after.keys()].filter(id=>before.get(id)!==after.get(id)));
        GM_setValue(serviceStorageKey,{version:2,services:next,nativeTts:true,migrationSkipped:serviceMigrationSkipped});
        services=next;serviceRegistryIssue=serviceMigrationNotice();
        // A saved edit is an explicit repair of these routes; stale permanent errors
        // must not survive the new configuration or affect untouched models.
        if(typeof resetServiceHealth==='function')for(const id of changed)resetServiceHealth(id);
        for(const listener of serviceListeners){try{listener({changed});}catch(e){console.warn('[Web Voice-over] Không cập nhật được giao diện dịch vụ:',e?.message||'Error');}}
    }



    // Shared API transport. Credentials stay in userscript storage and are never logged.
    function serviceKeys(p){return [...new Set((Array.isArray(p.apiKeys)?p.apiKeys:[p.apiKey]).filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()))];}
    const serviceSensitiveKey=key=>/^(?:key|api[-_]?keys?|authorization|proxy-authorization|cookie|set-cookie|password|secret|token|signature|sig)$|(?:^|[-_])(?:api[-_]?key|token|secret|password|credential)$/i.test(key);
    function serviceRedact(value,p={}){
        const secrets=serviceKeys(p);
        let configured={};try{configured=typeof p.headers==='string'?JSON.parse(p.headers||'{}'):p.headers||{};}catch{}
        for(const [k,v] of Object.entries(configured))if(/authorization|api.?key|token|secret|cookie/i.test(k)&&typeof v==='string'&&!v.includes('{{'))secrets.push(v);
        const collect=(v,key='')=>{if(serviceSensitiveKey(key)&&typeof v==='string'&&v&&!v.includes('{{'))secrets.push(v);else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v))collect(x,k);};
        try{collect(typeof p.template==='string'?JSON.parse(p.template||'{}'):p.template);}catch{}
        for(const spec of Object.values(p.requests||{})){try{collect(JSON.parse(spec.template||'{}'));}catch{}try{for(const [key,value] of new URL(spec.path,'https://placeholder.invalid').searchParams)if(serviceSensitiveKey(key)&&value&&!value.includes('{{'))secrets.push(value);}catch{}}
        for(const endpoint of [p.endpoint,p.proxy])try{for(const [key,value] of new URL(endpoint).searchParams)if(serviceSensitiveKey(key)&&value&&!value.includes('{{'))secrets.push(value);}catch{}
        const clean=s=>{let v=String(s);for(const secret of secrets)for(const needle of [secret,encodeURIComponent(secret)])if(needle)v=v.split(needle).join('[redacted]');return v.replace(/([?&](?:key|api_key|apikey|access_token|token|signature|sig)=)[^&#\s]*/gi,'$1[redacted]').replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+/gi,'$1[redacted]');};
        const walk=(v,key='')=>{if(serviceSensitiveKey(key))return '[redacted]';if(typeof v==='string')return clean(v);if(Array.isArray(v))return v.map(x=>walk(x));if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,walk(x,k)]));return v;};
        return walk(value);
    }
    function serviceUrl(value){const u=new URL(String(value).trim());if(u.username||u.password||u.hash)throw Error('URL không được chứa tài khoản hoặc fragment');if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('Dùng HTTPS hoặc HTTP localhost');return u;}
    function serviceTemplate(value,vars){
        if(typeof value==='string'){const token=value.match(/^\{\{([A-Za-z][A-Za-z0-9]*)\}\}$/);if(token&&Object.hasOwn(vars,token[1]))return vars[token[1]];return value.replace(/\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g,(all,key)=>Object.hasOwn(vars,key)?String(vars[key]):all);}
        if(Array.isArray(value))return value.map(x=>serviceTemplate(x,vars));
        if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,serviceTemplate(v,vars)]));return value;
    }
    function serviceJson(value,label){if(typeof value==='string'){try{return JSON.parse(value);}catch{throw Error(label+' không phải JSON hợp lệ');}}return value;}
    function serviceEndpoint(p,kind,vars={}){
        const raw=String(p.endpoint||'').trim();if(!raw)throw Error('Chưa nhập API endpoint');
        const interpolated=raw.replace(/\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g,(all,k)=>Object.hasOwn(vars,k)?encodeURIComponent(String(vars[k]??'')):all);
        const u=serviceUrl(interpolated),type=p.type||'openai';
        let path=u.pathname.replace(/\/+$/,'');
        if(type==='openai'){
            const suffix=kind==='tts'?'/audio/speech':'/chat/completions';
            if(!path)path='/v1'+suffix;else if(/\/v\d+(?:beta\d*)?$/.test(path))path+=suffix;
        }else if(type==='gemini'&&!/:generateContent$|\/interactions$/.test(path)){
            const model=String(p.model||'').replace(/^models\//,'');if(!model)throw Error('Chưa nhập Gemini model');
            if(!path)path='/v1beta/models/'+encodeURIComponent(model)+':generateContent';
            else if(/\/v\d+(?:beta\d*)?$/.test(path))path+='/models/'+encodeURIComponent(model)+':generateContent';
            else if(path.endsWith('/models'))path+='/'+encodeURIComponent(model)+':generateContent';
            else if(/\/models\/[^/]+$/.test(path))path+=':generateContent';
        }
        u.pathname=path||'/';return u.href;
    }
    function serviceProxyUrl(p,url){if(!p.proxy)return url;if(!String(p.proxy).includes('{{url}}'))throw Error('Proxy cần chứa {{url}} để nhận URL đích');return serviceUrl(String(p.proxy).replace(/\{\{url\}\}/g,encodeURIComponent(url))).href;}
    function serviceLanguage(kind,p){if(p.language)return p.language;try{return kind==='tts'?voiceLanguage():targetLanguage();}catch{return 'vi';}}
    function isGemini38Tts(p){return p?.type==='gemini'&&/^gemini-3\.8-flash(?:-lite)?-tts$/.test(String(p.model||'').replace(/^models\//,''));}
    function serviceAudioFilename(context){
        const audio=context.audioFile,mime=String(audio?.type||'').split(';')[0].toLowerCase(),ext=({'audio/mpeg':'mp3','audio/mp3':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/mp4':'m4a','audio/aac':'aac','audio/ogg':'ogg','audio/webm':'webm','audio/flac':'flac','audio/x-flac':'flac'})[mime]||'bin';
        const name=String(context.audioFilename||audio?.name||'').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g,'').slice(0,200);
        return name||'audio.'+ext;
    }
    function serviceBuildRequest(p,kind,text,key='',context={}){
        try{
        const android=p.type==='android',aux=['voices','models','status'].includes(kind),extra=!['translation','tts'].includes(kind),spec=p.requests?.[kind];
        if(android){
            if(!['tts','voices'].includes(kind)||! /^[a-f0-9]{64}$/.test(key))throw Error('Android TTS Bridge cần token hợp lệ');
            p={...p,endpoint:'http://127.0.0.1:8765/'+(kind==='voices'?'voices':'tts'),method:kind==='voices'?'GET':'POST',headers:'',proxy:'',template:'',responseType:kind==='voices'?'json':'binary',responsePath:kind==='voices'?'voices':''};
        }else if(extra&&!['openai','gemini','http'].includes(p.type||'openai'))throw Error('Preset không hỗ trợ request này');
        if(extra&&!android&&!spec&&kind!=='image')throw Error('Chưa cấu hình request '+kind);
        if(spec&&!android){
            const base=serviceUrl(p.endpoint);
            if(spec.path){
                if(!/^\/(?!\/)/.test(spec.path)||/[\\#\r\n]/.test(spec.path))throw Error('Request path không hợp lệ');
                const endpoint=new URL(spec.path,base);if(endpoint.origin!==base.origin)throw Error('Request phải cùng máy chủ');
                // Preserve templates until after safe variable interpolation.
                p={...p,endpoint:base.origin+spec.path};
            }
            p={...p,method:spec.method||p.method,template:spec.template||(extra?'':p.template),responseType:spec.responseType||(extra?'auto':p.responseType),responsePath:spec.responsePath||(extra?'':p.responsePath)};
        }else if(extra&&!android)p={...p,template:'',responseType:'auto',responsePath:''};
        if(kind==='ocr')throw Error('Runtime '+kind.toUpperCase()+' chưa được triển khai');
        if(p.keyRequired&&!key)throw Error('Dịch vụ yêu cầu API key');
        const type=p.type||'openai',vars={apiKey:key,model:p.model||'',text:String(text),voice:p.voice||'',language:serviceLanguage(kind,p),speed:Number(p.speed)||1,format:!p.format||p.format==='auto'?(p.type==='openai'||!p.type?'mp3':''):p.format};
        const gemini38=kind==='tts'&&isGemini38Tts(p);
        if(gemini38&&!vars.voice)vars.voice='Kore';
        Object.assign(vars,{videoUrl:String(context.videoUrl||''),videoId:String(context.videoId||''),cid:String(context.cid||''),sourceLanguage:String(context.sourceLanguage||''),targetLanguage:String(context.targetLanguage||vars.language),imageUrl:String(context.imageUrl||''),jobId:String(context.jobId||'')});
        vars.prompt=String(serviceTemplate(kind==='tts'?p.prompts?.tts||'':context.prompt||'',vars));
        const endpoint=serviceEndpoint(extra&&!android&&kind!=='image'||spec?.path&&!android?{...p,type:'http'}:p,kind,vars),interactions=/\/interactions(?:\?|$)/.test(endpoint);
        let body,headers={'Content-Type':'application/json'};
        if(key)headers[type==='gemini'?'x-goog-api-key':'Authorization']=type==='gemini'?key:'Bearer '+key;
        if(android){body=kind==='voices'?{}:{text:String(text),voice:p.voice||'',language:vars.language};}
        else if(kind==='asr'){body={file:'{{audioFile}}',model:vars.model,response_format:'verbose_json'};}
        else if(kind==='subtitle'){body={url:vars.videoUrl,...(vars.videoId?{videoId:vars.videoId}:{}),...(vars.cid?{cid:vars.cid}:{})};}
        else if(aux){body=kind==='status'?{jobId:vars.jobId}:{};}
        else if(kind==='image'){
            if(!vars.imageUrl)throw Error('Thiếu URL hoặc data URL ảnh');
            if(type==='openai')body={model:p.model,messages:[{role:'user',content:[{type:'text',text:String(text)},{type:'image_url',image_url:{url:vars.imageUrl}}]}],stream:false};
            else if(!p.template)throw Error('Dịch ảnh với preset này cần JSON Body riêng');
        }else if(type==='stv'){
            headers['Content-Type']='application/x-www-form-urlencoded';body=new URLSearchParams({ajax:'trans',content:String(text)}).toString();
        }else if(type==='gemini'){
            if(interactions){
                body={model:p.model,input:[{type:'user_input',content:[{type:'text',text:String(text),...(kind==='tts'&&vars.prompt?{annotations:[{type:'speech_metadata',style:vars.prompt}]}:{})}]}]};
                if(kind==='tts'){body.response_format={type:'audio'};body.generation_config={speech_config:[{voice:vars.voice}]};if(gemini38)body.stream=false;}
            }else{
                const part={text:String(text)};if(kind==='tts'&&vars.prompt)part.speechMetadata={style:vars.prompt};
                body={contents:[{role:'user',parts:[part]}]};
                if(kind==='tts')body.generationConfig={responseModalities:['AUDIO'],speechConfig:{voiceConfig:gemini38||/^voice(?:key)?_/.test(p.voice||'')?{voice:vars.voice}:{prebuiltVoiceConfig:{voiceName:p.voice}}}};
                else if(p.reasoning)body.generationConfig={thinkingConfig:/^-?\d+$/.test(String(p.reasoning))?{thinkingBudget:Number(p.reasoning)}:{thinkingLevel:String(p.reasoning).toUpperCase()}};
            }
        }else if(type==='openai'){
            body=kind==='tts'?{model:p.model,input:String(text),voice:p.voice,response_format:vars.format,speed:vars.speed}:{model:p.model,messages:[{role:'user',content:String(text)}],stream:false};
            if(kind==='tts'&&vars.prompt)body.instructions=vars.prompt;
            if(kind!=='tts'&&p.reasoning)body.reasoning_effort=p.reasoning;
        }else body=kind==='tts'?{model:p.model,text:String(text),voice:p.voice,language:vars.language}:{model:p.model,text:String(text),language:vars.language};
        if(type==='gemini'&&kind==='tts'&&vars.format){
            const formats={mp3:['AUDIO_MP3','audio/mpeg'],opus:['AUDIO_OGG_OPUS','audio/ogg'],wav:['AUDIO_WAV','audio/wav'],pcm:['AUDIO_L16','audio/l16']},format=formats[vars.format];
            if(gemini38&&!['wav','pcm'].includes(vars.format)&&!p.template)throw Error('Gemini 3.8 TTS: chọn Tự động, WAV hoặc PCM');
            if(!format&&!p.template)throw Error('Gemini không có preset cho định dạng này; chọn Tự động hoặc dùng JSON Body');
            if(format){if(interactions)body.response_format={type:'audio',mime_type:format[1],sample_rate:Number(p.sampleRate)||24000};else body.generationConfig.responseFormat={audio:{mimeType:format[0],sampleRate:Number(p.sampleRate)||24000}};}
        }
        if(p.template&&String(p.template).trim())body=serviceTemplate(serviceJson(p.template,'JSON Body'),vars);
        const custom=serviceJson(p.headers||'{}','Headers');if(!custom||Array.isArray(custom)||typeof custom!=='object')throw Error('Headers phải là JSON object');
        for(const [k,v] of Object.entries(custom)){
            const previous=Object.keys(headers).find(x=>x.toLowerCase()===k.toLowerCase());if(previous)delete headers[previous];
            if(v!==null&&v!=='')headers[k]=String(serviceTemplate(v,vars));
        }
        const method=String(p.method||'POST').toUpperCase();if(!['GET','POST','PUT','PATCH','DELETE'].includes(method))throw Error('HTTP method không được hỗ trợ');
        let data=method==='GET'?undefined:typeof body==='string'?body:JSON.stringify(body);
        if(kind==='asr'){
            if(method==='GET')throw Error('ASR yêu cầu upload POST/PUT/PATCH');
            const audio=context.audioFile,bodyType=spec?.bodyType||'multipart';if(!(audio instanceof Blob)||!audio.size)throw Error('Thiếu audio ASR');
            if(bodyType==='multipart'){const form=new FormData();for(const [k,v] of Object.entries(body||{})){if(v==='{{audioFile}}')form.append(k,audio,serviceAudioFilename(context));else if(v!==null&&v!==undefined)form.append(k,String(v));}if(!Object.values(body||{}).includes('{{audioFile}}'))throw Error('Multipart ASR thiếu {{audioFile}}');for(const k of Object.keys(headers))if(k.toLowerCase()==='content-type')delete headers[k];data=form;}
            else if(bodyType==='binary'){for(const k of Object.keys(headers))if(k.toLowerCase()==='content-type')delete headers[k];headers['Content-Type']=audio.type||'application/octet-stream';data=audio;}
            else{if(!context.audioBase64)throw Error('Thiếu audio base64');body=serviceTemplate(body,{audioBase64:context.audioBase64});data=JSON.stringify(body);}
        }
        return {url:serviceProxyUrl(p,endpoint),endpoint,method,headers,data,body,kind,responseType:p.responseType||'auto',responsePath:p.responsePath||''};
        }catch(error){error.code=error.code||'CONFIG_ERROR';error.retryable=false;error.requestSent=false;throw error;}
    }
    function serviceRequestPreview(p,kind,text,context={}){
        const request=serviceBuildRequest({...p,keyRequired:false},kind,text,serviceKeys(p)[0]||'',context);
        let body=request.body;
        if(kind==='asr'){
            const mode=p.requests?.asr?.bodyType||'multipart',audio=context.audioFile,metadata={filename:serviceAudioFilename(context),mime:audio?.type||'application/octet-stream',bytes:context.previewOnly?null:audio?.size};
            if(mode==='binary')body={upload:metadata};
            else if(mode==='multipart')body=Object.fromEntries(Object.entries(body||{}).map(([k,v])=>[k,v==='{{audioFile}}'?metadata:v]));
            else{const redactAudio=x=>typeof x==='string'?x.split('{{audioBase64}}').join('[audio base64]').split(context.audioBase64||'{{audioBase64}}').join('[audio base64]'):Array.isArray(x)?x.map(redactAudio):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,redactAudio(v)])):x;body=redactAudio(body);}
        }
        return serviceRedact({url:request.url,method:request.method,headers:request.headers,body,responseType:request.responseType,responsePath:request.responsePath},p);
    }
    function servicePath(object,path){
        if(!path)return object;const normalized=String(path).replace(/^\$\.?/,'').replace(/\[(\d+)\]/g,'.$1');
        if(!/^[A-Za-z0-9_$-]+(?:\.[A-Za-z0-9_$-]+)*$/.test(normalized))throw Error('Response path dùng dạng data.audio hoặc candidates[0].content.parts[0].inlineData.data');
        let value=object;for(const part of normalized.split('.')){if(['__proto__','constructor','prototype'].includes(part))throw Error('Response path không hợp lệ');if(value==null||!Object.hasOwn(value,part))return undefined;value=value[part];}return value;
    }
    function serviceParseJson(r,p,limit=serviceTextLimit){const raw=serviceResponseText(r,limit);let json;try{json=JSON.parse(raw);}catch{throw Error('API trả về dữ liệu không phải JSON');}if(json?.error)throw Error(serviceRedact(String(json.error.message||JSON.stringify(json.error)),p).slice(0,700));return {json,raw};}
    // Named HTTP requests share auth, timeouts, throttling and the normal HTTP transport.
    async function requestServiceData(p,kind,context,signal,{rawResponse=false}={}){
        if(!['subtitle','image','asr','voices','models','status'].includes(kind))throw Error('Request không trả dữ liệu kiểu này');
        const route={...p,id:['voices','models','status'].includes(kind)?(p.modelId||p.id)+'::'+kind:p.id,modelId:p.modelId||p.id};
        return serviceWithSlot(route,context.videoUrl||context.imageUrl||context.jobId||'',signal,async (key,charge)=>{
            const request=serviceBuildRequest(p,kind,context.prompt||'',key,context);request.traceId=charge?.traceId;
            const r=await serviceHttp(p,request,signal),raw=serviceResponseText(r);
            if(['text','srt','vtt'].includes(request.responseType)||request.responseType==='auto'&&!request.responsePath&&!/^\s*[\[{]/.test(raw)&&!/json/i.test(serviceContentType(r)))return raw;
            let json;
            try{({json}=serviceParseJson(r,p));}
            catch(error){error.requestSent=true;error.status=r.status;throw error;}
            if(rawResponse)return json;
            const result=request.responsePath?servicePath(json,request.responsePath):json;
            if(result===undefined)throw Error('Không tìm thấy dữ liệu theo response path');
            if(kind==='asr'&&!request.responsePath&&Array.isArray(json.segments))return json.segments;
            if(kind==='image'&&!request.responsePath){const text=json.choices?.[0]?.message?.content??json.text??json.translation;if(typeof text==='string')return text;}
            return result;
        },{traceId:context.traceId,poll:kind==='status',kind:kind==='status'?'asr':kind,name:kind==='status'?'Lấy kết quả ASR':kind==='asr'?'Gửi audio ASR':kind});
    }
    function serviceJobDelay(ms,signal){
        return new Promise((resolve,reject)=>{if(signal?.aborted)return reject(serviceAbortError());let timer;
            const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(serviceAbortError());};
            timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);signal?.addEventListener('abort',abort,{once:true});
        });
    }
    async function servicePollWait(ms,signal,traceId){
        if(typeof tracePhase==='function')tracePhase(traceId,'poll');
        await serviceJobDelay(ms,signal);
        if(signal?.aborted)throw serviceAbortError();
    }
    // The caller owns this small serializable handle; a retry resumes GET after acceptance.
    // Never include audio, credentials or job IDs in telemetry.
    async function requestAsrResult(p,context,signal,report=()=>{},job={}){
        const q=p.polling,started=performance.now(),traceId=context.traceId;
        const problem=(message,code)=>Object.assign(Error(message),{code,retryable:false});
        if(signal?.aborted)throw serviceAbortError();
        if(job.ambiguous&&!job.jobId)throw problem('Chưa xác định server đã nhận audio; nhấn Thử lại để cho phép gửi lại, có thể tạo job trùng','ASR_JOB_UNKNOWN');
        if(job.terminal)throw problem(job.terminalMessage||'Job ASR đã thất bại; nhấn Thử lại hoặc đổi model','ASR_JOB_FAILED');
        if(job.expired)throw problem('Hết thời gian chờ job ASR; Thử lại sẽ tiếp tục lấy kết quả job đã nhận','ASR_JOB_TIMEOUT');
        const remember=async()=>{if(typeof job.onChange==='function')await job.onChange();};
        const ctrl=new AbortController(),abort=()=>ctrl.abort();signal?.addEventListener('abort',abort,{once:true});
        if(q&&!job.deadlineAt)job.deadlineAt=Date.now()+q.timeoutMs;
        let timedOut=false,submitting=false;
        const timer=q?setTimeout(()=>{timedOut=true;ctrl.abort();},Math.max(0,job.deadlineAt-Date.now())):null;
        try{
            if(q&&job.deadlineAt<=Date.now()){timedOut=true;throw problem('Hết thời gian chờ job ASR','ASR_JOB_TIMEOUT');}
            if(!job.jobId){
                job.submittedAt=Date.now();await remember();submitting=true;
                if(ctrl.signal.aborted)throw serviceAbortError();
                report('Gửi ASR · '+(p.requests?.asr?.bodyType||'multipart'));
                if(typeof tracePhase==='function')tracePhase(traceId,'execute');
                const raw=await requestServiceData(p,'asr',context,ctrl.signal,{rawResponse:true});submitting=false;
                if(!q){
                    if(raw&&typeof raw==='object'&&!Array.isArray(raw)&&raw.job_id!=null){
                        job.jobId=String(raw.job_id);job.acceptedAt=Date.now();await remember();
                        throw problem('ASR đã trả job_id; cần cấu hình requests.status và polling để lấy phụ đề','ASR_RESULT_INVALID');
                    }
                    const path=p.requests?.asr?.responsePath,data=path?servicePath(raw,path):raw?.segments??raw;
                    if(data===undefined)throw problem('Không tìm thấy dữ liệu ASR theo responsePath','ASR_RESULT_INVALID');
                    report('ASR đã nhận phản hồi · tổng '+((performance.now()-started)/1000).toFixed(2)+'s');return data;
                }
                const id=servicePath(raw,q.jobIdPath);
                if(!['string','number'].includes(typeof id)||!String(id).trim()||String(id).length>512){job.ambiguous=true;await remember();throw problem('ASR không trả job ID hợp lệ; kiểm tra jobIdPath trước khi gửi lại','ASR_JOB_UNKNOWN');}
                job.jobId=String(id);job.acceptedAt=Date.now();job.ambiguous=false;await remember();
                report('ASR đã nhận job · chờ và POST '+((performance.now()-started)/1000).toFixed(2)+'s · polling '+q.intervalMs+' ms');
            }else{
                if(!q)throw problem('Job ASR đã nhận; cần cấu hình polling để lấy kết quả','ASR_RESULT_INVALID');
                report('Tiếp tục lấy kết quả job ASR đã nhận');
            }
            let delay=Math.max(0,q.intervalMs-(job.acceptedAt?Math.max(0,Date.now()-job.acceptedAt):0));
            while(true){
                if(delay>0)await servicePollWait(delay,ctrl.signal,traceId);
                delay=q.intervalMs;
                let result;const pollStart=performance.now();
                try{if(typeof tracePhase==='function')tracePhase(traceId,'execute');result=await requestServiceData(p,'status',{jobId:job.jobId,traceId},ctrl.signal,{rawResponse:true});}
                catch(error){
                    if(error.code!=='SERVICE_COOLDOWN'||error.blocked)throw error;
                    report('Job ASR chờ dịch vụ; giữ job đã nhận');
                    await servicePollWait(Math.max(250,Math.min(30000,(error.retryAt||Date.now())-Date.now())),ctrl.signal,traceId);delay=0;continue;
                }
                const state=servicePath(result,q.statePath);
                if(state===undefined||state===null||typeof state==='object')throw problem('Không tìm thấy trạng thái job theo statePath','ASR_RESULT_INVALID');
                if(q.errorValues.includes(String(state))){
                    job.terminal=true;job.terminalMessage='Job ASR thất bại: '+serviceRedact(String(result?.message||result?.error||state),p).slice(0,500);await remember();
                    throw problem(job.terminalMessage,'ASR_JOB_FAILED');
                }
                if(q.doneValues.includes(String(state))){
                    const data=servicePath(result,q.resultPath||p.requests.status.responsePath||'');
                    if(data===undefined||data===null)throw problem('Job hoàn thành nhưng thiếu phụ đề theo resultPath','ASR_RESULT_INVALID');
                    report('Job ASR hoàn thành'+(job.acceptedAt?' · sau nhận job '+((Date.now()-job.acceptedAt)/1000).toFixed(2)+'s':'')+' · lần xử lý '+((performance.now()-started)/1000).toFixed(2)+'s');return data;
                }
                report('ASR đang xử lý · '+serviceRedact(String(state),p).slice(0,80)+' · chờ và GET '+((performance.now()-pollStart)/1000).toFixed(2)+'s');
            }
        }catch(error){
            if(submitting&&!job.jobId){
                if(error.requestSent===false||error.code==='SERVICE_COOLDOWN'||error.code==='REQUEST_SETUP'){job.submittedAt=0;job.deadlineAt=0;}
                else if(timedOut||error.name==='AbortError'||Number(error.status)>=500||Number(error.status)===408||
                    error.requestSent===true&&(!error.status||error.status<300)||
                    !Number(error.status)&&/timeout|network|hết thời|kết nối/i.test(error.message||''))job.ambiguous=true;
                else job.submittedAt=0;
                await remember();
            }
            if(timedOut){job.expired=!!job.jobId;await remember();if(!job.jobId&&!job.ambiguous)throw Object.assign(Error('Hết thời gian chờ dịch vụ trước khi gửi audio'),{code:'TIMEOUT',retryable:true,requestSent:false});throw problem(job.jobId?'Hết thời gian chờ job ASR; Thử lại sẽ tiếp tục lấy kết quả job đã nhận':'Hết thời gian chờ POST ASR; chưa rõ server đã nhận audio, nhấn Thử lại để cho phép gửi lại',job.jobId?'ASR_JOB_TIMEOUT':'ASR_JOB_UNKNOWN');}
            if(job.ambiguous&&error.name!=='AbortError')throw problem('Chưa xác định server đã nhận audio · '+serviceRedact(error.message||String(error),p)+' · Nhấn Thử lại để gửi lại, có thể tạo job trùng','ASR_JOB_UNKNOWN');
            throw error;
        }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
    }
    function serviceInteractionParts(json){return (json.steps||[]).filter(s=>s.type==='model_output').flatMap(s=>s.content||[]);}

    const serviceKeyCursor=new Map();
    // Health belongs to a model/configuration and its credentials, not to a cue.
    // Transient outages share a model circuit so rotating keys cannot multiply retries.
    const serviceHealth=new Map(),serviceProblems=new Map();let serviceHealthVersion=0;
    function serviceErrorKind(error,p){
        if(error?.name==='AbortError'||error?.code==='ABORT_ERR')return 'abort';
        if(error?.retryable===false||error?.permanent===true)return 'permanent';
        if(error?.code==='SERVICE_COOLDOWN')return error.blocked?'permanent':'cooldown';
        const status=Number(error?.status)||0;
        // A rejected credential may advance to another configured key on the same model.
        if((status===401||status===403)&&error.credentialError!==false&&p&&serviceHealthStatus(p).available)return 'transient';
        if(error?.blocked||/^(?:RESPONSE_SCHEMA|CONFIG_ERROR|INVALID_MODEL|INVALID_RESPONSE|ASR_JOB_UNKNOWN|ASR_JOB_TIMEOUT|ASR_JOB_FAILED|ASR_RESULT_INVALID)$/.test(error?.code||''))return 'permanent';
        if(status>=400&&status<500&&![408,425,429].includes(status))return 'permanent';
        if(error?.retryable===true||status>=500||[408,425,429].includes(status)||/^(?:TIMEOUT|NETWORK_ERROR|ETIMEDOUT|ECONNRESET)$/.test(error?.code||''))return 'transient';
        if(/Chưa (?:cấu hình|nhập|có giọng)|cần (?:token|API key)|không hỗ trợ|không hợp lệ|không phải JSON|Response path|Base64|Phản hồi quá lớn|Nội dung vượt TPM/i.test(error?.message||''))return 'permanent';
        return 'transient';
    }
    function serviceProblem(kind,p,error){
        const classification=serviceErrorKind(error,p);if(classification==='abort'||classification==='cooldown')return;const configured=!!p;p=p||{};
        const id=kind+'|'+(p.id||p.modelId||''),old=serviceProblems.get(id);if(old&&(error?.code==='SERVICE_COOLDOWN'||old.blocked&&classification==='transient'))return old;
        const auth=[401,403].includes(Number(error?.status))&&error?.credentialError!==false;
        if(configured&&classification==='permanent'&&!auth){const entry=serviceHealthEntry(p);if(!entry.blocked)serviceHealthOpen(entry,Infinity,true);}
        const health=configured?serviceHealthStatus(p):{blocked:true,retryAt:Infinity},clean=value=>typeof traceSafeText==='function'?traceSafeText(value,p):serviceRedact(String(value||''),p).replace(/https?:\/\/\S+/gi,'[URL]').slice(0,500);
        const problem={kind,providerId:p.id||'',modelId:p.modelId||p.id||'',service:clean(p.serviceName||p.name||p.serviceId||''),model:clean(p.model||p.modelName||''),message:clean(error?.message||error),classification,blocked:classification==='permanent'||health.blocked,retryAt:health.retryAt,at:Date.now(),count:(old?.count||0)+1};
        serviceProblems.set(id,problem);if(serviceProblems.size>32)serviceProblems.delete(serviceProblems.keys().next().value);
        if(typeof traceEvent==='function')traceEvent({kind,level:'error',message:problem.message,provider:p});return problem;
    }
    function serviceProblemClear(kind,p){for(const [id,problem] of serviceProblems)if(!problem.blocked&&(!kind||problem.kind===kind)&&(!p||problem.providerId===(typeof p==='string'?p:p.id)))serviceProblems.delete(id);}
    function serviceProblemSnapshot(){return [...serviceProblems.values()].sort((a,b)=>b.at-a.at).map(problem=>({...problem}));}
    function serviceHealthScope(p){return JSON.stringify([p.serviceId||'',p.id||'',p.revision||'',p.type||'',p.endpoint||'',p.model||'',p.method||'',p.headers||'',p.template||'',p.proxy||'',p.requests||{},serviceKeys(p)]);}
    function serviceHealthEntry(p,key=null){
        const scope=serviceHealthScope(p),id=scope+'|'+(key===null?'model':JSON.stringify(key));let entry=serviceHealth.get(id);
        if(!entry){entry={id,providerId:p.id,scope,failures:0,attempt:0,until:0,blocked:false,probe:false,version:0,lastUsed:Date.now()};serviceHealth.set(id,entry);
            // Keep current configuration and live probes; discard old configurations at a bounded size.
            if(serviceHealth.size>512)for(const [oldId,old] of serviceHealth){if(serviceHealth.size<=384)break;if(old.scope!==scope&&!old.probe)serviceHealth.delete(oldId);}
        }entry.lastUsed=Date.now();return entry;
    }
    function serviceHealthView(entry,now=Date.now()){
        if(entry.blocked)return {available:false,state:'blocked',retryAt:Infinity,blocked:true,probing:false};
        if(entry.probe)return {available:false,state:'probe',retryAt:now+1000,blocked:false,probing:true};
        if(entry.until>now)return {available:false,state:'cooldown',retryAt:entry.until,blocked:false,probing:false};
        return {available:true,state:entry.until?'probe':'ready',retryAt:now,blocked:false,probing:false};
    }
    function serviceHealthStatus(p){
        if(!p)return {available:false,state:'missing',retryAt:Infinity,retryAfterMs:Infinity,blocked:true,probing:false,label:'Chưa chọn dịch vụ'};
        const now=Date.now(),model=serviceHealthView(serviceHealthEntry(p),now),keys=serviceKeys(p),views=(keys.length?keys:['']).map(key=>serviceHealthView(serviceHealthEntry(p,key),now));
        let state=model;if(model.available){state=views.find(x=>x.available)||views.find(x=>x.probing)||views.reduce((a,b)=>a.retryAt<=b.retryAt?a:b);if(state.available&&model.state==='probe')state={...state,state:'probe'};}
        const retryAfterMs=Number.isFinite(state.retryAt)?Math.max(0,state.retryAt-now):Infinity;
        const label=state.blocked?'Tạm dừng: kiểm tra cấu hình, API key hoặc quyền truy cập':state.probing?'Đang thử kết nối lại':!state.available?'Nghỉ '+Math.ceil(retryAfterMs/1000)+' giây':state.state==='probe'?'Sẵn sàng thử lại':'Sẵn sàng';
        return {...state,retryAfterMs,label};
    }
    function serviceProviderStatus(p){return p?(p.name||p.modelName||p.model||p.id)+' · '+serviceHealthStatus(p).label:'Chưa chọn dịch vụ';}
    function serviceHealthEpoch(){return serviceHealthVersion;}
    function resetServiceHealth(providerOrId){
        const id=typeof providerOrId==='string'?providerOrId:providerOrId?.id;
        for(const [key,entry] of serviceHealth)if(!id||entry.providerId===id||String(entry.providerId).startsWith(id+'::')){entry.version++;entry.probe=false;serviceHealth.delete(key);}
        for(const [key,problem] of serviceProblems)if(!id||problem.providerId===id||String(problem.providerId).startsWith(id+'::'))serviceProblems.delete(key);serviceHealthVersion++;
    }
    function serviceUnavailableError(p){const health=serviceHealthStatus(p),error=Error(serviceProviderStatus(p));error.name='ServiceUnavailableError';error.code='SERVICE_COOLDOWN';error.retryAt=health.retryAt;error.retryAfterMs=health.retryAfterMs;error.blocked=health.blocked;error.requestSent=false;return error;}
    function serviceHealthTake(p){
        if(!serviceHealthStatus(p).available)throw serviceUnavailableError(p);
        const model=serviceHealthEntry(p),keys=serviceKeys(p),candidates=keys.length?keys:[''],cursorId=p.serviceId||p.id||serviceHealthScope(p),cursor=serviceKeyCursor.get(cursorId)||0;
        let key,credential;
        for(let i=0;i<candidates.length;i++){const index=(cursor+i)%candidates.length,entry=serviceHealthEntry(p,candidates[index]);if(serviceHealthView(entry).available){key=candidates[index];credential=entry;serviceKeyCursor.set(cursorId,index+1);break;}}
        if(!credential)throw serviceUnavailableError(p);
        const token={model,credential,modelVersion:model.version,credentialVersion:credential.version,key};
        if(model.until)model.probe=true;if(credential.until)credential.probe=true;return token;
    }
    function serviceHealthOpen(entry,delay,blocked=false){entry.failures=0;entry.attempt++;entry.until=blocked?Infinity:Date.now()+Math.max(1000,delay);entry.blocked=blocked;entry.probe=false;entry.version++;}
    function serviceHealthFinish(token,error){
        if(!token)return;const current=(entry,version)=>serviceHealth.get(entry.id)===entry&&entry.version===version;
        const modelCurrent=current(token.model,token.modelVersion),keyCurrent=current(token.credential,token.credentialVersion);
        if(error&&(serviceErrorKind(error)==='abort'||serviceErrorKind(error)==='cooldown')){if(modelCurrent)token.model.probe=false;if(keyCurrent)token.credential.probe=false;return;}
        if(!error){for(const [entry,valid] of [[token.model,modelCurrent],[token.credential,keyCurrent]])if(valid){if(entry.until||entry.probe||entry.blocked)entry.version++;entry.failures=entry.attempt=entry.until=0;entry.blocked=entry.probe=false;}return;}
        const status=Number(error.status)||0;
        if(error.credentialError!==false&&(status===401||status===403||status===429)){
            if(keyCurrent)serviceHealthOpen(token.credential,status===429?(Number.isFinite(error.retryAfterMs)?error.retryAfterMs:60000):Infinity,status!==429);
            if(modelCurrent)token.model.probe=false;return;
        }
        if(keyCurrent)token.credential.probe=false;
        if(!modelCurrent)return;
        const entry=token.model;if(serviceErrorKind(error)==='permanent'){serviceHealthOpen(entry,Infinity,true);return;}entry.failures++;
        if(entry.probe||entry.failures>=2||status===503&&Number.isFinite(error.retryAfterMs))serviceHealthOpen(entry,Math.max(Math.min(300000,30000*2**entry.attempt),Number.isFinite(error.retryAfterMs)?error.retryAfterMs:0));
    }

    const serviceQueues=new Map();
    function serviceAbortError(){const e=Error('Aborted');e.name='AbortError';e.requestSent=false;return e;}
    function serviceWithSlot(p,text,signal,run,options={}){
        if(signal?.aborted)return Promise.reject(serviceAbortError());
        if(!serviceHealthStatus(p).available)return Promise.reject(serviceUnavailableError(p));
        const id=(p.serviceId||'')+'|'+(p.modelId||p.id),limits=p.limits||{},rpm=Math.max(0,Number(limits.rpm)||0),tpm=Math.max(0,Number(limits.tpm)||0),concurrency=Math.max(1,Number(limits.concurrency)||4),tokens=Math.max(1,Math.ceil(String(text).length/4));
        if(tpm&&tokens>tpm)return Promise.reject(Object.assign(Error('Nội dung vượt TPM đã đặt (ước lượng token); tăng giới hạn hoặc giảm batch'),{code:'CONFIG_ERROR',retryable:false,requestSent:false}));
        let queue=serviceQueues.get(id);if(!queue){queue={active:0,jobs:[],history:[],timer:null};serviceQueues.set(id,queue);}
        return new Promise((resolve,reject)=>{
            const traceId=typeof traceBegin==='function'?traceBegin({kind:options.kind||p.kind,provider:p,name:options.name||'Tác vụ dịch vụ',scope:'operation',parentId:options.traceId,phase:'queue'}):null;
            const job={provider:p,started:false,signal,run,resolve,reject,rpm,tpm,concurrency,tokens,poll:options.poll===true,abort:null,traceId};
            job.abort=()=>{if(job.started)return;const index=queue.jobs.indexOf(job);if(index>=0)queue.jobs.splice(index,1);signal?.removeEventListener('abort',job.abort);serviceQueueTraceEnd(job,serviceAbortError());reject(serviceAbortError());serviceDrain(queue);};
            signal?.addEventListener('abort',job.abort,{once:true});queue.jobs.push(job);serviceDrain(queue);
        });
    }
    function serviceQueueTraceEnd(job,error){
        if(typeof traceEnd!=='function'||!job.traceId)return;const kind=error?serviceErrorKind(error):'';
        traceEnd(job.traceId,!error?'success':kind==='abort'?'abort':kind==='cooldown'?'deferred':'error',{error:error?serviceRedact(error.message||String(error),job.provider):undefined,status:error?.status});
    }
    function serviceDrain(queue){
        clearTimeout(queue.timer);queue.timer=null;
        const now=Date.now();queue.history=queue.history.filter(x=>now-x.time<60000);
        while(queue.jobs.length){
            // Give accepted jobs at most two consecutive passes over queued submissions.
            const first=queue.jobs[0];
            if(queue.active>=first.concurrency)return;
            const preferPoll=(queue.pollBurst||0)<2;
            const preferred=queue.jobs.findIndex(item=>item.poll===preferPoll);
            if(preferred>0)queue.jobs.unshift(queue.jobs.splice(preferred,1)[0]);
            const job=queue.jobs[0];if(job.signal?.aborted){queue.jobs.shift();job.signal.removeEventListener('abort',job.abort);serviceQueueTraceEnd(job,serviceAbortError());job.reject(serviceAbortError());continue;}
            if(!serviceHealthStatus(job.provider).available){queue.jobs.shift();job.signal?.removeEventListener('abort',job.abort);const error=serviceUnavailableError(job.provider);serviceQueueTraceEnd(job,error);job.reject(error);continue;}
            if(queue.active>=job.concurrency)return;
            if(job.rpm&&queue.history.length>=job.rpm||job.tpm&&queue.history.reduce((n,x)=>n+x.tokens,0)+job.tokens>job.tpm){
                queue.timer=setTimeout(()=>serviceDrain(queue),Math.max(1,Math.min(60000,60001-(now-(queue.history[0]?.time||now)))));return;
            }
            queue.jobs.shift();queue.pollBurst=job.poll?Math.min(2,(queue.pollBurst||0)+1):0;job.started=true;queue.active++;job.signal?.removeEventListener('abort',job.abort);
            const charge={time:Date.now(),tokens:job.tokens,traceId:job.traceId};let token;
            try{token=serviceHealthTake(job.provider);}catch(error){queue.active--;serviceQueueTraceEnd(job,error);job.reject(error);continue;}queue.history.push(charge);
            Promise.resolve().then(()=>{if(job.signal?.aborted)throw serviceAbortError();if(typeof tracePhase==='function')tracePhase(job.traceId,'execute');return job.run(token.key,charge);}).then(value=>{serviceHealthFinish(token);serviceQueueTraceEnd(job);job.resolve(value);},error=>{serviceHealthFinish(token,error);serviceQueueTraceEnd(job,error);job.reject(error);}).finally(()=>{queue.active--;serviceDrain(queue);});
        }
    }

    const serviceTextLimit=2*1024*1024;
    function serviceArrayBuffer(value){if(Object.prototype.toString.call(value)==='[object ArrayBuffer]')return value;if(ArrayBuffer.isView(value))return value.buffer.slice(value.byteOffset,value.byteOffset+value.byteLength);return null;}
    function serviceResponseText(r,limit=serviceTextLimit){let text;try{text=r.responseText;}catch{}if(typeof text==='string'&&text)return text;const bytes=serviceArrayBuffer(r.response);if(bytes)return new TextDecoder().decode(bytes.slice(0,limit));return typeof r.response==='string'?r.response:'';}
    function serviceContentType(r){return String(r.responseHeaders||'').match(/^content-type:\s*([^\r\n]+)/im)?.[1]?.trim()||'';}
    function serviceBodyBytes(value){const bytes=serviceArrayBuffer(value);if(bytes)return bytes.byteLength;if(typeof Blob!=='undefined'&&value instanceof Blob)return value.size;if(typeof value==='string'&&typeof Blob!=='undefined')return new Blob([value]).size;return undefined;}
    function serviceFailure(r,p){const raw=serviceResponseText(r);let message=raw;try{const j=JSON.parse(raw);message=j.error?.message||j.error_description||j.message||raw;}catch{}return serviceRedact('HTTP '+r.status+(message?' · '+String(message).replace(/<[^>]+>/g,' ').replace(/\s+/g,' '):''),p).slice(0,700);}
    function serviceHttp(p,request,signal,binary=false){return new Promise((resolve,reject)=>{
        let req,done=false,timer,sent=false;const timeout=Math.max(1000,Math.min(300000,Number(p.limits?.timeoutMs)||60000));
        const traceId=typeof traceBegin==='function'?traceBegin({provider:p,parentId:request.traceId,kind:request.traceKind,scope:'request',name:String(request.method||'GET')+' '+traceSafePath(request.url,p),method:request.method,path:request.url,phase:'request',sentBytes:serviceBodyBytes(request.data)}):null;
        const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);if(error)error.requestSent=sent;if(typeof traceEnd==='function')traceEnd(traceId,error?(error.name==='AbortError'?'abort':'error'):'success',{error:error?serviceRedact(error.message||String(error),p):undefined,status:value?.status||error?.status,bytes:value?serviceBodyBytes(serviceArrayBuffer(value.response)||serviceResponseText(value)):undefined});error?reject(error):resolve(value);};
        const abort=()=>{finish(serviceAbortError());req?.abort?.();};if(signal?.aborted)return abort();signal?.addEventListener('abort',abort,{once:true});
        const expire=()=>{const error=Error('Timeout sau '+Math.round(timeout/1000)+' giây');error.code='TIMEOUT';finish(error);req?.abort?.();};timer=setTimeout(expire,timeout+1000);
        try{sent=true;req=GM_xmlhttpRequest({method:request.method,url:request.url,headers:request.headers,data:request.data,anonymous:true,redirect:'error',responseType:binary?'arraybuffer':'text',timeout,
            onload:r=>{if(done)return;if(r.status<200||r.status>=300){const error=Error(serviceFailure(r,p));error.status=Number(r.status);error.credentialError=request.credentialError!==false;const retry=String(r.responseHeaders||'').match(/^retry-after:\s*([^\r\n]+)/im)?.[1]?.trim();if(retry){const seconds=Number(retry),date=Date.parse(retry);if(/^\d+$/.test(retry)&&Number.isFinite(seconds))error.retryAfterMs=seconds*1000;else if(/[A-Za-z]{3}/.test(retry)&&Number.isFinite(date))error.retryAfterMs=Math.max(0,date-Date.now());}return finish(error);}const bytes=serviceArrayBuffer(r.response);if(bytes?.byteLength>(binary?serviceAudioLimit*1.5:serviceTextLimit)||!binary&&serviceResponseText(r).length>serviceTextLimit){const error=Error('Phản hồi quá lớn');error.code='RESPONSE_SCHEMA';error.retryable=false;return finish(error);}finish(null,r);},
            onerror:()=>{const error=Error('Network error: kiểm tra endpoint, proxy và quyền kết nối của userscript');error.code='NETWORK_ERROR';finish(error);},ontimeout:expire,onabort:()=>finish(serviceAbortError())});}
        catch(e){sent=false;const error=Error(serviceRedact(e.message||String(e),p));error.code='REQUEST_SETUP';error.retryable=false;finish(error);}
    });}

    async function androidBridgeVoices(p,signal){
        const key=serviceKeys(p)[0]||'';if(!/^[a-f0-9]{64}$/.test(key))throw Error('Nhập token từ Android TTS Bridge');
        const request=serviceBuildRequest({...p,type:'android'},'voices','',key);
        const r=await serviceHttp({...p,limits:{timeoutMs:8000}},request,signal);
        const {json}=serviceParseJson(r,p);if(!Array.isArray(json.voices))throw Error('Bridge trả danh sách giọng không hợp lệ');
        return json.voices.filter(v=>v&&typeof v.id==='string'&&typeof v.lang==='string').slice(0,2000);
    }

    function serviceSubtitleCues(data,timeUnit='s',cueFields=null){
        let list=data;
        if(typeof list==='string'){
            const raw=list.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
            if(/X-TIMESTAMP-MAP|xywh=/i.test(raw))throw Error('Timeline phụ đề không được hỗ trợ');
            const stamp=v=>v.replace(',','.').split(':').reduce((n,x)=>n*60+Number(x),0);
            list=[];
            for(const block of raw.split(/\n[ \t]*\n/)){
                const lines=block.split('\n');if(/^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0]))continue;
                const i=lines.findIndex(l=>/^\s*(?:\d+:)?\d{2}:\d{2}[.,]\d{3}\s*-->/.test(l));if(i<0)continue;
                const m=lines[i].match(/^\s*((?:\d+:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d+:)?\d{2}:\d{2}[.,]\d{3})(?:\s|$)/);if(m)list.push({start:stamp(m[1]),end:stamp(m[2]),text:lines.slice(i+1).join('\n')});
            }
            timeUnit='s';cueFields=null;
        }else if(list&&typeof list==='object'&&!Array.isArray(list))list=list.cues||list.subtitles||list.body;
        if(!Array.isArray(list)||list.length>100000)throw Error('Phụ đề API cần mảng cue hợp lệ');
        const divisor=timeUnit==='ms'?1000:1;
        const cues=list.map((c,id)=>{
            const field=k=>c&&Object.hasOwn(c,k)?c[k]:undefined;
            const a=cueFields?field(cueFields.start):c?.start??c?.from,b=cueFields?field(cueFields.end):c?.end??c?.to,t=cueFields?field(cueFields.text):c?.text??c?.content;
            return {id,start:a==null||a===''?NaN:Number(a)/divisor,end:b==null||b===''?NaN:Number(b)/divisor,text:typeof t==='string'?t.replace(/<[^>]*>/g,'').trim():''};
        }).filter(c=>Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.start>=0&&c.end>c.start&&c.text);
        if(!cues.length)throw Error('API không trả cue phụ đề hợp lệ');
        return cues.sort((a,b)=>a.start-b.start);
    }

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

    async function requestServiceText(p,input,signal,options={}){return serviceWithSlot(p,input,signal,async(key,charge)=>{
        const started=performance.now(),request=serviceBuildRequest(p,'translation',input,key);request.traceId=charge.traceId;
        const r=await serviceHttp(p,request,signal);let text,raw=serviceResponseText(r),usage;
        const mode=request.responseType==='auto'?(p.type==='stv'||p.type==='http'&&!/^\s*[{\[]/.test(raw)&&!/json/i.test(serviceContentType(r))?'text':'json'):request.responseType;
        if(mode==='text')text=raw;
        else{const parsed=serviceParseJson(r,p),j=parsed.json;usage=j.usage?.total_tokens||j.usageMetadata?.totalTokenCount;
            if(request.responsePath)text=servicePath(j,request.responsePath);
            else if(p.type==='gemini')text=j.candidates?.[0]?.content?.parts?.filter(x=>typeof x.text==='string'&&!x.thought).map(x=>x.text).join('')||serviceInteractionParts(j).filter(x=>x.type==='text').map(x=>x.text).join('');
            else text=j.choices?.[0]?.message?.content??j.text??j.translation;
            if(Array.isArray(text))text=text.filter(x=>x.type==='text'||x.type==='output_text').map(x=>x.text||'').join('');
        }
        if(typeof text!=='string'||!text.trim()||/<\/?(?:html|body|script)\b/i.test(text))throw Object.assign(Error('Không tìm thấy văn bản trong phản hồi; kiểm tra response path'),{code:'RESPONSE_SCHEMA',retryable:false});
        if(Number.isFinite(usage)&&usage>0)charge.tokens=usage;
        const diagnostics={provider:p.id,latencyMs:Math.round(performance.now()-started),status:r.status,contextSent:false};
        if(options.details!==false){diagnostics.requestPayload=serviceRedact(request.data,p);diagnostics.endpoint=serviceRedact(request.endpoint,p);}
        const safeText=serviceRedact(text,p);try{options.validate?.(safeText,diagnostics);}catch(error){error.diagnostics=diagnostics;throw error;}
        return {text:safeText,raw:options.details===false?'':serviceRedact(raw,p),diagnostics};
    },{kind:'translation',name:'Dịch '+(p.model||p.name||'')});}
    function requestServiceTextCallback(p,input,callback,options={}){
        const ctrl=new AbortController();
        requestServiceText(p,input,ctrl.signal,{...options,details:false}).then(r=>{if(!ctrl.signal.aborted)callback(null,r.text,'',r.diagnostics);},e=>{
            if(!ctrl.signal.aborted)callback(serviceRedact(e.message,p),null,'',{provider:p.id,contextSent:false,...e.diagnostics,name:e.name,status:e.status??e.diagnostics?.status,code:e.code,retryAt:e.retryAt,retryAfterMs:e.retryAfterMs,blocked:e.blocked,credentialError:e.credentialError,retryable:e.retryable});
        });return {abort(){ctrl.abort();}};
    }

    const serviceAudioLimit=32*1024*1024;
    function serviceBase64(value){
        if(typeof value!=='string'||!value.trim())throw Error('Response path không chứa Base64 audio');
        let mime='',encoded=value.trim();const data=encoded.match(/^data:([^;,]+);base64,([\s\S]*)$/i);if(data){mime=data[1];encoded=data[2];}
        encoded=encoded.replace(/\s/g,'');if(encoded.length>Math.ceil(serviceAudioLimit*4/3)+4)throw Error('Audio vượt 32 MB');
        if(!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)||encoded.length%4===1)throw Error('Base64 audio không hợp lệ');
        let decoded;try{decoded=atob(encoded);}catch{throw Error('Base64 audio không hợp lệ');}
        const bytes=new Uint8Array(decoded.length);for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i);return {bytes,mime};
    }
    function serviceAudioSignature(bytes){const ascii=(a,b)=>String.fromCharCode(...bytes.subarray(a,b));if(ascii(0,4)==='RIFF'&&ascii(8,12)==='WAVE')return 'audio/wav';if(ascii(0,4)==='OggS')return 'audio/ogg';if(ascii(0,4)==='fLaC')return 'audio/flac';if(ascii(0,3)==='ID3'||bytes[0]===255&&(bytes[1]&224)===224)return 'audio/mpeg';if(ascii(4,8)==='ftyp')return 'audio/mp4';return '';}
    function servicePcmWav(bytes,p,mime=''){
        const rate=Number(mime.match(/(?:rate|samplerate)=(\d+)/i)?.[1]||p.sampleRate||24000),channels=Number(mime.match(/channels=(\d+)/i)?.[1]||p.channels||1),bits=Number(p.pcmBits||16);
        if(bits!==16)throw Error('PCM hiện hỗ trợ 16-bit; chọn đúng định dạng audio');
        if(!Number.isInteger(rate)||rate<8000||rate>192000||!Number.isInteger(channels)||channels<1||channels>8||bytes.length%(channels*2))throw Error('PCM sample rate, channels hoặc số byte không hợp lệ');
        const out=new Uint8Array(44+bytes.length),v=new DataView(out.buffer),write=(offset,value)=>{for(let i=0;i<value.length;i++)out[offset+i]=value.charCodeAt(i);};
        write(0,'RIFF');v.setUint32(4,36+bytes.length,true);write(8,'WAVE');write(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,rate,true);v.setUint32(28,rate*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);write(36,'data');v.setUint32(40,bytes.length,true);out.set(bytes,44);
        if(p.pcmEndian==='big')for(let i=44;i<out.length;i+=2){const b=out[i];out[i]=out[i+1];out[i+1]=b;}
        return new Blob([out],{type:'audio/wav'});
    }
    function serviceAudioBlob(bytes,p,mime='',forcePcm=false){
        if(!bytes?.length||bytes.length>serviceAudioLimit)throw Error('Audio trống hoặc vượt 32 MB');
        const signature=serviceAudioSignature(bytes);if(signature)return new Blob([bytes],{type:signature});
        const prefix=new TextDecoder().decode(bytes.subarray(0,80)).trim();if(/^[{\[]\s*"|^<(!doctype|html|body|\?xml)/i.test(prefix)||/json|text\/|html/i.test(mime))throw Error('API trả về JSON/văn bản thay vì audio; kiểm tra parser và thông báo lỗi');
        if(forcePcm||/audio\/(?:l16|pcm|raw)|pcm_s16/i.test(mime))return servicePcmWav(bytes,p,mime);
        if(mime.toLowerCase().startsWith('audio/'))return new Blob([bytes],{type:mime.split(';')[0]});
        throw Error('Không nhận diện được audio; chọn Base64, URL hoặc PCM đúng với API');
    }

    async function requestServiceAudio(p,text,signal){return serviceWithSlot(p,text,signal,async(key,charge)=>{
        const request=serviceBuildRequest(p,'tts',text,key);request.traceId=charge?.traceId;
        const r=await serviceHttp(p,request,signal,true);let mode=request.responseType,parsed;
        if(mode==='auto'){
            const mime=serviceContentType(r),bytes=serviceArrayBuffer(r.response),prefix=bytes?new TextDecoder().decode(bytes.slice(0,40)).trim():'';
            if(p.type==='gemini'||/json/i.test(mime)||/^[{\[]\s*"/.test(prefix)){
                parsed=serviceParseJson(r,p,serviceAudioLimit*1.5);const j=parsed.json,value=request.responsePath?servicePath(j,request.responsePath):j.url||j.audio?.url||j.data?.url||j.audio||j.data||(typeof j==='string'?j:undefined);
                mode=typeof value==='string'&&/^https?:\/\//.test(value)?'url':'base64';
            }else mode=p.format==='pcm'?'pcm':'binary';
        }
        if(mode==='base64'||mode==='url'){
            const {json}=parsed||serviceParseJson(r,p,serviceAudioLimit*1.5);let value,mime='';
            if(request.responsePath){value=servicePath(json,request.responsePath);const parentPath=request.responsePath.replace(/(?:\.[^.]+|\[\d+\])$/,'');const parent=parentPath!==request.responsePath?servicePath(json,parentPath):json;mime=parent?.mimeType||parent?.mime_type||parent?.mime||'';}
            else if(p.type==='gemini'){const audio=json.candidates?.[0]?.content?.parts?.map(x=>x.inlineData||x.inline_data).find(x=>x?.data)||serviceInteractionParts(json).filter(x=>x.type==='audio').at(-1)||json.output_audio;value=audio?.data;mime=audio?.mimeType||audio?.mime_type||'';}
            else value=mode==='url'?(json.url||json.audio?.url||json.data?.url||json.audio||json.data||(typeof json==='string'?json:undefined)):(json.audio?.data||json.data?.audio||json.audio||json.data||(typeof json==='string'?json:undefined));
            if(mode==='url'){
                if(typeof value!=='string'||!value)throw Error('Response path không chứa URL audio');const url=serviceUrl(value).href;
                // A returned CDN URL receives no provider credentials, even on a different origin.
                const audio=await serviceHttp(p,{url:serviceProxyUrl(p,url),method:'GET',headers:{},data:undefined,credentialError:false,traceId:charge?.traceId,kind:'tts'},signal,true),bytes=serviceArrayBuffer(audio.response);
                return serviceAudioBlob(bytes&&new Uint8Array(bytes),p,serviceContentType(audio)||p.audioMime||'');
            }
            const decoded=serviceBase64(value);mime=decoded.mime||mime||p.audioMime||'';
            return serviceAudioBlob(decoded.bytes,p,mime,p.format==='pcm'||!mime&&p.type==='gemini');
        }
        const bytes=serviceArrayBuffer(r.response),mime=serviceContentType(r)||p.audioMime||'';
        if(/json/.test(mime)){const {json}=serviceParseJson(r,p);throw Error(serviceRedact(json.message||'API trả JSON; chọn parser Base64 hoặc URL audio',p));}
        return serviceAudioBlob(bytes&&new Uint8Array(bytes),p,mime,mode==='pcm'||p.format==='pcm');
    },{kind:'tts',name:'Tạo audio '+(p.model||p.name||'')});}

    const provider=id=>$(id)?.value||'';
    const translations = new Map(), pending = new Map();

    // All translation models, including defaults, use the shared service registry.
    const customFor=id=>{const p=serviceProviderFor(id);return p?.kind==='translation'?p:null;};
    const usesChat=id=>{const p=customFor(id);return !!p&&p.type!=='stv';};
    function requestCustomChat(p,input,callback,options={}){
        return requestServiceTextCallback(p,input,(err,text,raw,diagnostics={})=>{
            callback(err,text,raw,{provider:p.id,contextSent:false,...diagnostics});
        },options);
    }

    const bufferDefaults={bufferMax:60,batchMax:15,audioMB:64,audioParallel:5};
    const bufferConfig={...bufferDefaults,translationParallel:2};
    function normalizeBuffer(){bufferConfig.batchMax=clamp(Math.round(bufferConfig.batchMax),1,15);bufferConfig.bufferMax=clamp(Math.round(bufferConfig.bufferMax),bufferConfig.batchMax,600);bufferConfig.audioMB=clamp(Math.round(bufferConfig.audioMB),32,256);bufferConfig.audioParallel=clamp(Math.round(bufferConfig.audioParallel),1,16);}
    try{const saved=JSON.parse(localStorage.getItem('bili-ai-buffer-unified')||'{}');for(const k of Object.keys(bufferDefaults))if(Number.isFinite(saved[k]))bufferConfig[k]=saved[k];}catch{}
    normalizeBuffer();
    let bufferEnd=-1;
    function bufferWindow(start,total,end,max,batch){return end<start||end-start<=max-batch?Math.min(total,start+max):Math.min(total,end,start+max);}
    function sharedEnd(start){bufferEnd=bufferWindow(start,sentences.length,bufferEnd,bufferConfig.bufferMax,bufferConfig.batchMax);return bufferEnd;}
    const cacheLimit=()=>bufferConfig.audioMB*1048576;
    const bufferCapacity=start=>Math.min(bufferConfig.bufferMax,Math.max(0,sentences.length-start));
    // Coverage is video time, including only silence within a known source range.
    function continuousReadySeconds(cues,position,knownEnd,ready,maxCues=600){
        const end=Math.max(position,Number(knownEnd)||position);let count=0;
        for(const cue of cues){if(cue.end<=position)continue;if(cue.start>=end)break;if(count++>=maxCues||!ready(cue))return Math.max(0,Math.min(end,cue.start)-position);}
        return Math.max(0,end-position);
    }
    function readyAheadSnapshot(){
        const position=Number(video?.currentTime)||0,useTranslation=translationNeeded(),p=ttsPrimary();
        if(!verified&&subtitleSourceMode==='asr'){
            const asr=asrBufferSnapshot();
            if(asr.cues===0&&asr.ahead>0){
                const mode=!enabled?'text':p?.type==='speech'?'speech':ttsIsAudio(p)?'audio':'unknown';
                const silence=Math.min(asr.ahead,Number.isFinite(video?.duration)?Math.max(0,video.duration-position):Infinity);
                return {source:silence,translation:silence,audio:mode==='audio'?silence:null,playable:mode==='unknown'?0:silence,mode};
            }
        }
        if(!verified||verified.key!==videoKey())return {source:0,translation:0,audio:null,playable:0,mode:'unknown'};
        const asr=subtitleSourceMode==='asr'?asrBufferSnapshot():null,sourceEnd=asr?position+asr.ahead:Math.max(position,...sentences.slice(-1).map(c=>c.end));
        const knownEnd=Number.isFinite(video?.duration)?Math.min(sourceEnd,video.duration):sourceEnd;
        const textReady=c=>!useTranslation||!!getSpeechText(c),translation=continuousReadySeconds(sentences,position,knownEnd,textReady,bufferConfig.bufferMax);
        const audio=enabled&&ttsIsAudio(p)?continuousReadySeconds(sentences,position,knownEnd,c=>{const text=getSpeechText(c);return textReady(c)&&!!text&&!!cachedAudioForCue(c,text);},bufferConfig.bufferMax):null;
        const mode=!enabled?'text':p?.type==='speech'?'speech':ttsIsAudio(p)?'audio':'unknown';
        return {source:Math.max(0,knownEnd-position),translation,audio,playable:mode==='audio'?audio:mode==='unknown'?0:translation,mode};
    }

    const spokenKeys=new Set();
    let measuredAhead=0, readyCount=0, missingCount=0, bufferCues=0, ramHits=0, apiTranslated=0;
    let translationCacheRevision=0;
    function remember(k,v){translationCacheRevision++;translations.set(k,v);if(translations.size>10000)translations.delete(translations.keys().next().value);}
    let translationEpoch=0, translationError='',translationActualProvider='',translationRetryUntil=0;
    function invalidateTranslation(){translationEpoch++;bufferEnd=-1;retryCues.clear();translationRetryUntil=0;translationActualProvider='';keyMemo=new WeakMap();nextTranslation=nextAudio=nextMetrics=0;cancelAudioJobs();readyCount=missingCount=bufferCues=measuredAhead=0;for(const r of new Set(pending.values()))r.abort();pending.clear();translationError='';}
    const contextDefaults={auto:true,prev:5,next:3,style:'auto',};
    let contextConfig=structuredClone(contextDefaults);
    try{const saved=JSON.parse(localStorage.getItem('bili-ai-context-v042')||localStorage.getItem('bili-ai-context')||'null');if(saved)for(const k of Object.keys(contextDefaults))if(k in saved)contextConfig[k]=saved[k];if(!localStorage.getItem('bili-ai-context-v042'))Object.assign(contextConfig,{prev:5,next:3});}catch{}
    let batchRequests=0,singleRequests=0;
    function minRate(){return clamp(Number($('minRate').value)||.9,.5,2);}
    function maxRate(){return clamp(Number($('rate').value)||1.5,minRate(),2);}
    const promptDefaults={single:'Translate only target dialogue into natural Vietnamese. Use preferred terms and context.',batch:'Translate each TARGET line into concise, natural Vietnamese for dubbing. Preserve meaning, names, numbers, negation and preferred terminology. Use context only as reference.'};
    let prompts={...promptDefaults};try{const saved=JSON.parse(localStorage.getItem('bili-ai-prompts')||'{}');for(const k of Object.keys(promptDefaults))if(typeof saved[k]==='string')prompts[k]=saved[k];localStorage.setItem('bili-ai-prompts',JSON.stringify(prompts));}catch{}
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
        const m=data.metadata||{};return ['STYLE: '+data.style+' — '+(styleHints[data.style]||styleHints.auto).replace(/Vietnamese/g,languageName(targetLanguage(),'en')),'TITLE: '+(m.title||''),'TAGS: '+(m.tags||[]).join(', '),'DESCRIPTION: '+(m.description||''),'PREVIOUS CONTEXT (reference only):',...(data.previous||[]),'PREVIOUS TRANSLATIONS (reference only):',...(data.previousTranslated||[]).map(x=>x.source+' => '+x.target),'NEXT CONTEXT (reference only):',...(data.next||[])].join('\n');
    }
    function contextData(group){
        const cfg=contextConfig,i=group[0].contextIndex,j=group[group.length-1].contextIndex;
        const before=sentences.slice(Math.max(0,i-cfg.prev),i);
        const previous=before.map(x=>x.text), next=sentences.slice(j+1,j+1+cfg.next).map(x=>x.text);
        const metadata=cfg.auto?{title:mediaInfo?.title||'',tags:mediaInfo?.tags||[],description:(mediaInfo?.description||'').slice(0,600)}:{};
        return {metadata,previous,next,style:cfg.style};
    }
    let keyMemo=new WeakMap();
    function translationKey(c){
        const hit=keyMemo.get(c);if(hit!==undefined)return hit;
        const selected=provider('primaryProvider'),p=customFor(selected);
        const key=JSON.stringify([selected,p?.revision,p?.model,mediaInfo?.key,typeof selectedTrackId==="string"?selectedTrackId:null,sourceLanguage(),targetLanguage(),c.contextIndex,c.start,c.end,c.text,usesChat(selected)?[contextData([c]),prompts.single,prompts.batch]:null]);
        keyMemo.set(c,key);return key;
    }
    function translatedContext(c){return sentences.slice(Math.max(0,c.contextIndex-3),c.contextIndex).map(x=>({source:x.text,target:translations.get(translationKey(x))})).filter(x=>x.target);}
    function applyContext(){
        contextConfig={auto:$('contextAuto').checked,prev:Number($('contextPrev').value),next:Number($('contextNext').value),style:$('contextStyle').value};
        invalidateTranslation();stop();reposition();retryTranslation();retryAudio();try{localStorage.setItem('bili-ai-context-v042',JSON.stringify(contextConfig));}catch{}$('contextStatus').textContent='Đã lưu context';
    }
    const retryCues=new Map();
    function translationHealth(id){return typeof serviceHealthStatus==='function'?serviceHealthStatus(customFor(id)):{available:true,retryAt:Date.now(),label:'Sẵn sàng'};}
    function translationProviderStatus(){
        if(!translationNeeded())return translationIdleLabel();
        const id=provider('primaryProvider'),p=customFor(id),health=translationHealth(id);
        return (p?'Dịch vụ: '+p.name:'Chưa chọn dịch vụ dịch')+(p&&!health.available?' · '+health.label:'')+(translationError?' · '+translationError:'');
    }
    function retryTranslation(){
        const p=customFor(provider('primaryProvider'));
        if(p&&typeof resetServiceHealth==='function')resetServiceHealth(p);
        if(typeof serviceProblemClear==='function')serviceProblemClear('translation',p);
        for(const [key,failure] of retryCues)if(!failure.providerId||failure.providerId===p?.id)retryCues.delete(key);translationRetryUntil=0;translationError='';nextTranslation=nextAudio=0;wake();
    }
    function activeTranslationPrompt(template){const target=languageName(targetLanguage(),'en'),source=sourceLanguage()==='und'?'auto-detect the source language':languageName(sourceLanguage(),'en');return template.replace(/\{\{targetLanguage\}\}/g,target).replace(/\{\{sourceLanguage\}\}/g,source).replace(/\bVietnamese\b/gi,target)+'\nTranslate from '+source+' into '+target+' ('+targetLanguage()+'). Output in that target language.';}
    function requestProvider(p,input,callback,options={}){
        const custom=customFor(p);if(!custom){callback('Model dịch đã bị xóa hoặc chưa được chọn',null,'',{provider:p,code:'CONFIG_ERROR',retryable:false});return {abort(){}};}
        return requestCustomChat(custom,input,callback,options);
    }
    function providerBatch(p,group,prompt,callback){
        const index=usesChat(p),input=index?prompt:group.map(c=>'['+c.contextIndex+'] '+c.text.replace(/\s+/g,' ')).join('\n');let parsed=false,values=[];
        const validate=(text,d)=>{d.contextSent=index&&!!prompt?.includes('PREVIOUS CONTEXT (reference only):');values=index&&group.length===1?[cleanTranslation(text)]:parseBatch(text,group,d);parsed=true;if(!values.some(Boolean))throw Object.assign(Error('Phản hồi dịch không có câu hoặc ID hợp lệ'),{code:'RESPONSE_SCHEMA',retryable:false});};
        return requestProvider(p,input,(err,text,raw,d)=>{if(!err&&!parsed)try{validate(text,d);}catch(e){err=e.message;Object.assign(d,{code:e.code,retryable:e.retryable});}callback(err,values,raw,d);},{validate});
    }
    function translate(c,size=1){
        if(!c||!verified||verified.key!==videoKey()||sameLanguage()||new Set(pending.values()).size>=bufferConfig.translationParallel)return;
        const now=Date.now();if(now<translationRetryUntil)return;
        const eligible=x=>{const k=translationKey(x);return !translations.has(k)&&!pending.has(k)&&(retryCues.get(k)?.until||0)<=now;};if(!eligible(c))return;
        const group=sentences.slice(c.contextIndex,Math.max(c.contextIndex+1,sharedEnd(cueStart(video.currentTime)))).filter(eligible).slice(0,Math.min(size,bufferConfig.batchMax));if(!group.length)return;
        const id=provider('primaryProvider'),p=customFor(id),health=translationHealth(id);
        if(!p||p.type==='stv'&&!allowStv()){
            translationError=!p?'Chưa có model dịch. Chọn model trong Dịch vụ và model.':'Model đã chọn chỉ hỗ trợ Trung → Việt. Hãy đổi model.';
            const error=Object.assign(Error(translationError),{code:'CONFIG_ERROR',retryable:false});
            for(const x of group)retryCues.set(translationKey(x),{count:0,until:Infinity,providerId:id});
            if(typeof serviceProblem==='function')serviceProblem('translation',p,error);return;
        }
        if(!health.available){translationRetryUntil=health.retryAt;return;}
        const epoch=translationEpoch,route=videoKey(),keys=group.map(translationKey),job={abort:null};keys.forEach(k=>pending.set(k,job));
        const valid=()=>epoch===translationEpoch&&route===videoKey()&&verified?.key===route;let handle=null,closed=false;
        job.abort=()=>{closed=true;handle?.abort();};
        const multi=group.length>1,modelPrompts=p.prompts||{};
        const prompt=usesChat(id)?(multi?activeTranslationPrompt(modelPrompts.batch||prompts.batch)+'\nReturn one [id] translation per line. No commentary.':activeTranslationPrompt(modelPrompts.single||prompts.single)+'\nReturn only translated dialogue.')+'\n'+plainContext({...contextData(group),previousTranslated:translatedContext(group[0])})+'\nTARGET:\n'+(multi?group.map(x=>'['+x.contextIndex+'] '+x.text).join('\n'):group[0].text):null;
        if(multi)batchRequests++;else singleRequests++;
        handle=providerBatch(id,group,prompt,(err,values,raw,diagnostics={})=>{
            if(closed||!valid())return;closed=true;
            group.forEach((x,j)=>{const v=values[j],k=keys[j];if(v&&!translations.has(k)){remember(k,v);apiTranslated++;translationActualProvider=id;retryCues.delete(k);}});
            const missing=keys.filter(k=>!translations.has(k));
            let error=err?Object.assign(Error(String(err)),diagnostics):missing.length?Object.assign(Error('Phản hồi thiếu '+missing.length+'/'+group.length+' câu; hãy thử lại các câu còn thiếu'),{code:'RESPONSE_SCHEMA',retryable:false}):null;
            if(error){
                const kind=typeof serviceErrorKind==='function'?serviceErrorKind(error,p):error.name==='AbortError'?'abort':error.code==='SERVICE_COOLDOWN'?'cooldown':error.retryable===false?'permanent':'transient';
                const currentHealth=translationHealth(id);
                if(kind!=='abort'){
                    translationError=serviceRedact(error.message,p);
                    for(const k of missing){const prior=retryCues.get(k),count=(prior?.count||0)+(error.code==='SERVICE_COOLDOWN'?0:1);
                        const until=kind==='permanent'||kind==='cooldown'&&error.blocked||count>=3?Infinity:Math.max(Date.now()+1000,(Number(error.retryAt)||0),Number.isFinite(error.retryAfterMs)?Date.now()+error.retryAfterMs:0,!currentHealth.available?currentHealth.retryAt:0,kind==='cooldown'?0:Date.now()+Math.min(30000,2000*2**Math.max(0,count-1)));
                        retryCues.set(k,{count,until,providerId:id});
                    }
                    if(!currentHealth.available)translationRetryUntil=currentHealth.retryAt;
                    if(typeof serviceProblem==='function')serviceProblem('translation',p,missing.some(k=>(retryCues.get(k)?.count||0)>=3)?Object.assign(Error(translationError+' · Đã thử 3 lần'),error,{exhausted:true,retryable:false,code:'RETRY_EXHAUSTED'}):error);
                    if((kind==='cooldown'||typeof serviceProblem!=='function')&&typeof traceEvent==='function')traceEvent({kind:'translation',level:kind==='cooldown'?'info':'error',message:translationError,provider:p});
                }
            }else{
                translationRetryUntil=0;
                if(![...retryCues.values()].some(f=>f.providerId===id&&f.count>0)){translationError='';if(typeof serviceProblemClear==='function')serviceProblemClear('translation',p);}
                if(typeof traceEvent==='function')traceEvent({kind:'translation',level:'info',message:'Đã dịch '+group.length+' câu',provider:p});
            }
            keys.forEach(k=>{if(pending.get(k)===job)pending.delete(k);});nextAudio=nextTranslation=0;wake();
        });
    }

    // One text policy for speech, cached audio and captions. No network or cache writes.
    function getTranslatedText(c){return c&&translationNeeded()?translations.get(translationKey(c)):null;}
    function getSpeechText(c){return c?(translationNeeded()?translations.get(translationKey(c)):c.text):null;}

    function cueStart(t){const i=sentences.findIndex(c=>c.end>t);return i<0?sentences.length:i;}
    function prefetch(t){
        if(!translationNeeded()){bufferCues=readyCount=missingCount=0;return;}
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

    // Models are supplied by the shared Service registry; old IDs survive migration.
    let ttsPreferences={};try{ttsPreferences=JSON.parse(localStorage.getItem('wv-tts-preferences')||'{}')||{};}catch{}
    const ttsPreferenceKey=(id,lang=voiceLanguage())=>JSON.stringify([id,lang]);
    const ttsPreference=(id,lang=voiceLanguage())=>ttsPreferences[ttsPreferenceKey(id,lang)]||{};
    function setTtsPreference(id,patch){const key=ttsPreferenceKey(id);ttsPreferences[key]={...ttsPreferences[key],...patch};try{localStorage.setItem('wv-tts-preferences',JSON.stringify(ttsPreferences));}catch{}}
    function ttsLanguageMatch(value,lang){const code=String(value||'').replace(/_/g,'-').toLowerCase(),wanted=String(lang).toLowerCase();return code===wanted||code.startsWith(wanted+'-')||(wanted==='zh-hant'&&/^zh-(tw|hk|mo)/.test(code));}
    function ttsVoiceId(p){return p?.type==='speech'&&p.voice==='default'?'':p?.voice||(p?.type==='edge'?$('edgeVoice').value:p?.type==='speech'?$('voices').value:'');}
    const speechWorkingVoices=new Map();
    const speechLocale=lang=>({vi:'vi-VN',zh:'zh-CN',en:'en-US'}[lang]||lang);
    function ttsSystemVoice(p){const available=Array.from(synth?.getVoices?.()||voices);const saved=!p?.voice?speechWorkingVoices.get(voiceLanguage()):undefined;return available.find(v=>v.voiceURI===saved)||available.find(v=>v.voiceURI===ttsVoiceId(p));}
    const edgeVoiceCatalog={vi:['vi-VN-HoaiMyNeural','vi-VN-NamMinhNeural'],en:['en-US-JennyNeural','en-US-GuyNeural'],zh:['zh-CN-XiaoxiaoNeural','zh-CN-YunxiNeural'],'zh-Hant':['zh-TW-HsiaoChenNeural','zh-TW-YunJheNeural'],ja:['ja-JP-NanamiNeural','ja-JP-KeitaNeural'],ko:['ko-KR-SunHiNeural','ko-KR-InJoonNeural'],th:['th-TH-PremwadeeNeural','th-TH-NiwatNeural'],id:['id-ID-GadisNeural','id-ID-ArdiNeural'],fr:['fr-FR-DeniseNeural','fr-FR-HenriNeural'],de:['de-DE-KatjaNeural','de-DE-ConradNeural'],es:['es-ES-ElviraNeural','es-ES-AlvaroNeural'],pt:['pt-BR-FranciscaNeural','pt-BR-AntonioNeural'],ru:['ru-RU-SvetlanaNeural','ru-RU-DmitryNeural'],ar:['ar-SA-ZariyahNeural','ar-SA-HamedNeural'],hi:['hi-IN-SwaraNeural','hi-IN-MadhurNeural'],it:['it-IT-ElsaNeural','it-IT-DiegoNeural'],tr:['tr-TR-EmelNeural','tr-TR-AhmetNeural']};
    function voiceLanguage(){const lang=$('translate').checked?targetLanguage():sourceLanguage();return lang==='und'?(normalizeLanguage(navigator.language)==='und'?'en':normalizeLanguage(navigator.language)):lang;}
    function ttsVoiceLabel(p){
        if(!p)return 'Chưa chọn giọng';
        if(!p.voice)return 'Tự động';
        if(p.voice==='default')return 'Mặc định hệ thống';
        if(p.type==='speech')return ttsSystemVoice(p)?.name||p.voice;
        if(p.type==='edge')return p.voice.replace(/Neural$/,'').split('-').pop();
        return p.voice;
    }

    function ttsEffectiveProvider(p){
        if(!p||p.kind!=='tts')return null;
        const lang=voiceLanguage(),pref=ttsPreference(p.id,lang);let voice=p.voice||'';
        if(p.type==='edge'&&!edgeVoiceCatalog[lang]?.includes(voice))voice=edgeVoiceCatalog[lang]?.includes($('edgeVoice').value)?$('edgeVoice').value:edgeVoiceCatalog[lang]?.[0]||'';
        if(p.type==='speech'&&voice!=='default'){const match=Array.from(synth?.getVoices?.()||voices).find(v=>v.voiceURI===voice&&ttsLanguageMatch(v.lang,lang));if(!match)voice=$('voices').value||'default';}
        if(p.type==='android'&&voice!=='default'&&/^[a-z]{2,3}[-_]/i.test(voice)&&!ttsLanguageMatch(voice,lang))voice='';
        if(Object.prototype.hasOwnProperty.call(pref,'voice'))voice=pref.voice;
        if(p.type==='edge'&&!voice)voice=edgeVoiceCatalog[lang]?.[0]||'';
        if(p.type==='speech'&&!voice)voice='default';
        if(p.type==='gemini'&&/^gemini-3\.8-flash(?:-lite)?-tts$/.test(String(p.model||'').replace(/^models\//,''))&&!voice)voice='Kore';
        return {...p,voice,prompts:{...p.prompts,...(typeof pref.style==='string'?{tts:pref.style}:{})}};
    }
    const ttsProvider=id=>ttsEffectiveProvider(serviceProviderFor(id));
    const ttsPrimary=()=>ttsProvider($?.('engine')?.value);
    const ttsIsAudio=p=>!!p&&p.type!=='speech';
    const currentTts=()=>{const p=ttsPrimary();return p&&!['speech','edge'].includes(p.type)?p:null;};
    async function ttsProviderAudio(p,text,signal){
        if(p.type!=='edge')return customTtsAudio(p,text,signal);
        return executeEdgeTts(p,text,signal);
    }
    function customTtsAudio(p,text,signal){return requestServiceAudio(p,text,signal);}

    async function executeEdgeTts(p,text,signal){
        const lib=typeof EdgeTTS!=='undefined'?EdgeTTS:pageWindow.EdgeTTS;if(!lib)throw Error('EdgeTTS library unavailable');
        const voice=ttsVoiceId(p);if(!voice)throw Error('Chưa có giọng Edge cho ngôn ngữ này');
        const traceId=typeof traceBegin==='function'?traceBegin({kind:'tts',name:'Edge WebSocket',provider:p,scope:'request',phase:'websocket'}):null;
        try{const result=await new lib().generate(text,voice,{rate:'0%',outputFormat:'audio-24khz-48kbitrate-mono-mp3',signal});if(signal?.aborted)throw serviceAbortError();const blob=new Blob([result.audio],{type:'audio/mpeg'});if(typeof traceEnd==='function')traceEnd(traceId,'success',{bytes:blob.size});return blob;}
        catch(error){if(typeof traceEnd==='function')traceEnd(traceId,error.name==='AbortError'?'abort':'error',{error:typeof serviceRedact==='function'?serviceRedact(error.message||String(error),p):'Lỗi Edge TTS'});throw error;}
    }

    function refreshEdgeVoices(){const lang=voiceLanguage(),sel=$('edgeVoice'),list=edgeVoiceCatalog[lang]||[];if(sel.dataset.language===lang)return;let saved;try{saved=localStorage.getItem('wv-edge-voice-'+lang)||(lang==='vi'?localStorage.getItem('bili-ai-edgeVoice'):null);}catch{}sel.replaceChildren(...list.map(v=>new Option(v.replace(/Neural$/,'').split('-').pop()+' · '+languageName(lang),v)));sel.dataset.language=lang;sel.value=list.includes(saved)?saved:list[0]||'';}
    function refreshTtsVoiceUI(){refreshEdgeVoices();const p=ttsPrimary();$('edgeVoice').hidden=!(p?.type==='edge'&&!p.voice);$('voices').hidden=!(p?.type==='speech'&&!p.voice);const voice=$('customTtsVoice');if(voice){voice.hidden=!p?.voice;voice.textContent=p?.voice?'Giọng: '+p.voice:'';}if(p)$('voiceStatus').textContent=ttsVoiceLabel(p);else $('voiceStatus').textContent='Chưa chọn model TTS';refreshTtsSettings?.();}
    function ttsTestText(){return ({vi:'Xin chào, đây là giọng đọc thử.',en:'Hello, this is a voice test.',zh:'你好，这是语音测试。','zh-Hant':'你好，這是語音測試。',ja:'こんにちは、音声テストです。',ko:'안녕하세요. 음성 테스트입니다.',fr:'Bonjour, ceci est un test vocal.',de:'Hallo, dies ist ein Sprachtest.',es:'Hola, esta es una prueba de voz.',th:'สวัสดี นี่คือการทดสอบเสียง',id:'Halo, ini tes suara.',pt:'Olá, este é um teste de voz.',ru:'Здравствуйте, это проверка голоса.',ar:'مرحبا، هذا اختبار صوتي.',hi:'नमस्ते, यह आवाज़ का परीक्षण है。',it:'Ciao, questa è una prova vocale.',tr:'Merhaba, bu bir ses testidir.'})[voiceLanguage()]||'123.';}
    let refreshTtsSettings=null;
    function previewStatus(text){for(const id of ['voiceStatus','ttsTestStatus']){const node=$?.(id);if(node)node.textContent=text;}}
    function speechEngineLabel(){return $('engine').value==='speech'?'Web Speech':'System TTS (Web Speech)';}
    function loadVoices() {
        const lang=voiceLanguage(), select=$('voices');
        let old=null;try{old=localStorage.getItem('bili-ai-voice-'+lang);}catch{}
        voices=Array.from(synth?.getVoices?.()||[]);
        const matches=v=>normalizeLanguage(v.lang)===lang||(lang==='zh'&&v.lang.toLowerCase().startsWith('zh-cn'));
        voices.sort((a,b)=>Number(matches(b))-Number(matches(a))||Number(b.localService)-Number(a.localService));
        select.replaceChildren(new Option('Mặc định hệ thống ('+lang+')',''));
        voices.filter(matches).forEach(v=>select.add(new Option(v.name.replace(/^Microsoft\s+/i,'').replace(/\s+Online\s*\(Natural\)/i,'').replace(/\s+-\s+.*$/,'')+' ('+v.lang+')'+(v.localService?' · Local':''),v.voiceURI)));
        select.value=old!==null&&[...select.options].some(o=>o.value===old)?old:(voices.find(v=>matches(v)&&v.localService)?.voiceURI||voices.find(matches)?.voiceURI||'');
        select.disabled=!systemSpeechAvailable();
        $('voiceStatus').textContent=systemSpeechAvailable()?voices.length+' voices · '+voices.filter(matches).length+' ('+lang+')':'Trình duyệt không hỗ trợ Web Speech';
        if(systemSpeechAvailable()&&!voices.length)$('voiceStatus').textContent='Danh sách giọng trống; thử giọng mặc định '+lang;
        refreshTtsVoiceUI();
    }
    function installCustomTtsEditor(voiceTest){
        const engine=$('engine'),make=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node;};
        const voice=make('small');voice.id='customTtsVoice';engine.after(voice);
        const statusLine=make('small');statusLine.id='ttsTestStatus';statusLine.setAttribute('role','status');statusLine.setAttribute('aria-live','polite');voiceTest.after(statusLine);
        let testCtrl=null,testAudio=null,testUrl=null;
        function stopTest(){stopSystemVoicePreview();testCtrl?.abort();testCtrl=null;if(testAudio){testAudio.onended=testAudio.onerror=null;testAudio.pause();testAudio.removeAttribute('src');testAudio.load();testAudio=null;}if(testUrl){URL.revokeObjectURL(testUrl);testUrl=null;}voiceTest.disabled=false;if(typeof stopButton!=='undefined')stopButton.hidden=true;}
        voicePreviewStopper=stopTest;
        const stopButton=make('button','Dừng nghe thử');voiceTest.after(stopButton);stopButton.hidden=true;stopButton.onclick=stopTest;
        function options(initial=false){let selected=engine.value;
            if(initial)try{selected=localStorage.getItem('bili-ai-engine')||selected;}catch{}
            if(selected==='speech')selected='system';
            const models=serviceProviders('tts');engine.replaceChildren(new Option('Chưa chọn',''),...models.map(p=>new Option(p.displayName||p.modelName||p.name,p.id)));
            engine.value=models.some(p=>p.id===selected)?selected:'';
        }
        function persist(){try{localStorage.setItem('bili-ai-engine',engine.value);}catch{}}
        function routingChanged(){stopTest();options();persist();cancelAudioJobs();stop();reposition();loadVoices();retryAudio();wake();}
        voiceTest.textContent='Nghe thử';
        async function previewModel(provider){
            stopTest();$('wvServiceManager')?.stopTests?.();
            if(!provider){statusLine.textContent='Chưa chọn model TTS';return;}let name=ttsVoiceLabel(provider);try{prepareTtsPreview();}catch(e){statusLine.textContent=e.message;return;}stopButton.hidden=false;if(provider.type==='speech'){startSystemVoicePreview(provider,ttsTestText(),message=>{statusLine.textContent=name+' · '+message;if(!message.startsWith('Đang'))stopButton.hidden=true;},voiceLanguage(),true,true);return;}
            const ctrl=new AbortController();testCtrl=ctrl;voiceTest.disabled=true;
            try{statusLine.textContent=name+' · Đang tạo audio…';const blob=await ttsProviderAudio(provider,ttsTestText(),ctrl.signal);
                if(ctrl.signal.aborted||testCtrl!==ctrl)return;testUrl=URL.createObjectURL(blob);const audio=new Audio(testUrl);testAudio=audio;audio.volume=ttsVolume;audio.playbackRate=typeof preferredSpeechRate==='function'?preferredSpeechRate():1;
                audio.onended=()=>{if(testCtrl!==ctrl||testAudio!==audio||ctrl.signal.aborted)return;statusLine.textContent=name+' · Nghe thử hoàn tất';stopTest();};audio.onerror=()=>{if(testCtrl!==ctrl||testAudio!==audio||ctrl.signal.aborted)return;statusLine.textContent='Không phát được audio; kiểm tra định dạng hoặc parser';stopTest();};
                await audio.play();if(!ctrl.signal.aborted&&testCtrl===ctrl&&testAudio===audio)statusLine.textContent=name+' · Đang đọc thử';
            }catch(e){if(!ctrl.signal.aborted&&testCtrl===ctrl){statusLine.textContent=serviceRedact(e.message,provider);stopTest();}}
            finally{if(testCtrl===ctrl)voiceTest.disabled=false;}
        }
        voiceTest.onclick=()=>previewModel(ttsPrimary());
        engine.addEventListener('change',routingChanged);$('ttsToggle').addEventListener('click',stopTest);
        for(const id of ['voices','edgeVoice','sourceLanguage','targetLanguage'])$(id)?.addEventListener('change',stopTest);
        root.addEventListener('wv-ui-change',event=>{if(!event.detail?.open||event.detail.page!=='engine')stopTest();});
        document.addEventListener('freeze',stopTest);
        onServiceRegistryChange(change=>{
            const before=engine.value;options();persist();
            if(!change||change.changed.has(before)||before!==engine.value){routingChanged();return;}
            refreshTtsVoiceUI();
        });
        const catalogs=new Map(),pendingCatalogs=new Map();
        const languageNote=make('small');engine.before(languageNote);
        const geminiVoices='Zephyr Puck Charon Kore Fenrir Leda Orus Aoede Callirrhoe Autonoe Enceladus Iapetus Umbriel Algieba Despina Erinome Algenib Rasalgethi Laomedeia Achernar Alnilam Schedar Gacrux Pulcherrima Achird Zubenelgenubi Vindemiatrix Sadachbia Sadaltager Sulafat'.split(' ');
        const controls=[{select:engine,button:voiceTest,get:ttsPrimary}].map(item=>{
            const box=make('div');box.className='wvTtsModelSettings';const caption=make('small','Giọng đọc'),choice=make('select');choice.setAttribute('aria-label','Giọng đọc');const reload=make('button','Làm mới giọng Android');reload.type='button';const note=make('small'),styleLabel=make('small','Phong cách đọc'),style=make('textarea');style.rows=2;style.placeholder='Mặc định hoặc hướng dẫn cách đọc';const customVoice=make('input');customVoice.type='text';customVoice.placeholder='Voice ID từ AI Studio (tùy chọn)';customVoice.setAttribute('aria-label','Voice ID Gemini');customVoice.autocomplete='off';box.append(caption,choice,customVoice,reload,note,styleLabel,style);item.select.after(box);box.after(item.button);
            return {...item,box,caption,choice,customVoice,reload,note,styleLabel,style,signature:''};
        });
        function catalogKey(p){return p.serviceId+':'+p.revision.split(':')[0];}
        function loadCatalog(p,force=false){
            const key=catalogKey(p);if(pendingCatalogs.has(key)||!force&&catalogs.has(key))return;
            const controller=new AbortController();pendingCatalogs.set(key,controller);
            androidBridgeVoices(p,controller.signal).then(list=>{catalogs.set(key,{list});}).catch(e=>{catalogs.set(key,{list:[],error:serviceRedact(e.message,p)});}).finally(()=>{pendingCatalogs.delete(key);refreshTtsSettings?.();});
        }
        function updateSettings(){const lang=voiceLanguage();languageNote.textContent='Ngôn ngữ đọc: '+languageName(lang);
            for(const c of controls){const p=c.get();c.box.hidden=c.button.hidden=!p;if(!p)continue;c.button.textContent='Nghe thử '+ttsVoiceLabel(p);
                const gemini=isGemini38Tts(p),native=['edge','speech','android'].includes(p.type),customStyle=['openai','gemini','http'].includes(p.type);
                c.caption.hidden=c.choice.hidden=!native&&!gemini;c.customVoice.hidden=!gemini;c.reload.hidden=p.type!=='android';c.styleLabel.hidden=c.style.hidden=!customStyle;
                let list=[],note='';
                if(p.type==='edge')list=(edgeVoiceCatalog[lang]||[]).map(v=>[v,v.replace(/Neural$/,'').split('-').pop()]);
                if(p.type==='speech')list=Array.from(synth?.getVoices?.()||voices).filter(v=>ttsLanguageMatch(v.lang,lang)).map(v=>[v.voiceURI,v.name+(v.localService?' · Local':' · Online')]);
                if(p.type==='android'){const key=catalogKey(p),record=catalogs.get(key);list=(record?.list||[]).filter(v=>ttsLanguageMatch(v.lang,lang)).map(v=>[v.id,v.id+(v.network?' · Online':' · Local')]);if(pendingCatalogs.has(key))note='Đang tải giọng…';else if(record?.error)note=record.error;else if(!record)note='Chưa tải danh sách giọng';}
                if(gemini){list=geminiVoices.map(v=>[v,v]);if(p.voice&&!geminiVoices.includes(p.voice))list.unshift([p.voice,p.voice+' (Voice ID)']);const sig=JSON.stringify([p.id,lang,list,p.voice]);if(c.signature!==sig){c.signature=sig;c.choice.replaceChildren(...list.map(([v,n])=>new Option(n,v)));c.choice.value=p.voice||'Kore';}if(root.activeElement!==c.customVoice)c.customVoice.value=geminiVoices.includes(p.voice)?'':p.voice||'';note='Giọng có sẵn hoặc Voice ID từ Google AI Studio';}
                if(native&&!list.length&&!note)note='Không có giọng cụ thể cho ngôn ngữ này';
                if(native){const opts=[['','Tự động theo ngôn ngữ'],...(p.type==='edge'?[]:[['default','Mặc định hệ thống']]),...list];if(p.voice&&!opts.some(o=>o[0]===p.voice)&&!catalogs.get(p.type==='android'?catalogKey(p):'')?.list?.length)opts.push([p.voice,p.voice+' (đã lưu)']);const sig=JSON.stringify([p.id,lang,opts,p.voice]);if(c.signature!==sig){c.signature=sig;c.choice.replaceChildren(...opts.map(([v,n])=>new Option(n,v)));c.choice.value=opts.some(o=>o[0]===p.voice)?p.voice:'';}}
                c.note.textContent=note;c.note.hidden=!note;if(root.activeElement!==c.style)c.style.value=p.prompts?.tts||'';
            }
        }
        refreshTtsSettings=updateSettings;
        function applyPreference(p,patch){stopTest();setTtsPreference(p.id,patch);cancelAudioJobs();stop();reposition();retryAudio();updateSettings();wake();}
        for(const c of controls){c.customVoice.onchange=()=>{const p=c.get();if(isGemini38Tts(p))applyPreference(p,{voice:c.customVoice.value.trim()||'Kore'});};c.choice.onchange=()=>{const p=c.get();if(p)applyPreference(p,{voice:c.choice.value});};c.style.onchange=()=>{const p=c.get();if(p)applyPreference(p,{style:c.style.value});};c.reload.onclick=()=>{const p=c.get();if(p?.type==='android'){loadCatalog(p,true);updateSettings();}};c.select.addEventListener('change',()=>{updateSettings();const p=c.get();if(p?.type==='android')loadCatalog(p);});}
        root.addEventListener('wv-ui-change',e=>{if(e.detail?.open&&e.detail.page==='engine'){for(const c of controls){const p=c.get();if(p?.type==='android')loadCatalog(p);}updateSettings();}});
        window.addEventListener('pagehide',stopTest);options(true);refreshTtsVoiceUI();
    }

    const SYNC_MAX_GAP=2;
    let syncTimeline=null;
    const syncOffsetSeconds=()=>syncControl('syncOffset',0,-2000,2000)/1000;
    function syncEnsureTimeline(){
        const key=verified?.key||mediaInfo?.key||'';
        if(!syncTimeline||syncTimeline.video!==video||syncTimeline.cues!==sentences||syncTimeline.key!==key)syncTimeline={video,cues:sentences,key,time:video?.currentTime||0,consumed:0,seek:null,fresh:true};
        return syncTimeline;
    }
    function syncObserveTimeline(t){
        const timeline=syncEnsureTimeline();
        // timeupdate may arrive during a seek, after currentTime has already
        // changed. Keep the last ordinary sample as the direction anchor.
        if(video?.seeking||timeline.seek)return;
        timeline.time=t;timeline.consumed=Math.max(timeline.consumed,cursor);timeline.fresh=false;
    }
    function syncStartSeek(){
        const timeline=syncEnsureTimeline();
        if(!timeline.seek)timeline.seek={from:timeline.time,consumed:Math.max(timeline.consumed,cursor)};
    }
    function syncRepositionCursor(candidate){
        const timeline=syncEnsureTimeline(),t=video?.currentTime||0,seek=timeline.seek;
        const backwards=!!seek&&t<seek.from-.05;
        const consumed=seek?seek.consumed:Math.max(timeline.consumed,timeline.fresh?0:cursor);
        const position=backwards?candidate:Math.max(candidate,consumed);
        timeline.consumed=position;timeline.fresh=false;if(!seek)timeline.time=t;
        return position;
    }
    function syncEndSeek(){const timeline=syncEnsureTimeline();timeline.time=video?.currentTime||0;timeline.consumed=cursor;timeline.seek=null;}
    function syncCueIndex(c){return Number.isInteger(c.contextIndex)&&sentences[c.contextIndex]===c?c.contextIndex:sentences.indexOf(c);}
    function syncCueWindow(c,index=syncCueIndex(c)){
        const offset=syncOffsetSeconds(),start=Math.max(0,c.start+offset),end=Math.max(start+.05,c.end+offset);
        const next=index>=0?sentences[index+1]:null,nextStart=next?Math.max(0,next.start+offset):Infinity;
        const mediaEnd=Number.isFinite(video?.duration)?video.duration:Infinity;
        // Do not run into the following cue. Overlapping source cues have only
        // the time up to the next cue; the scheduler resolves expired ones.
        const deadline=Math.max(start+.05,Math.min(end+SYNC_MAX_GAP,nextStart,mediaEnd));
        return {start,end,deadline};
    }

    let speedHold=null, preferredRate=null;
    let syncRateTick=0;
    const syncRateWrites=new WeakMap();
    const preferredSpeechRate=()=>syncControl('ttsPreferredRate',1,.5,2);
    const videoFloor=()=>syncControl('videoFloor',80,50,100)/100;
    const baseVideoRate=()=>speedHold?.video===video?speedHold.base:(video?.playbackRate||1);
    function syncWriteVideoRate(v,value){if(!v||Math.abs(v.playbackRate-value)<.002)return;syncRateWrites.set(v,value);v.playbackRate=value;}
    function applyAdaptiveVideoRate(target,now=performance.now()){
        if(!video)return;
        const base=baseVideoRate(),floor=base*videoFloor();target=clamp(target,floor,base);
        const elapsed=syncRateTick?clamp((now-syncRateTick)/1000,.016,1):.25;syncRateTick=now;
        if(Math.abs(target-video.playbackRate)<.015){
            if(speedHold&&target>=base-.015&&Math.abs(video.playbackRate-base)<.015){syncWriteVideoRate(video,base);speedHold=null;}
            return;
        }
        if(!speedHold)speedHold={video,base,applied:video.playbackRate};
        const step=.45*elapsed,rate=clamp(video.playbackRate+clamp(target-video.playbackRate,-step,step),floor,base);
        speedHold.applied=rate;syncWriteVideoRate(video,rate);
        if(Math.abs(rate-base)<.002&&target>=base-.002)speedHold=null;
    }
    function adaptVideo(c,t,duration,fixedSpeechRate=0){const plan=syncPlan(c,t,duration,fixedSpeechRate);applyAdaptiveVideoRate(plan.targetVideo);return plan;}
    function restoreVideoRate(){
        const h=speedHold;speedHold=null;syncRateTick=0;
        if(h&&Math.abs(h.video.playbackRate-h.applied)<.02)syncWriteVideoRate(h.video,h.base);
    }
    function saveVideoRate(r){preferredRate=r;try{localStorage.setItem('bili-ai-video-rate',String(r));}catch{}}
    function onUserVideoRate(r){
        if(!Number.isFinite(r)||r<=0)return;saveVideoRate(r);speedHold=null;syncRateTick=0;
        if(video)syncWriteVideoRate(video,r);renderVideoControls();wake();
    }
    function onVideoRateChange(){
        if(!video)return;
        const expected=syncRateWrites.get(video),own=expected!==undefined&&Math.abs(video.playbackRate-expected)<.005;
        // Media ratechange is asynchronous. An internal write must not wake
        // the scheduler again and turn a smooth adjustment into a busy loop.
        if(own)return;
        speedHold=null;syncRateTick=0;saveVideoRate(video.playbackRate);
        renderVideoControls();wake();
    }

    let videoVolume=null, ttsVolume=1;
    const syncVolumeWrites=new WeakMap();
    let duckState=null,duckFadeTimer=null,duckHoldTimer=null;
    function duckConfig(){return {enabled:!!$?.('duckEnabled')?.checked,level:syncControl('duckLevel',20,0,100)/100,attack:syncControl('duckAttack',100,0,3000),hold:syncControl('duckHold',300,0,5000),release:syncControl('duckRelease',250,0,5000)};}
    function syncWriteVideoVolume(v,value){if(!v)return;value=clamp(value,0,1);syncVolumeWrites.set(v,value);if(Math.abs(v.volume-value)>.0001)v.volume=value;}
    function duckCancelTimers(){clearTimeout(duckFadeTimer);clearTimeout(duckHoldTimer);duckFadeTimer=duckHoldTimer=null;}
    function duckFadeTo(factor,duration,complete){
        if(!duckState)return;clearTimeout(duckFadeTimer);duckFadeTimer=null;
        const owner=duckState,from=owner.factor,start=performance.now();
        const step=()=>{
            if(duckState!==owner)return;const progress=duration>0?clamp((performance.now()-start)/duration,0,1):1;
            owner.factor=progress>=1?factor:from+(factor-from)*progress;syncWriteVideoVolume(owner.video,owner.base*owner.factor);
            if(progress<1)duckFadeTimer=setTimeout(step,40);else{duckFadeTimer=null;complete?.();}
        };step();
    }
    function beginSpeechDucking(){
        const config=duckConfig();if(!config.enabled||!video||video.paused||buffering){restoreDucking();return;}
        duckCancelTimers();
        if(duckState?.video!==video){restoreDucking();duckState={video,base:video.volume,factor:1,speaking:true};}
        duckState.speaking=true;duckFadeTo(config.level,config.attack);
    }
    function finishSpeechDucking(){
        if(!duckState)return;duckState.speaking=false;clearTimeout(duckHoldTimer);
        const owner=duckState,config=duckConfig();
        duckHoldTimer=setTimeout(()=>{duckHoldTimer=null;if(duckState!==owner||owner.speaking)return;duckFadeTo(1,config.release,()=>{if(duckState===owner)duckState=null;});},config.hold);
    }
    function restoreDucking(){const owner=duckState;duckCancelTimers();duckState=null;if(owner)syncWriteVideoVolume(owner.video,owner.base);}
    function refreshDucking(){if(!duckConfig().enabled||!active||video?.paused||buffering){restoreDucking();return;}beginSpeechDucking();}
    function setVideoBaselineVolume(value){
        videoVolume=clamp(value,0,1);try{localStorage.setItem('bili-ai-video-volume',String(videoVolume));}catch{}
        if(video){if(duckState?.video===video){duckState.base=videoVolume;syncWriteVideoVolume(video,videoVolume*duckState.factor);}else syncWriteVideoVolume(video,videoVolume);}
        renderVolumes();
    }
    function onVideoVolumeChange(){
        if(!video)return;
        const expected=syncVolumeWrites.get(video);
        if(expected===undefined||Math.abs(video.volume-expected)>.0001)setVideoBaselineVolume(video.volume);
        else renderVolumes();
    }

    // One adaptive policy: keep speech natural, borrow a short silent gap, then
    // reduce video speed only when the speech-rate ceiling is insufficient.
    const SYNC_LOOKAHEAD=6, SYNC_RECOVERY_MS=1500;
    let syncRecovery=null,syncSpeech=null,syncRelaxUntil=0;
    try{
        for(const key of ['video','tts']){
            const raw=localStorage.getItem('bili-ai-'+key+'-volume');
            if(raw!==null&&Number.isFinite(Number(raw))){if(key==='video')videoVolume=clamp(Number(raw),0,1);else ttsVolume=clamp(Number(raw),0,1);}
        }
        const r=Number(localStorage.getItem('bili-ai-video-rate'));if(r>=.5&&r<=3)preferredRate=r;
    }catch{}
    const syncControl=(id,fallback,low,high)=>{const value=Number($?.(id)?.value);return clamp(Number.isFinite(value)?value:fallback,low,high);};
    function syncCachedDuration(c){
        const text=getSpeechText(c);
        const cached=typeof cachedAudioForCue==='function'?cachedAudioForCue(c,text)?.audio:text&&audioCache.get(audioKey(c,text));
        return cached&&Number.isFinite(cached.duration)&&cached.duration>0?cached.duration:null;
    }
    function syncPlan(c,t,remaining,fixedSpeechRate=0){
        const index=syncCueIndex(c),window=syncCueWindow(c,index),base=baseVideoRate();
        let demand=Math.max(0,remaining)/Math.max(.08,window.deadline-t),work=Math.max(0,remaining);
        for(let i=index+1;index>=0&&i<Math.min(sentences.length,index+SYNC_LOOKAHEAD);i++){
            const duration=syncCachedDuration(sentences[i]);if(duration===null)break;
            work+=duration;demand=Math.max(demand,work/Math.max(.08,syncCueWindow(sentences[i],i).deadline-t));
        }
        const speechLimit=fixedSpeechRate||maxRate(),floor=base*videoFloor();
        const targetVideo=clamp(speechLimit/Math.max(.001,demand),floor,base);
        const actualVideo=video?.playbackRate||base;
        const targetSpeech=clamp(Math.max(preferredSpeechRate(),demand*actualVideo),minRate(),maxRate());
        return {...window,targetVideo,targetSpeech,demand,base};
    }
    function syncBeginSpeech(c,t,duration,rate){
        syncRecovery=null;audioWait=0;
        syncSpeech={cue:c,startDrift:t-syncCueWindow(c).start,duration,rate,startedAt:performance.now(),pausedAt:null,pausedMs:0,rateAt:performance.now()};
    }
    function syncPauseSpeech(){if(syncSpeech&&syncSpeech.pausedAt===null)syncSpeech.pausedAt=performance.now();restoreVideoRate();restoreDucking();}
    function syncResumeSpeech(){
        if(syncRecovery)syncRecovery.startedAt=performance.now();
        if(syncSpeech&&syncSpeech.pausedAt!==null){const elapsed=performance.now()-syncSpeech.pausedAt;syncSpeech.pausedMs+=elapsed;if(utterance&&speechDeadline)speechDeadline+=elapsed;syncSpeech.pausedAt=null;}
        if(active)beginSpeechDucking();
    }
    function syncRemainingSpeech(){
        if(audioPlayer&&Number.isFinite(audioPlayer.duration))return Math.max(0,audioPlayer.duration-audioPlayer.currentTime);
        if(!syncSpeech)return 0;
        const now=syncSpeech.pausedAt??performance.now();
        return Math.max(0,syncSpeech.duration-(now-syncSpeech.startedAt-syncSpeech.pausedMs)/1000*syncSpeech.rate);
    }
    function syncUpdateActive(t){
        if(!active||!syncSpeech||!video||video.paused||buffering)return;
        const now=performance.now(),remaining=syncRemainingSpeech(),plan=adaptVideo(active,t,remaining,utterance?.rate||0);
        if(audioPlayer&&!audioPlayer.paused&&audioPlayer.readyState>=2){
            const elapsed=clamp((now-syncSpeech.rateAt)/1000,.016,1);syncSpeech.rateAt=now;
            const target=plan.targetSpeech,current=audioPlayer.playbackRate;
            if(Math.abs(target-current)>.025)audioPlayer.playbackRate=clamp(current+clamp((target-current)*(1-Math.exp(-elapsed/.35)),-.8*elapsed,.8*elapsed),minRate(),maxRate());
        }
    }
    function syncFinishSpeech(){syncSpeech=null;syncRecovery=null;audioWait=0;syncRelaxUntil=performance.now()+350;finishSpeechDucking();}
    function syncIdle(t){
        if(!video||!speedHold||performance.now()<syncRelaxUntil)return;
        const next=sentences[cursor];
        if(next&&syncCueWindow(next).start-t<.6){const duration=syncCachedDuration(next);if(duration!==null){adaptVideo(next,t,duration);return;}}
        applyAdaptiveVideoRate(baseVideoRate());
    }
    function syncAwaitCue(c,reason,t){
        const now=performance.now();
        if(syncRecovery?.cue!==c)syncRecovery={cue:c,reason,startedAt:now};else syncRecovery.reason=reason;
        audioWait=Math.max(0,now-syncRecovery.startedAt);
        return audioWait<SYNC_RECOVERY_MS&&t<syncCueWindow(c).deadline-.05;
    }
    function syncClearRecovery(){syncRecovery=null;audioWait=0;}
    function resetSyncPlayback(){syncSpeech=null;syncClearRecovery();syncRelaxUntil=0;restoreVideoRate();restoreDucking();hold=null;}
    function onSyncSettingsChange(){syncClearRecovery();nextAudio=0;syncRateTick=0;wake();}

    function renderVolumes(){
        if(!$||!$('videoVolume')||(typeof uiPageVisible==='function'&&!uiPageVisible('volume')))return;
        const v=$('videoVolume'),t=$('ttsVolume');v.disabled=!video;v.value=String(Math.round((duckState?.video===video?duckState.base:videoVolume??video?.volume??1)*100));t.value=String(Math.round(ttsVolume*100));$('videoVolumeOut').textContent=v.value+'%';$('ttsVolumeOut').textContent=t.value+'%';
    }
    function formatVideoTime(t){if(!Number.isFinite(t)||t<0)return '--:--';const n=Math.floor(t);return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');}
    function renderVideoControls(){
        if(!$||!$('videoPlay')||(typeof uiVisible==='function'&&!uiVisible()))return;
        const p=$('videoPlay'),r=$('videoRate'),t=$('videoTime'),playing=!!video&&!video.paused&&!video.ended,rate=preferredRate??baseVideoRate();p.disabled=!video;r.disabled=!video;
        if(![...r.options].some(o=>Number(o.value)===rate))r.add(new Option(rate+'x',String(rate)));r.value=String(rate);const slider=$('wvVideoSpeed'),out=$('wvVideoSpeedOut');if(slider&&root.activeElement!==slider)slider.value=String(rate);if(out)out.textContent=rate.toFixed(2)+'×';
        const label=playing?'Pause':'Play';p.title=label;p.setAttribute('aria-label',label);p.textContent=playing?'Ⅱ':'▶';const time=formatVideoTime(video?.currentTime)+' / '+formatVideoTime(video?.duration);if(t.textContent!==time)t.textContent=time;
    }

    let decodeContext=null,firstAudioTrace=null,firstAudioReady=false;
    const audioCache=new Map(), audioJobs=new Map(), audioFailures=new Map();
    let audioEpoch=0,audioBytes=0,audioHits=0,audioErrors=0,audioUnderruns=0,audioLatency=0,audioDuration=0,audioGenerated=0,audioWait=0;
    let edgeCooldownUntil=0,edgeConsecutiveErrors=0,lastAudioError='',lastAudioProvider='';
    const edgeEnabled=()=>ttsIsAudio(ttsPrimary());
    function audioKey(c,text,p=ttsPrimary()){return JSON.stringify([mediaInfo?.key,typeof selectedTrackId==='string'?selectedTrackId:null,typeof sourceLanguage==='function'?sourceLanguage():null,c.text,voiceLanguage(),c.start,c.end,p?.id,p?.model,p?.revision,p?.type==='edge'?ttsVoiceId(p):p?.voice,p?.prompts?.tts||'',text]);}
    function cancelAudioJobs(){
        if(firstAudioTrace)traceEnd(firstAudioTrace,'abort');
        firstAudioTrace=null;firstAudioReady=false;audioEpoch++;lastAudioError='';for(const j of audioJobs.values())j.abort();audioJobs.clear();audioWait=0;}
    function cachedAudioForCue(c,text){
        const p=ttsPrimary();if(!text||!ttsIsAudio(p))return null;
        const key=audioKey(c,text,p),audio=audioCache.get(key);return audio?{key,audio}:null;
    }
    function retryAudio(){
        const p=ttsPrimary();if(p&&typeof resetServiceHealth==='function')resetServiceHealth(p);
        if(typeof serviceProblemClear==='function')serviceProblemClear('tts',p);
        for(const [key,failure] of audioFailures)if(!failure.providerId||failure.providerId===p?.id)audioFailures.delete(key);edgeCooldownUntil=edgeConsecutiveErrors=0;lastAudioError='';nextAudio=0;
        // A manual retry may revisit a failed cue while its own time window is still open.
        const index=sentences.findIndex((c,i)=>c.audioFailed&&syncCueWindow(c,i).deadline>(video?.currentTime||0));
        if(!active&&index>=0)cursor=Math.min(cursor,index);
        for(const c of sentences)c.audioFailed=false;
        wake();
    }
    function recordAudioFailure(c,text,p,error){
        const kind=typeof serviceErrorKind==='function'?serviceErrorKind(error,p):error?.name==='AbortError'?'abort':error?.code==='SERVICE_COOLDOWN'?'cooldown':error?.retryable===false?'permanent':'transient';
        if(kind==='abort')return;
        const k=audioKey(c,text,p),prior=audioFailures.get(k),count=(prior?.count||0)+(error.code==='SERVICE_COOLDOWN'?0:1);
        const health=p&&typeof serviceHealthStatus==='function'?serviceHealthStatus(p):null;
        const until=kind==='permanent'||kind==='cooldown'&&error.blocked||count>=3?Infinity:Math.max(Date.now()+1000,Number(error.retryAt)||0,Number.isFinite(error.retryAfterMs)?Date.now()+error.retryAfterMs:0,health&&!health.available?health.retryAt:0,kind==='cooldown'?0:Date.now()+2000*2**Math.max(0,count-1));
        audioFailures.set(k,{count,until,providerId:p?.id,revision:p?.revision||''});while(audioFailures.size>1000)audioFailures.delete(audioFailures.keys().next().value);
        if(kind!=='cooldown'){
            c.audioFailed=true;lastAudioError=serviceRedact(error.message||String(error),p||{});if(p?.type!=='speech')audioErrors++;
            if(p?.type==='edge'&&kind==='transient'&&++edgeConsecutiveErrors>=2)edgeCooldownUntil=Date.now()+Math.min(300000,30000*2**Math.min(4,edgeConsecutiveErrors-2));
            if(typeof serviceProblem==='function')serviceProblem('tts',p,count>=3?Object.assign(Error(lastAudioError+' · Đã thử 3 lần'),error,{exhausted:true,retryable:false,code:'RETRY_EXHAUSTED'}):error);
            else if(typeof traceEvent==='function')traceEvent({kind:'tts',level:'error',message:lastAudioError,provider:p});
        }
    }
    function audioRouteUnavailable(p,key){
        if(audioJobs.has(key))return false;
        if((audioFailures.get(key)?.until||0)>Date.now())return true;
        if(p?.type==='edge'&&Date.now()<edgeCooldownUntil)return true;
        const health=p&&typeof serviceHealthStatus==='function'?serviceHealthStatus(p):null;
        return !!health&&!health.available&&!health.probing;
    }
    function requestAudio(c,text,p=ttsPrimary()){if(!ttsIsAudio(p))return;const k=audioKey(c,text,p),selectedProvider=p.type==='edge'?null:p;
        const health=typeof serviceHealthStatus==='function'?serviceHealthStatus(p):null;
        if((health&&!health.available||p.type==='edge'&&Date.now()<edgeCooldownUntil)||audioCache.has(k)||audioJobs.has(k)||audioJobs.size>=bufferConfig.audioParallel||(audioFailures.get(k)?.until||0)>Date.now())return;
        const modelLimit=Math.max(1,Number(p.limits?.concurrency)||bufferConfig.audioParallel);if([...audioJobs.values()].filter(job=>job.providerId===p.id).length>=modelLimit)return;
        if(!firstAudioReady&&!firstAudioTrace&&typeof traceBegin==='function')firstAudioTrace=traceBegin({kind:'tts',scope:'job',metric:'firstAudio',provider:p,name:'Tới audio TTS đầu tiên',phase:'execute'});
        const epoch=audioEpoch,ctrl=new AbortController(),start=performance.now();ctrl.providerId=p.id;audioJobs.set(k,ctrl);
        let timer,timedOut=false,onAbort;const deadlineMs=selectedProvider?Math.max(1000,Math.min(300000,Number(selectedProvider.limits?.timeoutMs)||60000))+65000:20000;const deadline=new Promise((_,reject)=>{
            onAbort=()=>{const error=Error('Audio request cancelled');error.name='AbortError';reject(error);};
            ctrl.signal.addEventListener('abort',onAbort,{once:true});
            timer=setTimeout(()=>{timedOut=true;reject(Object.assign(Error('TTS hard timeout'),{code:'TIMEOUT'}));ctrl.abort();},deadlineMs);
        });
        (async()=>{try{const result=await Promise.race([deadline,ttsProviderAudio(p,text,ctrl.signal)]);
            if(ctrl.signal.aborted||epoch!==audioEpoch)return;
            const blob=result instanceof Blob?result:new Blob([result.audio],{type:'audio/mpeg'});if(!blob.size)throw Object.assign(Error('Audio trả về rỗng'),{code:'RESPONSE_SCHEMA',retryable:false});
            const ac=decodeContext||(decodeContext=new AudioContext());const decoded=await Promise.race([deadline,blob.arrayBuffer().then(data=>{if(ctrl.signal.aborted){const error=Error('Audio request cancelled');error.name='AbortError';throw error;}return ac.decodeAudioData(data).catch(()=>{throw Object.assign(Error('Không giải mã được audio TTS'),{code:'RESPONSE_SCHEMA',retryable:false});});})]);const duration=decoded.duration;if(!Number.isFinite(duration)||duration<=0)throw Object.assign(Error('Thời lượng audio không hợp lệ'),{code:'RESPONSE_SCHEMA',retryable:false});
            if(epoch!==audioEpoch||ctrl.signal.aborted)return;
            if(blob.size>cacheLimit())throw Object.assign(Error('Audio vượt giới hạn RAM đã chọn'),{code:'CONFIG_ERROR',retryable:false});
            while((audioBytes+blob.size>cacheLimit()||audioCache.size>=1000)&&audioCache.size){const old=audioCache.keys().next().value;audioBytes-=audioCache.get(old).blob.size;audioCache.delete(old);}
            audioCache.set(k,{blob,duration,end:c.end,media:videoKey(),played:false,provider:p.name,modelName:p.displayName||p.modelName||p.name,voiceLabel:typeof ttsVoiceLabel==='function'?ttsVoiceLabel(p):p.voice||''});if(firstAudioTrace){traceEnd(firstAudioTrace,'success');firstAudioTrace=null;firstAudioReady=true;}
            audioBytes+=blob.size;audioGenerated++;audioLatency+=performance.now()-start;audioDuration+=duration;audioFailures.delete(k);c.audioFailed=false;if(!selectedProvider)edgeConsecutiveErrors=0;nextAudio=0;
            if(![...audioFailures.values()].some(f=>f.providerId===p.id&&f.revision===(p.revision||'')&&f.count>0)){lastAudioError='';if(typeof serviceProblemClear==='function')serviceProblemClear('tts',p);}
            if(typeof traceEvent==='function')traceEvent({kind:'tts',level:'info',message:'Audio sẵn sàng · '+duration.toFixed(2)+'s',provider:p});
        }catch(e){if(epoch===audioEpoch&&(!ctrl.signal.aborted||timedOut)&&(e?.name!=='AbortError'||timedOut)){
            recordAudioFailure(c,text,p,e);
        }}finally{clearTimeout(timer);ctrl.signal.removeEventListener('abort',onAbort);if(audioJobs.get(k)===ctrl){audioJobs.delete(k);
            if(!audioJobs.size&&firstAudioTrace){traceEnd(firstAudioTrace,'error');firstAudioTrace=null;}
            nextAudio=0;wake();}}})();
    }
    function audioPrefetch(t){if(!edgeEnabled()){if(typeof uiPageVisible!=='function'||uiPageVisible('buffer'))$('audioStats').textContent='Audio buffer đang tắt';return;}
        const relevant=cursor<sentences.length&&syncCueWindow(sentences[cursor]).deadline>t?cursor:cueStart(t-syncOffsetSeconds()),start=Math.min(cueStart(t-syncOffsetSeconds()),relevant),limit=sharedEnd(start);
        let first=null;
        for(let i=start;i<limit;i++){const c=sentences[i];if(syncCueWindow(c,i).deadline<=t)continue;const text=getSpeechText(c);const a=cachedAudioForCue(c,text)?.audio;if(!a){if(first===null)first=i-start;if(text)requestAudio(c,text,ttsPrimary());}}
        const continuous=first??(limit-start);
        if(typeof uiPageVisible!=='function'||uiPageVisible('buffer')){
            const p=currentTts(),health=p&&typeof serviceProviderStatus==='function'?serviceProviderStatus(p):Date.now()<edgeCooldownUntil?'Edge nghỉ '+Math.ceil((edgeCooldownUntil-Date.now())/1000)+'s':'';
            $('audioStats').textContent=`Audio buffer: ${continuous} / ${bufferCapacity(start)} cue | Pending: ${audioJobs.size} | RAM: ${(audioBytes/1048576).toFixed(2)} / ${bufferConfig.audioMB} MB | Dịch vụ: ${health||lastAudioProvider||p?.name||'Edge TTS'}${health&&lastAudioProvider&&p?.name&&lastAudioProvider!==p.name?' · Đã phát: '+lastAudioProvider:''}${syncRecovery?' | Chờ: '+syncRecovery.reason+' '+Math.round(audioWait)+' ms':''}${lastAudioError?' | Lỗi audio: '+lastAudioError:''}`;
        }
    }

    let systemVoicePreview=null,systemVoiceRetry=null,voicePreviewStopper=null;
    let audioPlayer=null,audioUrl=null;
    function stopSystemVoicePreview(){
        if(systemVoiceRetry!==null){clearTimeout(systemVoiceRetry);systemVoiceRetry=null;}
        const preview=systemVoicePreview;if(!preview)return;
        systemVoicePreview=null;preview.onstart=preview.onend=preview.onerror=null;previewStatus('Đã dừng nghe thử');
        // SpeechSynthesis can only cancel the whole queue. Cancel only our test;
        // closing settings must never cancel an active narration utterance.
        if(!utterance)try{synth?.cancel();}catch{}
    }
    // Keep the user's enabled setting unchanged. Pause the media before
    // canceling an in-flight utterance so narration cannot race the preview.
    function prepareTtsPreview(){
        if(video&&!video.paused){video.pause();if(!video.paused)throw Error('Không thể tạm dừng video');}
        if(active||utterance||audioPlayer){const interrupted=active,index=interrupted?sentences.indexOf(interrupted):-1;stop(false);if(index>=0&&video&&syncCueWindow(interrupted,index).deadline>video.currentTime)cursor=Math.min(cursor,index);}
    }
    function stopVoicePreviews(){if(typeof stopBufferPreview==='function')stopBufferPreview();stopSystemVoicePreview();voicePreviewStopper?.();}
    function startSystemVoicePreview(provider=null,text=ttsTestText(),report=previewStatus,testLanguage=voiceLanguage(),strict=false,allowPaused=false){
        if(active||utterance||enabled&&!allowPaused){report('Đang phát thuyết minh');return;}
        stopSystemVoicePreview();
        if(!systemSpeechAvailable()){report('Web Speech không khả dụng');return;}
        const available=Array.from(synth?.getVoices?.()||voices),selected=provider?ttsSystemVoice(provider):available.find(v=>v.voiceURI===$('voices').value);
        const lang=selected?.lang||speechLocale(testLanguage),u=new pageWindow.SpeechSynthesisUtterance(text);
        if(selected)u.voice=selected;if(lang)u.lang=lang;u.volume=ttsVolume;if(typeof preferredSpeechRate==='function')u.rate=preferredSpeechRate();
        const describe=selected?selected.name+' · '+selected.lang:'Mặc định · '+lang;
        systemVoicePreview=u;
        const finish=message=>{if(systemVoicePreview!==u)return;systemVoicePreview=null;u.onstart=u.onend=u.onerror=null;report(message);};
        u.onstart=()=>{if(systemVoicePreview===u)report('Đang đọc thử · '+describe);};
        u.onend=()=>finish('Nghe thử hoàn tất');
        u.onerror=e=>{
            if(systemVoicePreview!==u)return;
            const error=Object.assign(Error(String(e.error||'Không đọc được giọng đã chọn')),{code:'SPEECH_ERROR',retryable:false});
            if(typeof traceEvent==='function')traceEvent({kind:'tts',level:'error',message:'Nghe thử · '+error.message,provider});
            finish('System TTS lỗi: '+describe+': '+error.message+' · Chọn giọng khác hoặc thử lại');
        };
        try{synth.resume();synth.speak(u);}catch(e){finish(e.message||String(e));}
    }
    function systemSpeechAvailable(){return !!synth && typeof pageWindow.SpeechSynthesisUtterance==='function';}
    function clearAudioPlayer(){if(audioPlayer){audioPlayer.onended=audioPlayer.onerror=audioPlayer.onplaying=null;audioPlayer.pause();audioPlayer.removeAttribute('src');audioPlayer.load();audioPlayer=null;}if(audioUrl){URL.revokeObjectURL(audioUrl);audioUrl=null;}}
    function playCached(c,a,t){
        cursor++;active=c;if(a.played)audioHits++;a.played=true;audioUrl=URL.createObjectURL(a.blob);const p=new Audio(audioUrl);audioPlayer=p;p.volume=ttsVolume;p.preservesPitch=true;
        const plan=adaptVideo(c,t,a.duration);p.playbackRate=plan.targetSpeech;syncBeginSpeech(c,t,a.duration,p.playbackRate);lastAudioProvider=a.provider||currentTts()?.name||'Edge TTS';
        const finish=err=>{if(audioPlayer!==p)return;clearAudioPlayer();active=null;if(err){errors++;c.audioFailed=true;const error=Object.assign(Error('Không phát được audio TTS đã nhận'),{code:'AUDIO_PLAYBACK',retryable:false});if(typeof serviceProblem==='function')serviceProblem('tts',ttsPrimary(),error);else if(typeof traceEvent==='function')traceEvent({kind:'tts',level:'error',message:error.message,provider:ttsPrimary()});}else completed++;syncFinishSpeech();wake();};
        let heard=false;p.onplaying=()=>{if(audioPlayer!==p||heard)return;heard=true;if(syncSpeech){syncSpeech.startedAt=performance.now();syncSpeech.startDrift=(video?.currentTime??t)-syncCueWindow(c).start;syncSpeech.pausedMs=0;}if(video?.paused||buffering)p.pause();};
        p.onended=()=>finish(false);p.onerror=()=>finish(true);beginSpeechDucking();p.play().then(()=>{if(audioPlayer===p&&(video?.paused||buffering))p.pause();}).catch(e=>{if(e?.name==='AbortError'&&(video?.paused||buffering))return;finish(true);});updateSync(t,p.playbackRate);
    }
    function releaseHold(){hold=null;restoreVideoRate();restoreDucking();}
    function playSystemSpeech(c,speechText,provider,t,now){
        const v=ttsSystemVoice(provider);
        if(translationNeeded()){const k=translationKey(c);if(spokenKeys.has(k))ramHits++;spokenKeys.add(k);if(spokenKeys.size>10000)spokenKeys.delete(spokenKeys.values().next().value);}
        cursor++;active=c;const u=new pageWindow.SpeechSynthesisUtterance(speechText);utterance=u;
        if(v)u.voice=v;u.volume=ttsVolume;u.lang=v?.lang||({vi:'vi-VN',zh:'zh-CN',en:'en-US'}[voiceLanguage()]||voiceLanguage());
        const key=v?.voiceURI||'default:'+u.lang,n=units(speechText),cps=speedByVoice.get(key)||(/zh/i.test(u.lang)?4.5:12),duration=n/cps;
        const plan=adaptVideo(c,t,duration);u.rate=plan.targetSpeech;syncBeginSpeech(c,t,duration,u.rate);lastAudioProvider=provider.name;
        let started=0,pausedAt=0,pausedTotal=0;speechDeadline=now+Math.max(10000,duration/u.rate*2000+5000);
        u.onstart=()=>{
            if(utterance!==u)return;started=performance.now();speechDeadline=started+Math.max(30000,duration/u.rate*3000+10000);
            u.onboundary=()=>{if(utterance===u)speechDeadline=Math.max(speechDeadline,performance.now()+15000);};
            if(syncSpeech){syncSpeech.audible=true;syncSpeech.startedAt=started;syncSpeech.startDrift=(video?.currentTime??t)-syncCueWindow(c).start;syncSpeech.pausedMs=0;syncSpeech.pausedAt=null;}
            if(video?.paused||buffering){synth.pause();syncPauseSpeech();}else beginSpeechDucking();
            if(typeof uiPageVisible!=='function'||uiPageVisible('engine'))$('voiceStatus').textContent=speechEngineLabel()+' · '+(v?.name||u.lang+' mặc định');
        };
        u.onpause=()=>{if(!pausedAt)pausedAt=performance.now();};u.onresume=()=>{if(pausedAt)pausedTotal+=performance.now()-pausedAt;pausedAt=0;};
        function finish(error){
            if(utterance!==u)return;const elapsed=(performance.now()-started-pausedTotal)/1000;
            if(!error&&started&&elapsed>.2&&!pausedAt){const measured=n/elapsed/u.rate;speedByVoice.set(key,.8*cps+.2*clamp(measured,1,40));if(speedByVoice.size>100)speedByVoice.delete(speedByVoice.keys().next().value);}
            if(error)errors++;else completed++;utterance=null;active=null;speechDeadline=0;syncFinishSpeech();
            if(error){const failure=Object.assign(Error(String(error)),{code:'SPEECH_ERROR',retryable:false});recordAudioFailure(c,speechText,provider,failure);}else{audioFailures.delete(audioKey(c,speechText,provider));c.audioFailed=false;if(![...audioFailures.values()].some(f=>f.providerId===provider.id&&f.revision===(provider.revision||'')&&f.count>0)&&typeof serviceProblemClear==='function')serviceProblemClear('tts',provider);}
            if(typeof uiPageVisible!=='function'||uiPageVisible('engine'))$('voiceStatus').textContent=error?speechEngineLabel()+' · '+error:speechEngineLabel()+' · '+u.rate.toFixed(2)+'x';wake();
        }
        u.onend=()=>finish();u.onerror=e=>finish(e.error);try{beginSpeechDucking();synth.resume();synth.speak(u);}catch(e){finish(e.message);}
        updateSync(t,u.rate);
    }

    let lastStatusLog='',lastStatusLogAt=0;
    function status(t) {
        if ($&&$('status')?.textContent!==t) $('status').textContent=t;
        if(t!==lastStatusLog){lastStatusLog=t;lastStatusLogAt=Date.now();if(typeof traceEvent==='function')traceEvent({kind:'playback',level:/lỗi|thất bại/i.test(String(t))?'error':'info',message:String(t)});}

    }
    function updateStatusByCapture() { if(!$||(typeof uiVisible==='function'&&!uiVisible()))return;const text=siteAdapter.capture();if($('capture').textContent!==text)$('capture').textContent=text; }
    let lastSyncRate=1;
    function updateSync(t,rate=lastSyncRate){
        lastSyncRate=rate;if(typeof uiPageVisible==='function'&&!uiPageVisible(['speed','logs']))return;
        const drift=syncSpeech?.startDrift||0,remaining=syncRemainingSpeech(),deadline=active?syncCueWindow(active).deadline:t;
        const projected=active?Math.max(0,remaining/Math.max(.1,rate)-(deadline-t)/Math.max(.1,video?.playbackRate||1)):0;
        const text=`Lệch bắt đầu: ${drift>=0?'+':''}${drift.toFixed(2)}s | Dự kiến trễ: ${projected.toFixed(2)}s | TTS: ${rate.toFixed(2)}x | Video: ${(video?.playbackRate||1).toFixed(2)}x${syncRecovery?' | Chờ '+syncRecovery.reason+': '+Math.round(audioWait)+' ms':''}`;
        if($('sync').textContent!==text)$('sync').textContent=text;
    }
    function renderMetrics(){if(typeof uiVisible==='function'&&!uiVisible())return;if(!verified){$('bufferDetail').textContent=$('audioStats').textContent='Chưa tải phụ đề';}else{if(!translationNeeded())$('bufferDetail').textContent=translationIdleLabel();if(!enabled)$('audioStats').textContent='TTS đang tắt';}for(const id of ['bufferDetail','audioStats']){const target=$(id+'Cards'),raw=$(id).textContent;if(!target||target.closest('[hidden]'))continue;if(target.dataset.raw===raw)continue;target.dataset.raw=raw;target.replaceChildren();for(const part of raw.split(' | ')){if(part==='Pending: 0')continue;if(!/^(Buffer|Cached|Batch|Single|Audio buffer|Coverage|Missing translation|Missing audio|First missing|Ready|Missing|Pending|Provider|Dịch vụ|Chờ|Avg latency|Avg successful API latency|RTF|Thiếu audio khi phát|Lỗi tạo audio|Lỗi phát TTS|Quá hạn|Đã đọc|Lỗi|Formats|Failed|Partial|Last batch error|Limit|RAM|Mode|Cửa sổ|Ngưỡng tải|Lỗi audio|Cue|Câu|Nhạc bỏ|Video):/.test(part)&&raw.includes(' | '))continue;if(/^(Buffer|Audio buffer|Batch|Single):/.test(part))continue;const n=part.indexOf(':');const card=document.createElement('div');card.className='metric';const label=document.createElement('span'),value=document.createElement('strong');label.textContent=n<0?'Trạng thái':part.startsWith('Pending:')?'Đang tải':id==='audioStats'&&part.startsWith('Audio buffer:')?'Buffer':id==='audioStats'&&part.startsWith('RAM:')?'Cache audio':id==='bufferDetail'&&part.startsWith('Cached:')?'Đã dịch':part.slice(0,n);value.textContent=n<0?part:part.slice(n+1).trim();card.append(label,value);if(/^(Quá hạn|Thiếu audio khi phát|Lỗi tạo audio|Lỗi phát TTS|Lỗi)$/.test(label.textContent)&&Number(value.textContent)>0)card.dataset.warning='true';const m=value.textContent.match(/^(\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?) cue$/);if(m){card.classList.add('wide');const bar=document.createElement('div'),fill=document.createElement('i');bar.className='meter';fill.style.width=clamp(Number(m[1])/Math.max(1,Number(m[2]))*100,0,100)+'%';bar.append(fill);card.append(bar);}target.append(card);}}}

    let skippedMusic=0, completed=0, errors=0, skippedLate=0;
    function isMusicCue(text){return /[♪♫♬♩🎵🎶]/u.test(text)||/^[\s\[【(（]*(?:背景音乐|背景音樂|音乐|音樂|纯音乐|純音樂|歌曲|歌声|歌聲|music|background music|instrumental)[\s\]】)）.。]*$/iu.test(text);}
    function buildSentences(items){const out=[];let a=null;for(const c of items){if($('skipMusic').checked&&isMusicCue(c.text)){if(a){out.push(a);a=null;}continue;}if(a&&(!$('mergeCue').checked||c.start-a.end>Number($('mergeGap').value)/1000||c.end-a.start>Number($('mergeLength').value)||/[。！？!?…]$/.test(a.text))){out.push(a);a=null;}if(!a)a={...c};else{a.text+=(/\p{Script=Han}$/u.test(a.text)&&/^\p{Script=Han}/u.test(c.text)?'':' ')+c.text;a.end=Math.max(a.end,c.end);}}if(a)out.push(a);return out;}
    function rebuildSpeech(){invalidateTranslation();stop();skippedMusic=$('skipMusic').checked?segments.filter(c=>isMusicCue(c.text)).length:0;sentences=buildSentences(segments);sentences.forEach((c,i)=>c.contextIndex=i);completed=errors=skippedLate=0;reposition();status(`Đã tải ${sentences.length.toLocaleString('vi-VN')} cue${skippedMusic?` · Bỏ ${skippedMusic} cue nhạc`:""}`);}
    function reposition(){for(const c of sentences)c.audioWaited=false;syncClearRecovery();const candidate=sentences.findIndex((c,i)=>syncCueWindow(c,i).deadline>(video?.currentTime||0));cursor=syncRepositionCursor(candidate<0?sentences.length:candidate);}
    function units(text){return Math.max(1,[...text].filter(c=>/[^\s\p{P}]/u.test(c)).length);}

    let speechDeadline=0;
    function stop(resume=true) { if(typeof stopBufferPreview==='function')stopBufferPreview(); speechDeadline=0; clearAudioPlayer(); audioWait=0; utterance = null; active=null; synth?.cancel(); synth?.resume(); releaseHold(resume); if(typeof resetSyncPlayback==='function')resetSyncPlayback(); }
    let analysisSequence=0, subtitleLoadToken=0, selectedTrackId='', loadedTrackRevision='';
    function reset() {
        cancelSubtitleApi();
        if(typeof cancelAsr==='function')cancelAsr(true);
        restoreNativeCaptions();
        verified=null; mediaInfo=null; selectedTrackId=''; loadedTrackRevision=''; subtitleLoadToken=0; analysisSequence++;
        if($){$('contextMeta').textContent='';$('verified').textContent='Chưa xác minh — TTS khóa';}
        invalidateTranslation(); ++generation; stop(false); segments=[]; sentences=[]; cursor=0;
        skippedMusic=completed=errors=skippedLate=0; tracks=[]; last=-1; busy=false;
        if($){$('tracks').replaceChildren();if($('sourceLanguage')){$('sourceLanguage').value='auto';$('sourceLanguage').disabled=true;}
            if($('sourceLanguageInfo'))$('sourceLanguageInfo').textContent='Chưa có phụ đề';$('load').disabled=false;}
        if(overlay){overlay.textContent='';overlay.style.display='none';}
    }
    function setTtsEnabled(value){
        if(value){if(typeof stopVoicePreviews==='function')stopVoicePreviews();$('wvServiceManager')?.stopTests?.();}
        enabled=!!value;$('ttsToggle').setAttribute('aria-checked',String(enabled));nextAudio=0;
        if(enabled){synth?.resume();loadVoices();reposition();wake();}
        else{cancelAudioJobs();stop();$('audioStats').textContent='TTS đang tắt';}
        renderMetrics();
    }
    let nextTranslation=0,nextAudio=0,nextMetrics=0,nextCaption=0;

    // Explicit Subtitle API source: one selected model and one cached attempt per media/configuration.
    let subtitleApiController=null,subtitleApiCache=null,subtitleApiEpoch=0;
    function cancelSubtitleApi(){subtitleApiEpoch++;subtitleApiController?.abort();subtitleApiController=null;subtitleApiCache=null;}
    function subtitleApiContext(info){
        const url=new URL(location.href);url.hash='';url.username='';url.password='';
        // Only keep ordinary video identifiers; do not send arbitrary signed or session query parameters.
        for(const name of [...url.searchParams.keys()])if(!['v','p','t','id','video','video_id','bvid','aid','cid','episode','ep'].includes(name))url.searchParams.delete(name);
        // Never include a media URL or cookies automatically.
        return {videoUrl:url.href,videoId:info.bvid||info.aid||'',cid:info.cid||'',sourceLanguage:'',targetLanguage:targetLanguage()};
    }
    async function externalSubtitleTrack(info,key,valid,force=false){
        const id=$('wvSubtitleProvider')?.value,p=serviceProviderFor(id);
        if(!p||p.kind!=='subtitle'||!p.requests?.subtitle)return null;
        const signature=JSON.stringify([key,id,p.revision,targetLanguage()]);
        if(!force&&subtitleApiCache?.signature===signature){if(!subtitleApiCache.track&&subtitleApiCache.error)status(subtitleApiCache.error);return subtitleApiCache.track;}
        subtitleApiController?.abort();const ctrl=new AbortController(),epoch=++subtitleApiEpoch;subtitleApiController=ctrl;
        subtitleApiCache={signature,track:null};
        const current=()=>valid()&&epoch===subtitleApiEpoch&&!ctrl.signal.aborted&&$('wvSubtitleProvider')?.value===id;
        try{
            status('Đang lấy phụ đề qua '+p.displayName+'…');
            const data=await requestServiceData(p,'subtitle',subtitleApiContext(info),ctrl.signal);
            if(!current())return null;
            const cues=serviceSubtitleCues(data,p.requests.subtitle.timeUnit,p.requests.subtitle.cueFields);
            let hash=2166136261;for(const cue of cues){const value=JSON.stringify([cue.start,cue.end,cue.text]);for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);}
            const track={uid:'external:'+id,revision:p.revision+':'+(hash>>>0).toString(36),identity:key,externalApi:true,lan:'und',lan_doc:p.displayName,source:'API phụ đề',cues};
            subtitleApiCache={signature,track};if(typeof serviceProblemClear==='function')serviceProblemClear('subtitle',p);return track;
        }catch(e){if(current()){const error='API phụ đề: '+serviceRedact(e.message,p);subtitleApiCache={signature,track:null,error};if(typeof serviceProblem==='function')serviceProblem('subtitle',p,e);if(typeof traceEvent==='function')traceEvent({kind:'subtitle',level:'error',provider:p,message:error});status(error);}return null;}
        finally{if(subtitleApiController===ctrl)subtitleApiController=null;}
    }

    // Preprocess only: never capture playback, microphone or a DRM stream.
    const ASR_MAX_BYTES=64*1024*1024,ASR_MAX_SECONDS=600,ASR_SAMPLE_RATE=16000;
    function asrCheck(signal){if(signal?.aborted){const e=Error('ASR đã hủy');e.name='AbortError';throw e;}}
    function asrDirectUrl(value){try{const u=new URL(value,location.href);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password&&!/\.(m3u8|mpd)(?:$|\?)/i.test(u.pathname)?u.href:null;}catch{return null;}}
    function asrSourceKey(info){
        if(info.bvid&&info.cid)return JSON.stringify(['bilibili',info.bvid,String(info.cid)]);
        const src=asrDirectUrl(info.video?.currentSrc||info.video?.src||'');if(!src)throw Error('ASR chưa hỗ trợ blob, HLS/DASH tổng quát hoặc DRM');
        return JSON.stringify(['direct',src,info.duration]);
    }
    function asrGmGet(url,signal,progress,{json=false,referer=false,strict=false,range=null,returnMeta=false,parentId,exactRange=false}={}){
        return new Promise((resolve,reject)=>{
            asrCheck(signal);let handle,settled=false;
            const traceId=typeof traceBegin==='function'?traceBegin({kind:'media',scope:'request',parentId,name:json?'Lấy metadata audio':range?'Tải audio · Range':'Tải audio',method:'GET',phase:'request'}):null;
            const finish=(err,value)=>{if(settled)return;settled=true;signal.removeEventListener('abort',abort);if(typeof traceEnd==='function')traceEnd(traceId,err?err.name==='AbortError'?'abort':'error':'success',{error:err?.message,status:err?.status||value?.status,bytes:value?.blob?.size||value?.size});err?reject(err):resolve(value);};
            const abort=()=>{finish(Object.assign(Error('ASR đã hủy'),{name:'AbortError'}));handle?.abort?.();};
            signal.addEventListener('abort',abort,{once:true});
            try{handle=GM_xmlhttpRequest({method:'GET',url,anonymous:true,...(strict?{redirect:'error'}:{}),responseType:json?'text':'arraybuffer',timeout:120000,headers:{...(referer?{Referer:'https://www.bilibili.com/'}:{}),...(range?{Range:'bytes='+range[0]+'-'+range[1],Accept:'*/*'}:{})},
                onprogress:e=>{if(exactRange&&range&&e.loaded>range[1]-range[0]+1){finish(Error('CDN bỏ qua Range DASH'));handle?.abort?.();return;}if(!json&&(e.loaded>ASR_MAX_BYTES||e.total>ASR_MAX_BYTES)){finish(Error('Audio vượt giới hạn 64 MiB'));handle?.abort?.();}else if(!json)progress(e.loaded,e.total);},
                onload:r=>{if(r.status!==200&&!(range&&r.status===206)){finish(Object.assign(Error('Nguồn audio HTTP '+r.status),{status:r.status}));return;}try{if(json){finish(null,JSON.parse(r.responseText||r.response));return;}if(!r.response?.byteLength||r.response.byteLength>ASR_MAX_BYTES)throw Error('Audio rỗng hoặc vượt 64 MiB');const blob=new Blob([r.response],{type:String(r.responseHeaders||'').match(/^content-type:\s*([^\r\n;]+)/im)?.[1]?.trim()||''});finish(null,returnMeta?{blob,status:r.status,headers:String(r.responseHeaders||'')}:blob);}catch(e){finish(e);}},
                onerror:()=>finish(Error('Không tải được nguồn audio')),ontimeout:()=>finish(Error('Tải audio quá thời gian')),onabort:abort});}catch(e){finish(e);}
        });
    }
    async function asrResolveAudio(info,signal,parentId){
        if(!info.bvid||!info.cid){const url=asrDirectUrl(info.video?.currentSrc||info.video?.src||'');if(!url)throw Error('Không có URL media trực tiếp');return {url,bilibili:false};}
        const query=new URLSearchParams({bvid:info.bvid,cid:String(info.cid),fnval:'16',qn:'64'});
        const j=await asrGmGet('https://api.bilibili.com/x/player/playurl?'+query,signal,()=>{},{json:true,parentId});
        if(j.code!==0||!Array.isArray(j.data?.dash?.audio))throw Error('Bilibili không trả về DASH audio công khai');
        const items=j.data.dash.audio.filter(a=>a.baseUrl||a.base_url).sort((a,b)=>(Number(a.bandwidth)||0)-(Number(b.bandwidth)||0));
        for(const a of items){const urls=[];for(const raw of [a.baseUrl||a.base_url,...(a.backupUrl||a.backup_url||[])]){
            const url=asrDirectUrl(raw);if(url&&/(^|\.)(bilivideo\.com|bilivideo\.cn|hdslb\.com)$/.test(new URL(url).hostname)&&!urls.includes(url))urls.push(url);
        }if(urls.length){
            const base=a.SegmentBase||a.segment_base||a.segmentBase;
            const range=String(base?.indexRange||base?.index_range||'').match(/^([0-9]+)-([0-9]+)$/);
            const indexEnd=range&&+range[1]<=+range[2]&&+range[2]<1048576?+range[2]+1:null;
            return {url:urls[0],urls,bilibili:true,indexEnd};
        }}
        throw Error('Không tìm thấy CDN audio Bilibili được hỗ trợ');
    }
    // Read normal DASH byte ranges; validate contiguous coverage before decoding.
    async function asrDownloadRanges(url,signal,progress,report=()=>{},get=asrGmGet,parentId){
        const parts=[],step=4*1024*1024;let offset=0,total=0,mime='';
        while(!total||offset<total){
            asrCheck(signal);const end=Math.min(offset+step-1,(total||ASR_MAX_BYTES)-1);
            const r=await get(url,signal,(n)=>progress(offset+n,total),{referer:true,range:[offset,end],returnMeta:true,parentId});asrCheck(signal);
            if(r.status===200){if(offset)throw Error('CDN trả HTTP 200 giữa luồng Range');if(r.blob.size>ASR_MAX_BYTES)throw Error('Audio vượt giới hạn 64 MiB');if(!r.blob.size)throw Error('Audio rỗng');report('CDN HTTP 200 · file đầy đủ');return r.blob;}
            const m=r.headers.match(/^content-range:\s*bytes\s+(\d+)-(\d+)\/(\d+)\s*$/im);
            if(!m)throw Error('CDN HTTP 206 thiếu Content-Range hợp lệ');
            const start=Number(m[1]),last=Number(m[2]),length=Number(m[3]);
            if(!Number.isSafeInteger(length)||length>ASR_MAX_BYTES)throw Error('Audio vượt giới hạn 64 MiB');
            if(start!==offset||last<start||last>end||last>=length||r.blob.size!==last-start+1||total&&total!==length)throw Error('CDN trả Range không liên tục hoặc sai kích thước');
            if(!total){total=length;mime=r.blob.type;report('CDN HTTP 206 · '+(total/1048576).toFixed(1)+' MiB');}
            parts.push(r.blob);offset=last+1;progress(offset,total);
        }
        return new Blob(parts,{type:mime});
    }
    async function asrDownloadAudio(source,signal,progress,report=()=>{},parentId){
        if(source.bilibili){
            const urls=source.urls||[source.url];let lastError;
            for(let i=0;i<urls.length;i++){asrCheck(signal);report('Tải DASH audio · CDN '+(i+1)+'/'+urls.length+' · Range 4 MiB');
                try{return await asrDownloadRanges(urls[i],signal,progress,report,asrGmGet,parentId);}
                catch(e){asrCheck(signal);lastError=e;report('CDN '+(i+1)+' lỗi: '+String(e.message||e));}}
            throw lastError||Error('Không tải được DASH audio');
        }
        const traceId=typeof traceBegin==='function'?traceBegin({kind:'media',scope:'request',parentId,name:'Tải audio trực tiếp',method:'GET',phase:'request'}):null;
        try{
        const response=await fetch(source.url,{signal,credentials:'same-origin'});
        if(!response.ok)throw Error('Media HTTP '+response.status);
        const total=Number(response.headers.get('content-length'))||0;
        if(total>ASR_MAX_BYTES)throw Error('Media vượt giới hạn 64 MiB');
        if(!response.body)throw Error('Trình duyệt không hỗ trợ tải có giới hạn');
        const reader=response.body.getReader(),parts=[];let size=0;
        try{while(true){asrCheck(signal);const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>ASR_MAX_BYTES)throw Error('Media vượt giới hạn 64 MiB');parts.push(value);progress(size,total);}}
        finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
        if(!size)throw Error('Media rỗng');if(typeof traceEnd==='function')traceEnd(traceId,'success',{status:response.status,bytes:size});return new Blob(parts);
        }catch(error){if(typeof traceEnd==='function')traceEnd(traceId,error.name==='AbortError'?'abort':'error',{error:error.message});throw error;}
    }
    async function asrDecodeAudio(blob,signal){
        asrCheck(signal);const ctx=new AudioContext({sampleRate:ASR_SAMPLE_RATE});
        try{const data=await blob.arrayBuffer();asrCheck(signal);const audio=await ctx.decodeAudioData(data);asrCheck(signal);
            if(!Number.isFinite(audio.duration)||audio.duration>ASR_MAX_SECONDS+1)throw Error('Bản thử nghiệm chỉ hỗ trợ tối đa 10 phút');
            const pcm=new Float32Array(audio.length);for(let channel=0;channel<audio.numberOfChannels;channel++){const input=audio.getChannelData(channel);for(let i=0;i<pcm.length;i++)pcm[i]+=input[i]/audio.numberOfChannels;}
            if(audio.sampleRate!==ASR_SAMPLE_RATE)throw Error('Không giải mã được PCM 16 kHz');return pcm;
        }finally{await ctx.close().catch(()=>{});}
    }
    // Manual API test source: no cookies, provider headers, or media capture.
    function asrTestAudioInfo(value){
        const url=serviceUrl(value);if(url.protocol!=='https:')throw Error('URL audio thử cần HTTPS');
        const filename=decodeURIComponent(url.pathname.split('/').pop()||'audio').replace(/[\\/\x00-\x1f\x7f]/g,'_').slice(0,200);
        const ext=filename.split('.').pop().toLowerCase(),mime=({mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',aac:'audio/aac',ogg:'audio/ogg',opus:'audio/ogg',webm:'audio/webm',flac:'audio/flac'})[ext]||'';
        return {url:url.href,filename,mime};
    }
    async function asrTestAudio(value,signal,progress){
        const info=asrTestAudioInfo(value),blob=await asrGmGet(info.url,signal,progress,{strict:true});asrCheck(signal);
        const mime=blob.type.startsWith('audio/')?blob.type:(!blob.type||blob.type==='application/octet-stream')?info.mime:'';
        if(!mime)throw Error('URL không trả audio được hỗ trợ');
        return {blob:blob.type===mime?blob:new Blob([blob],{type:mime}),filename:info.filename};
    }

    // Single-track, unencrypted AAC DASH. All byte intervals are half-open.
    function asrBoxes(bytes){
        const boxes=[],view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
        for(let i=0;i<bytes.length;){
            const size=view.getUint32(i);
            if(size<8||i+size>bytes.length||boxes.length>=4096)throw Error('Cấu trúc hộp MP4 không hỗ trợ');
            const type=String.fromCharCode(...bytes.subarray(i+4,i+8));
            boxes.push({type,offset:i,bytes:bytes.subarray(i,i+size),view:new DataView(bytes.buffer,bytes.byteOffset+i,size)});
            i+=size;
        }
        return boxes;
    }
    function asrDashIndex(bytes,duration){
        const top=asrBoxes(bytes),sidx=top.find(b=>b.type==='sidx');
        if(!sidx||!top.some(b=>b.type==='moov'))throw Error('Thiếu moov hoặc SIDX');
        const v=sidx.view,version=v.getUint8(8),scale=v.getUint32(16);
        if(version>1||!scale)throw Error('SIDX không hợp lệ');
        let pos=20;
        const read=()=>{const n=version?Number(v.getBigUint64(pos)):v.getUint32(pos);pos+=version?8:4;return n;};
        const first=read(),skip=read(),count=v.getUint16(pos+2);pos+=4;
        let offset=sidx.offset+v.byteLength+skip,ticks=0;
        const refs=[];
        for(let i=0;i<count;i++,pos+=12){
            const size=v.getUint32(pos),length=v.getUint32(pos+4);
            if(!size||size>=0x80000000||!length||!Number.isSafeInteger(offset+size)||length/scale>60)throw Error('SIDX phân cấp hoặc đoạn DASH không hỗ trợ');
            const from=Math.round(ticks*16000/scale);ticks+=length;
            const to=Math.round(ticks*16000/scale);
            if(to<=from)throw Error('Thời lượng DASH không hợp lệ');
            refs.push({from,to,start:offset,end:offset+size});offset+=size;
        }
        if(!count||first/scale>0.25||Math.abs(ticks/scale-duration)>2)throw Error('Timeline audio DASH không khớp video');
        return {top,refs,samples:refs.at(-1).to};
    }
    // Remux complete samples into a short, self-contained M4A for decodeAudioData.
    // No AAC re-encoding and no dependence on browser support for standalone fragments.
    function asrDashM4a(top,data,absolute,expected){
        const fail=()=>{throw Error('DASH cần một track AAC rõ, với bảng mẫu và thời gian liên tục');};
        const one=(list,type)=>{const items=list.filter(b=>b.type===type);if(items.length!==1)fail();return items[0];};
        const children=(list,type)=>asrBoxes(one(list,type).bytes.subarray(8));
        const moov=children(top,'moov'),trak=children(moov,'trak'),mdia=children(trak,'mdia'),minf=children(mdia,'minf');
        const stsd=one(children(minf,'stbl'),'stsd'),trex=one(children(moov,'mvex'),'trex').view;
        if(stsd.view.getUint32(12)!==1||stsd.view.getUint32(20)!==0x6d703461)fail();
        const mvhd=one(moov,'mvhd'),mdhd=one(mdia,'mdhd'),tkhd=one(trak,'tkhd');
        const scale=b=>b.view.getUint32(b.view.getUint8(8)?28:20);
        const hz=scale(mdhd),movieHz=scale(mvhd);
        if(!hz||!movieHz)fail();
        const sizes=[],runs=[],payload=[],boxes=asrBoxes(data);
        let ticks=0,origin;
        for(const moof of boxes.filter(b=>b.type==='moof')){
            const traf=children(asrBoxes(moof.bytes.subarray(8)),'traf');
            const h=one(traf,'tfhd').view,flags=h.getUint32(8),d=one(traf,'tfdt').view;
            const time=d.getUint8(8)?Number(d.getBigUint64(12)):d.getUint32(12);
            origin??=time;
            if(!Number.isSafeInteger(time)||time!==origin+ticks||h.getUint32(12)!==trex.getUint32(12))fail();
            let i=16,base=moof.offset;
            if(flags&1){base=Number(h.getBigUint64(i))-absolute;i+=8;}
            if(flags&2){if(h.getUint32(i)!==1)fail();i+=4;}
            const duration=flags&8?h.getUint32(i):trex.getUint32(20);if(flags&8)i+=4;
            const size=flags&16?h.getUint32(i):trex.getUint32(24);
            const tr=one(traf,'trun').view,f=tr.getUint32(8),n=tr.getUint32(12);
            if(!(f&1)||!n||n>65536||f&0x800)fail();
            const start=base+tr.getInt32(16);
            let end=start,j=20+(f&4?4:0);
            for(let k=0;k<n;k++){
                const delta=f&256?tr.getUint32(j):duration;if(f&256)j+=4;
                const len=f&512?tr.getUint32(j):size;if(f&512)j+=4;
                if(f&1024)j+=4;
                if(!delta||!len||j>tr.byteLength||sizes.length>=65536)fail();
                sizes.push(len);end+=len;ticks+=delta;
                if(runs.at(-1)===delta)runs[runs.length-2]++;else runs.push(1,delta);
            }
            if(!boxes.some(b=>b.type==='mdat'&&start>=b.offset+8&&end<=b.offset+b.bytes.length))fail();
            payload.push(data.subarray(start,end));
        }
        if(!sizes.length||Math.abs(ticks/hz-expected/16000)>.08)fail();
        const words=values=>{const bytes=new Uint8Array(values.length*4),v=new DataView(bytes.buffer);values.forEach((x,i)=>v.setUint32(4*i,x));return bytes;};
        const box=(name,...parts)=>new Blob([words([8+parts.reduce((n,x)=>n+(x.size??x.byteLength),0)]),name,...parts]);
        const timed=(item,length)=>{
            const bytes=item.bytes.slice(),v=new DataView(bytes.buffer),wide=v.getUint8(8),at=(wide?32:24)+(item.type==='tkhd'?4:0);
            if(wide)v.setBigUint64(at,BigInt(length));else v.setUint32(at,length);
            return bytes;
        };
        const ftyp=one(top,'ftyp').bytes,movieTicks=Math.round(ticks*movieHz/hz);
        const tables=box('stbl',stsd.bytes,box('stts',words([0,runs.length/2,...runs])),
            box('stsc',words([0,1,1,sizes.length,1])),box('stsz',words([0,0,sizes.length,...sizes])),
            box('stco',words([0,1,ftyp.length+8])));
        const media=box('mdia',timed(mdhd,ticks),one(mdia,'hdlr').bytes,
            box('minf',one(minf,'smhd').bytes,one(minf,'dinf').bytes,tables));
        // Put moov first so non-seekable decoders can read the sample tables.
        const header=box('moov',timed(mvhd,movieTicks),box('trak',timed(tkhd,movieTicks),media));
        // stco is the final child of stbl/minf/mdia/trak/moov and has one offset.
        return new Blob([ftyp,header.slice(0,-4),words([ftyp.length+header.size+8]),
            box('mdat',...payload)],{type:'audio/mp4'});
    }
    async function asrDashRange(source,start,end,signal,parentId){
        if(!Number.isSafeInteger(end)||start<0||end<=start||end-start>ASR_MAX_BYTES)throw Error('Range DASH không hợp lệ hoặc vượt 64 MiB');
        let last;
        for(const url of source.urls){
            try{
                const r=await asrGmGet(url,signal,()=>{},{range:[start,end-1],returnMeta:true,referer:true,parentId,exactRange:true});
                asrCheck(signal);
                const m=r.headers.match(/^content-range:\s*bytes\s+(\d+)-(\d+)\/(\d+)\s*$/im);
                if(r.status!==206||!m||+m[1]!==start||+m[2]!==end-1||+m[3]<end||r.blob.size!==end-start||
                    !Number.isSafeInteger(+m[3])||source.total&&source.total!==+m[3])throw Error('CDN không trả đúng Range DASH');
                source.total=+m[3];
                return new Uint8Array(await r.blob.arrayBuffer());
            }catch(error){asrCheck(signal);last=error;}
        }
        throw last||Error('Không có CDN DASH');
    }
    async function asrDashOpen(source,duration,signal,parentId){
        const bytes=await asrDashRange(source,0,source.indexEnd,signal,parentId);
        asrCheck(signal);
        const index=asrDashIndex(bytes,duration);
        if(index.refs.at(-1).end>source.total)throw Error('SIDX vượt kích thước audio');
        return {source,...index};
    }
    async function asrDashWindow(reader,from,to,signal,report){
        const trace=typeof traceBegin==='function'?traceBegin({kind:'media',name:'DASH '+(from/16000).toFixed(1)+'–'+(to/16000).toFixed(1)+'s',phase:'request'}):null;
        try{
            const a=reader.refs.find(r=>r.to>from),b=reader.refs.find(r=>r.to>=to);
            if(!a||!b||b.end-a.start>ASR_MAX_BYTES||to<=from||to-from>120*16000)throw Error('Đoạn nằm ngoài timeline DASH');
            report('Tải DASH '+(from/16000).toFixed(1)+'–'+(to/16000).toFixed(1)+'s');
            const cached=reader.tail?.start===a.start?reader.tail:null;
            const start=cached?cached.end:a.start;
            const next=start<b.end?await asrDashRange(reader.source,start,b.end,signal,trace):null;
            asrCheck(signal);
            if(trace)tracePhase(trace,'local');
            const data=cached?new Uint8Array(await new Blob([cached.bytes,...(next?[next]:[])]).arrayBuffer()):next;
            reader.tail={start:b.start,end:b.end,bytes:data.slice(b.start-a.start)};
            const m4a=asrDashM4a(reader.top,data,a.start,b.to-a.from);
            if(trace)tracePhase(trace,'decode');
            const pcm=await asrDecodeAudio(m4a,signal);
            asrCheck(signal);
            if(Math.abs(pcm.length-(b.to-a.from))>1024)throw Error('Độ dài PCM không khớp với DASH');
            const output=new Float32Array(to-from);
            output.set(pcm.subarray(from-a.from,to-a.from));
            if(trace)traceEnd(trace,'success',{bytes:next?.length??0});
            return output;
        }catch(error){
            if(trace)traceEnd(trace,error.name==='AbortError'?'abort':'error',{error:error.message});
            throw error;
        }
    }

    // Two bounded slots per origin: original audio and resumable transcription.
    // IndexedDB failure must never prevent a manually requested transcription.
    let asrVolatileProgress=null;
    async function asrCacheAccess(key,value){
        // Keep the current handle usable within this tab if storage is unavailable.
        const progress=key==='progress';
        if(progress&&value!==undefined)asrVolatileProgress=value;
        if(progress&&value===undefined&&asrVolatileProgress)return asrVolatileProgress;
        if(typeof indexedDB==='undefined')return null;
        let db;try{
            db=await new Promise((resolve,reject)=>{const req=indexedDB.open('wv-asr-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('slots');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('ASR cache blocked'));});
            return await new Promise((resolve,reject)=>{const write=value!==undefined,tx=db.transaction('slots',write?'readwrite':'readonly'),store=tx.objectStore('slots'),req=write?store.put(value,key):store.get(key);tx.oncomplete=()=>{
                if(progress&&write&&asrVolatileProgress===value)asrVolatileProgress=null;
                resolve(write?true:req.result||null);
            };tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
        }catch{return null;}finally{db?.close();}
    }

    // API ASR: encode bounded PCM windows and reuse the shared HTTP/health queue.
    function asrWav(pcm){
        const bytes=new ArrayBuffer(44+pcm.length*2),d=new DataView(bytes),u=new Uint8Array(bytes);
        const tag=(at,s)=>{for(let i=0;i<s.length;i++)u[at+i]=s.charCodeAt(i);};
        tag(0,'RIFF');d.setUint32(4,bytes.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,16000,true);d.setUint32(28,32000,true);d.setUint16(32,2,true);d.setUint16(34,16,true);tag(36,'data');d.setUint32(40,pcm.length*2,true);
        for(let i=0;i<pcm.length;i++){const x=Math.max(-1,Math.min(1,pcm[i]||0));d.setInt16(44+2*i,x<0?x*32768:x*32767,true);}return new Blob([bytes],{type:'audio/wav'});
    }
    function asrTimestampCues(data,from,to,timeUnit='s',cueFields=null){
        if(Array.isArray(data)&&!data.length)return [];
        const duration=(to-from)/16000,offset=from/16000;
        return serviceSubtitleCues(data,timeUnit,cueFields).map(c=>({...c,start:offset+Math.min(duration,c.start),end:offset+Math.min(duration,c.end)})).filter(c=>c.end>c.start);
    }
    async function asrAudioContext(p,blob,signal,filename){
        asrCheck(signal);if(!blob?.size||blob.size>64*1024*1024)throw Error('Audio rỗng hoặc vượt 64 MiB');
        const context={audioFile:blob,audioFilename:filename};
        if(p.requests?.asr?.bodyType==='json'){const bytes=new Uint8Array(await blob.arrayBuffer());let str='';for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));context.audioBase64=btoa(str);}
        asrCheck(signal);return context;
    }
    async function asrRequestSegment(p,blob,from,to,signal,report,state={}){
        const context=state.jobId||state.ambiguous||state.terminal?{}:await asrAudioContext(p,blob,signal);
        context.traceId=state.traceId;
        const result=await requestAsrResult(p,context,signal,report,state);asrCheck(signal);const spec=p.polling?p.requests?.status:p.requests?.asr;
        try{return asrTimestampCues(result,from,to,spec?.timeUnit,spec?.cueFields);}
        catch(error){error.code='ASR_RESULT_INVALID';error.retryable=false;throw error;}
    }
    // VAD only selects boundaries: never discard audio or compress its timeline.
    const asrVadVersion='silero-v5-ort-1.20.1-boundary-v1';
    let asrOrtPromise=null;
    async function asrLoadOrt(){
        if(!asrOrtPromise)asrOrtPromise=(async()=>{
            const runtime=await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.wasm.min.mjs');
            runtime.env.wasm.numThreads=1;runtime.env.wasm.proxy=false;
            runtime.env.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
            return runtime;
        })().catch(e=>{asrOrtPromise=null;throw e;});
        return asrOrtPromise;
    }
    function asrRmsScores(pcm){
        const scores=new Float32Array(Math.ceil(pcm.length/512));
        for(let i=0;i<scores.length;i++){const from=i*512,to=Math.min(pcm.length,from+512);let energy=0;for(let j=from;j<to;j++)energy+=pcm[j]*pcm[j];scores[i]=Math.sqrt(energy/(to-from))>=0.012?1:0;}
        return scores;
    }
    async function asrSileroScores(pcm,signal,report,load=asrLoadOrt){
        asrCheck(signal);report('Đang tải Silero VAD / WASM…');
        const ort=await load();asrCheck(signal);report('WASM runtime đã tải; đang mở model Silero');
        const session=await ort.InferenceSession.create('https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@0.0.24/dist/silero_vad_v5.onnx',{executionProviders:['wasm']});
        try{
            asrCheck(signal);report('Silero session sẵn sàng');const scores=new Float32Array(Math.ceil(pcm.length/512));let state=new ort.Tensor('float32',new Float32Array(256),[2,1,128]);
            const sr=new ort.Tensor('int64',BigInt64Array.of(16000n),[]);
            try{
                for(let i=0;i<scores.length;i++){
                    asrCheck(signal);const frame=new Float32Array(512);frame.set(pcm.subarray(i*512,(i+1)*512));
                    const input=new ort.Tensor('float32',frame,[1,512]);let output;
                    try{output=await session.run({input,state,sr});asrCheck(signal);scores[i]=output.output.data[0];if(!Number.isFinite(scores[i]))throw Error('Silero trả xác suất không hợp lệ');state.dispose?.();state=output.stateN;output.stateN=null;}
                    finally{input.dispose?.();output?.output?.dispose?.();output?.stateN?.dispose?.();}
                    if(i%64===0){report('Silero VAD '+Math.floor(100*i/Math.max(1,scores.length))+'%');await new Promise(resolve=>setTimeout(resolve,0));}
                }
                report('Silero VAD hoàn thành');return scores;
            }finally{state.dispose?.();sr.dispose?.();}
        }finally{await session.release();}
    }
    function asrQuietCut(scores,from,to){
        // Prefer a >= 320 ms quiet run in the final 20% of each chunk.
        const min=Math.ceil((from+(to-from)*0.8)/512),max=Math.floor(to/512);
        let best=0,run=0;
        for(let i=min;i<max;i++){if(scores[i]<0.35){run++;if(run>=10)best=(i-4)*512;}else run=0;}
        return best>from&&best<=to?best:to;
    }
    function asrPlanChunks(samples,seconds,scores=null,startupSeconds=0,position=0){
        const size=Math.max(1,Math.round(seconds*16000)),chunks=[];
        // Only a fresh plan is partitioned. Keep one second of lead-in at a mid-video start.
        const play=Math.min(samples-1,Math.max(0,Math.floor(position*16000)));
        const anchor=startupSeconds>0&&play>=32000?play-16000:0;
        let from=0;while(from<samples){
            let length=from===anchor&&startupSeconds>0?Math.min(size,Math.round(startupSeconds*16000)):size;
            if(from<anchor){
                const left=anchor-from;
                length=left<=size?left:left-size<32000?Math.ceil(left/2):size;
            }
            let to=Math.min(samples,from+length);
            if(scores&&to<samples&&to!==anchor){
                to=asrQuietCut(scores,from,to);
            }
            chunks.push({from,to});from=to;
        }return chunks;
    }
    async function asrVadPlan(pcm,chunk,mode,signal,report,startupSeconds=0,position=0){
        if(mode==='off')return asrPlanChunks(pcm.length,chunk,null,startupSeconds,position);
        if(mode==='rms'){asrCheck(signal);return asrPlanChunks(pcm.length,chunk,asrRmsScores(pcm),startupSeconds,position);}
        try{return asrPlanChunks(pcm.length,chunk,await asrSileroScores(pcm,signal,report),startupSeconds,position);}
        catch(e){asrCheck(signal);throw Error('Silero VAD không chạy được: '+String(e.message||e)+' · Chọn RMS hoặc Tắt trong Buffer');}
    }
    function asrWindowIndices(plan,position,ahead){
        const from=Math.max(0,position)*16000,to=(Math.max(0,position)+ahead)*16000;
        return plan.map((c,i)=>({c,i})).filter(({c})=>c.to>from&&c.from<to).map(({i})=>i);
    }
    function asrRestoreParts(plan,checkpoint){
        const parts=new Map();if(!checkpoint)return parts;
        if(Array.isArray(checkpoint.parts)){for(const x of checkpoint.parts)if(Number.isInteger(x.index)&&plan[x.index]&&Array.isArray(x.cues))parts.set(x.index,x.cues);return parts;}
        const next=checkpoint.complete?plan.length:Math.min(plan.length,checkpoint.next||0);
        for(let i=0;i<next;i++)parts.set(i,(checkpoint.cues||[]).filter(c=>c.start>=plan[i].from/16000&&c.start<plan[i].to/16000));
        return parts;
    }
    function asrCoverage(plan,parts,position){
        const t=Math.max(0,position)*16000;let end=t,covered=0;
        for(let i=0;i<plan.length;i++){const c=plan[i];if(parts.has(i)){covered+=c.to-c.from;if(c.from<=end&&c.to>end)end=c.to;}}
        return {ahead:(end-t)/16000,covered:covered/16000};
    }
    function asrPartCues(parts){
        return [...parts].sort((a,b)=>a[0]-b[0]).flatMap(([index,cues])=>cues.map((c,i)=>({...c,id:index+':'+i})));
    }
    function asrRestoreJobs(plan,checkpoint,parts=new Map()){
        const jobs=new Map();
        for(const item of checkpoint?.jobs||[]){
            if(!Number.isInteger(item.index)||!plan[item.index]||parts.has(item.index))continue;
            const jobId=['string','number'].includes(typeof item.jobId)?String(item.jobId):'';
            if(jobId.length>512||!jobId&&!item.ambiguous&&!item.submittedAt)continue;
            jobs.set(item.index,{jobId,acceptedAt:Number(item.acceptedAt)||0,submittedAt:Number(item.submittedAt)||0,deadlineAt:Number(item.deadlineAt)||0,ambiguous:!!item.ambiguous||!jobId&&!!item.submittedAt,terminal:!!item.terminal,terminalMessage:String(item.terminalMessage||'').slice(0,500),expired:!!item.expired});
        }return jobs;
    }
    function asrFailureState(previous,error,kind,now=Date.now()){
        const count=previous?.count||0;
        if(kind==='abort')return previous||null;
        if(kind==='cooldown'||error?.code==='SERVICE_COOLDOWN')return {count,until:error.retryAt??now+1000,blocked:!!error.blocked,error};
        const next=count+1,blocked=kind==='permanent'||error.retryable===false||next>=3;
        return {count:next,until:blocked?Infinity:now+Math.min(60000,5000*next),blocked,error};
    }
    async function asrProcessPart(pcm,plan,index,p,signal,report,state={}){
        asrCheck(signal);if(!p)throw Error('Chưa chọn model ASR');
        const {from,to}=plan[index],name='Đoạn '+(index+1)+' · '+(from/16000).toFixed(1)+'–'+(to/16000).toFixed(1)+'s';
        const traceId=typeof traceBegin==='function'?traceBegin({kind:'asr',scope:'job',metric:state.jobId?'resume':'segment',name,provider:p,phase:'local',audioSeconds:state.jobId?undefined:(to-from)/16000}):null;
        state.traceId=traceId;
        try{
            report('ASR '+(index+1)+'/'+plan.length+' · '+(from/16000).toFixed(1)+'–'+(to/16000).toFixed(1)+'s · '+p.displayName+' · model '+p.model);
            const blob=state.jobId||state.ambiguous||state.terminal?null:asrWav(pcm.windowPcm||pcm.subarray(from,to)),cues=await asrRequestSegment(p,blob,from,to,signal,text=>report('#'+(index+1)+' '+text),state);
            if(typeof traceEnd==='function')traceEnd(traceId,'success');return cues;
        }catch(error){
            if(typeof traceEnd==='function')traceEnd(traceId,error.name==='AbortError'?'abort':error.code==='SERVICE_COOLDOWN'?'deferred':'error',{error:serviceRedact(error.message||String(error),p),status:error.status});
            // Preserve error classification and the accepted remote job handle.
            error.message=serviceRedact(error.message||String(error),p);throw error;
        }finally{delete state.traceId;}
    }
    // One dispatcher, woken by the existing runtime and request completions.
    function asrDispatch(job){
        if(!job?.pump||job.controller.signal.aborted)return;job.pump();
    }

    let asrJob=null,asrGeneratedTrack=null,asrLastStatus='Chưa bắt đầu';
    function asrBufferSnapshot(){
        const track=asrTrackFor(videoKey()),duration=Number(mediaInfo?.duration)||0,position=video?.currentTime||0;
        const plan=asrJob?.plan||track?.plan||[],parts=asrJob?.parts||new Map((track?.done||[]).map(i=>[i,true]));
        const coverage=asrCoverage(plan,parts,position),failures=[...(asrJob?.failed?.values()||[])],blocked=failures.filter(x=>x.blocked).length;
        return {...coverage,duration,cues:track?.cues.length||0,complete:!!track?.complete,running:!!asrJob,pending:asrJob?.pending?.size||0,target:asrAheadSeconds(),plan,done:[...parts.keys()],inflight:[...(asrJob?.pending?.keys()||[])],failed:failures.length,blocked,state:blocked?'error':asrJob?.pending?.size?'busy':asrJob?'ready':'idle'};
    }
    function asrTrackFor(key){return asrGeneratedTrack?.identity===key?asrGeneratedTrack:null;}
    function cancelAsr(clear=false){asrJob?.controller.abort();if(clear)asrGeneratedTrack=null;}
    function asrReport(text){
        text=String(text).replace(/https?:\/\/[^\s]+/gi,'[URL]').replace(/(Bearer\s+)[\w.+/~=-]+/gi,'$1[redacted]').slice(0,500);
        const changed=text!==asrLastStatus;asrLastStatus=text;
        for(const id of ['wvAsrStatus','wvAsrBufferStatus']){const out=$?.(id);if(out)out.textContent=text;}
        if(changed&&typeof traceEvent==='function')traceEvent({kind:'asr',level:/^Lỗi| lỗi |thất bại|Chưa xác định/.test(text)?'error':'info',message:text,provider:asrJob?.provider});
    }
    function asrChunkSeconds(){try{return Math.max(5,Math.min(120,Number(localStorage.getItem('wv-asr-chunk'))||30));}catch{return 30;}}
    function asrAheadSeconds(){try{return Math.max(30,Math.min(600,Number(localStorage.getItem('wv-asr-ahead'))||180));}catch{return 180;}}
    function asrParallel(){try{return Math.max(1,Math.min(8,Math.round(Number(localStorage.getItem('wv-asr-parallel'))||4)));}catch{return 4;}}
    function asrVadMode(){try{const mode=localStorage.getItem('wv-asr-vad');return ['off','rms','silero'].includes(mode)?mode:'off';}catch{return 'off';}}
    function refreshAsrOptions(change){
        const models=serviceProviders('asr').filter(p=>p.requests?.asr),select=$('wvAsrPrimary');if(!select)return;
        let value=select.value;if(!select.options.length)try{value=localStorage.getItem('wv-asr-primary')||'';}catch{}
        select.replaceChildren(new Option('Chưa chọn',''),...models.map(p=>new Option(p.displayName,p.id)));select.value=models.some(p=>p.id===value)?value:'';
        if(change&&(value!==select.value||change.changed.has(value))&&subtitleSourceMode==='asr')applySubtitleSource('asr');
    }
    function retryAsr(){
        const p=serviceProviderFor($('wvAsrPrimary')?.value);
        if(p&&typeof resetServiceHealth==='function'){resetServiceHealth(p.id);resetServiceHealth((p.modelId||p.id)+'::status');}
        if(typeof serviceProblemClear==='function')serviceProblemClear('asr',p);
        if(asrJob?.retry){asrJob.retry();return;}
        return startAsr({retry:true});
    }
    async function startAsr(options={}){
        if(asrJob){asrReport('ASR đang chạy');return;}if(subtitleSourceMode!=='asr'){asrReport('Chưa áp dụng nguồn ASR API');return;}
        const key=videoKey(),controller=new AbortController(),signal=controller.signal,job={key,controller};asrJob=job;
        const valid=()=>asrJob===job&&!signal.aborted&&videoKey()===key&&subtitleSourceMode==='asr';
        const check=()=>{asrCheck(signal);if(!valid())throw Object.assign(Error('Video hoặc nguồn đã đổi'),{name:'AbortError'});};
        const report=text=>{if(valid())asrReport(text);};
        const button=$('wvAsrStart'),cancel=$('wvAsrCancel');if(button)button.disabled=true;if(cancel)cancel.disabled=false;
        let firstCue,prepare,sourceTrace;let write=Promise.resolve();asrReport('Bắt đầu phiên ASR');
        try{
            const primary=serviceProviderFor($('wvAsrPrimary')?.value);job.provider=primary;
            if(primary?.kind!=='asr'||!primary.requests?.asr)throw Object.assign(Error('Chọn model ASR'),{retryable:false});
            const chunk=asrChunkSeconds(),vad=asrVadMode();
            report('Model '+primary.displayName+' · model '+primary.model+' · VAD '+vad+' · tối đa '+chunk+' giây/đoạn');
            report('Đang xác định video…');const info=mediaInfo?.key===key?mediaInfo:await siteAdapter.getMedia(valid);check();
            if(mediaInfo?.key!==key)mediaInfo={...info,key};
            report('Video '+Math.round(info.duration)+' giây');
            if(!Number.isFinite(info.duration)||info.duration<=0)throw Object.assign(Error('Thời lượng video không hợp lệ'),{retryable:false});
            // Retain the existing single-model signature: old exact plans stay resumable.
            // A legacy checkpoint with multiple models has unknown provenance and is not reused.
            const sourceKey=asrSourceKey(info);let signature=JSON.stringify([sourceKey,'api-v1',[[primary.id,primary.revision]],chunk,info.duration,...(vad==='off'?[]:[vad,asrVadVersion])]);
            let checkpoint=await asrCacheAccess('progress');check();
            if(checkpoint?.signature!==signature){
                // A changed chunk preference must not orphan accepted or uncertain submissions.
                let prior;
                try{prior=JSON.parse(checkpoint?.signature||'null');}catch{}
                const next=JSON.parse(signature);
                if(Array.isArray(prior)&&prior[0]===sourceKey&&prior[1]===next[1]&&JSON.stringify(prior[2])===JSON.stringify(next[2])&&prior[4]===info.duration&&checkpoint.jobs?.some(x=>x.jobId||x.submittedAt||x.ambiguous)){
                    signature=checkpoint.signature;
                    report('Giữ kế hoạch cũ để tiếp tục job đã gửi');
                }else checkpoint=null;
            }
            const validPlan=(plan,samples)=>Array.isArray(plan)&&plan.length&&plan[0].from===0&&plan.at(-1).to===samples&&plan.every((x,i)=>Number.isInteger(x.from)&&Number.isInteger(x.to)&&x.to>x.from&&x.from===(i?plan[i-1].to:0));
            if(!checkpoint?.complete&&!confirm('Gửi audio trong cửa sổ ASR tới '+primary.displayName+'? Có thể phát sinh phí API.')){report('Đã hủy xác nhận upload');return;}
            if(typeof traceBegin==='function'){
                firstCue=traceBegin({kind:'asr',provider:primary,scope:'job',metric:checkpoint?.parts?.some(x=>x.cues?.length)||checkpoint?.cues?.length?'cachedCue':'firstCue',name:'Tới phụ đề đầu tiên',phase:'local'});
                prepare=traceBegin({kind:'local',name:'Chuẩn bị audio ASR',phase:'local'});
            }
            let plan=checkpoint?.plan,pcm=null,reader=null,dash=!!checkpoint?.dash;
            if(checkpoint&&!validPlan(plan,checkpoint.samples)&&checkpoint.jobs?.length)
                throw Object.assign(Error('Checkpoint hỏng. Dừng để tránh gửi trùng job ASR.'),{retryable:false});
            if(!checkpoint?.complete||!validPlan(plan,checkpoint.samples)){
                let source;
                if(!checkpoint&&info.bvid&&info.cid){
                    source=await asrResolveAudio(info,signal,prepare);check();
                    if(source.indexEnd){
                        reader=await asrDashOpen(source,info.duration,signal,prepare);check();
                        dash=true;
                        plan=asrPlanChunks(reader.samples,vad==='off'?chunk:chunk*.8,null,Math.min(6,chunk),video?.currentTime||0);
                    }
                }
                if(dash){
                    report('ASR theo timeline DASH · '+plan.length+' đoạn · tải theo vị trí phát');
                }else{
                    if(info.duration>ASR_MAX_SECONDS)throw Object.assign(Error('Nguồn thiếu chỉ mục DASH tương thích. Giải mã toàn tệp chỉ hỗ trợ tối đa 10 phút.'),{retryable:false});
                    const cached=await asrCacheAccess('audio');check();let blob=cached?.key===sourceKey?cached.blob:null;
                    if(blob)report('Dùng audio cache '+(blob.size/1048576).toFixed(1)+' MiB');
                    if(!blob){
                        if(typeof traceBegin==='function')sourceTrace=traceBegin({parentId:prepare,kind:'media',name:'Tìm và tải audio nguồn',phase:'request'});
                        report('Đang tìm audio nguồn…');source??=await asrResolveAudio(info,signal,sourceTrace);check();blob=await asrDownloadAudio(source,signal,n=>report('Tải audio '+(n/1048576).toFixed(1)+' MiB'),report,sourceTrace);check();
                        if(sourceTrace){traceEnd(sourceTrace,'success',{bytes:blob.size});sourceTrace=null;}
                        await asrCacheAccess('audio',{key:sourceKey,blob});check();
                    }
                    const decodeTrace=typeof traceBegin==='function'?traceBegin({parentId:prepare,kind:'local',name:'Giải mã PCM 16 kHz',phase:'local'}):null;
                    report('Đang giải mã PCM 16 kHz…');
                    try{pcm=await asrDecodeAudio(blob,signal);check();if(typeof traceEnd==='function')traceEnd(decodeTrace,'success');}
                    catch(error){if(typeof traceEnd==='function')traceEnd(decodeTrace,error.name==='AbortError'?'abort':'error',{error:error.message});throw error;}
                    report('PCM sẵn sàng: '+(pcm.length/16000).toFixed(1)+' giây');
                    if(checkpoint?.jobs?.length&&(!validPlan(plan,pcm.length)||checkpoint.samples!==pcm.length))
                        throw Object.assign(Error('Audio hoặc ranh giới đoạn đã thay đổi. Dừng để tránh gửi trùng job ASR.'),{retryable:false});
                    if(checkpoint?.samples!==pcm.length)checkpoint=null;
                    plan=checkpoint?.plan;
                    if(!validPlan(plan,pcm.length)){
                        checkpoint=null;const vadTrace=typeof traceBegin==='function'?traceBegin({parentId:prepare,kind:'local',name:vad==='off'?'Chia đoạn ASR':'VAD '+vad,phase:'local'}):null;
                        try{plan=await asrVadPlan(pcm,chunk,vad,signal,report,Math.min(6,chunk),video?.currentTime||0);check();if(typeof traceEnd==='function')traceEnd(vadTrace,'success');}
                        catch(error){if(typeof traceEnd==='function')traceEnd(vadTrace,error.name==='AbortError'?'abort':'error',{error:error.message});throw error;}
                    }
                }
            }
            if(prepare){traceEnd(prepare,'success');prepare=null;tracePhase(firstCue,'execute');}
            const parts=asrRestoreParts(plan,checkpoint),pending=new Map(),failed=new Map(),remote=asrRestoreJobs(plan,checkpoint,parts);
            for(const item of checkpoint?.failures||[]){if(Number.isInteger(item.index)&&plan[item.index]&&!parts.has(item.index))failed.set(item.index,{count:Math.max(0,Number(item.count)||0),until:item.blocked?Infinity:Number(item.until)||0,blocked:!!item.blocked,error:Object.assign(Error(String(item.message||'ASR lỗi')), {code:item.code,retryable:!item.blocked})});}
            Object.assign(job,{plan,parts,pending,failed,remote});
            let revision=0,idle='',adaptiveLimit=1,successes=0,firstSuccess=parts.size>0;
            if(firstSuccess)adaptiveLimit=Math.min(2,asrParallel());
            const publish=()=>{
                check();const items=asrPartCues(parts);
                asrGeneratedTrack={uid:'api-asr:'+primary.id,revision:signature+':live:'+Array.from(parts.keys()).sort((a,b)=>a-b).join(',')+':'+(++revision),asrSignature:signature,identity:key,generatedAsr:true,lan:'und',lan_doc:primary.displayName,source:'ASR API',cues:items,plan,done:[...parts.keys()],complete:parts.size===plan.length};
                if(items.length){
                    if(firstCue){traceEnd(firstCue,'success');firstCue=null;}
                    scheduleSubtitleDiscovery(0);
                }
                const coverage=asrCoverage(plan,parts,video?.currentTime||0);report('Buffer ASR: trước '+Math.floor(coverage.ahead)+'s · tổng '+Math.floor(coverage.covered)+'s · '+items.length+' cue');
            };
            const save=()=>{
                const jobs=[...remote].filter(([index])=>!parts.has(index)).map(([index,state])=>({index,jobId:state.jobId||'',acceptedAt:state.acceptedAt||0,submittedAt:state.submittedAt||0,deadlineAt:state.deadlineAt||0,ambiguous:!!state.ambiguous,terminal:!!state.terminal,terminalMessage:state.terminalMessage||'',expired:!!state.expired}));
                const failures=[...failed].map(([index,state])=>({index,count:state.count,until:Number.isFinite(state.until)?state.until:0,blocked:state.blocked,code:state.error?.code,message:serviceRedact(state.error?.message||'',primary)}));
                const snapshot={signature,dash,samples:plan.at(-1).to,plan:plan.map(x=>({...x})),parts:[...parts].map(([index,cues])=>({index,cues})),jobs,failures,complete:parts.size===plan.length};
                write=write.then(async()=>{
                    const saved=await asrCacheAccess('progress',snapshot);
                    if(!saved&&!job.storageWarning){job.storageWarning=true;report('Không lưu được checkpoint trên đĩa. Giữ tab mở để tiếp tục ASR.');}
                });return write;
            };
            // Serialize local range/decode work while remote jobs run concurrently.
            let loading=null;
            const planVad=JSON.parse(signature)[5]||'off';
            async function runPart(index,state){
                if(!dash||state.jobId||state.ambiguous||state.terminal)
                    return asrProcessPart(pcm,plan,index,primary,signal,report,state);
                const local=new AbortController(),abort=()=>local.abort();
                signal.addEventListener('abort',abort,{once:true});loading={index,abort};
                let windowPcm;
                try{
                    if(!reader){
                        const source=await asrResolveAudio(info,local.signal);
                        if(!source.indexEnd)throw Error('Thiếu chỉ mục DASH để tiếp tục');
                        reader=await asrDashOpen(source,info.duration,local.signal);
                    }
                    if(reader.samples!==plan.at(-1).to)throw Error('Timeline DASH đã thay đổi');
                    const part=plan[index],next=plan[index+1];
                    windowPcm=await asrDashWindow(reader,part.from,part.to,local.signal,report);
                    asrCheck(local.signal);check();
                    if(planVad!=='off'&&!part.fixed&&next&&!next.fixed&&!parts.has(index+1)&&!remote.has(index+1)){
                        const trace=typeof traceBegin==='function'?traceBegin({kind:'local',phase:'vad',name:'VAD '+planVad}):null;
                        try{
                            const scores=planVad==='rms'?asrRmsScores(windowPcm):await asrSileroScores(windowPcm,local.signal,report);
                            asrCheck(local.signal);check();
                            const cut=asrQuietCut(scores,0,windowPcm.length);
                            if(cut<windowPcm.length){
                                next.from=part.to=part.from+cut;
                                windowPcm=windowPcm.subarray(0,cut);
                            }
                            if(trace)traceEnd(trace,'success');
                        }catch(error){if(trace)traceEnd(trace,local.signal.aborted?'abort':'error',{error:error.message});throw error;}
                    }
                    asrCheck(local.signal);check();
                    part.fixed=true;
                    if(!asrWindowIndices(plan,video?.currentTime||0,asrAheadSeconds()).includes(index))throw Object.assign(Error('Đã tua'),{name:'AbortError'});
                }catch(error){
                    if(error.status===403||error.status===410)reader=null;
                    if(local.signal.aborted)asrCheck(local.signal);
                    throw error;
                }finally{loading=null;signal.removeEventListener('abort',abort);}
                const task=asrProcessPart({windowPcm},plan,index,primary,signal,report,state);
                asrDispatch(job);
                return task;
            }
            job.retry=()=>{
                for(const [index,state] of remote){if(pending.has(index))continue;if(state.ambiguous||state.terminal)remote.delete(index);else{state.expired=false;state.deadlineAt=0;}}
                for(const index of failed.keys())if(!pending.has(index))failed.delete(index);
                idle='';report('Thử lại ASR · giữ đoạn hoàn thành và job đã nhận');void save();asrDispatch(job);
            };
            if(options?.retry===true)job.retry();
            else for(const [index,failure] of failed)if(failure.blocked&&typeof serviceProblem==='function'){
                const route=remote.get(index)?.jobId?{...primary,id:(primary.modelId||primary.id)+'::status',modelId:primary.modelId||primary.id}:primary;
                serviceProblem('asr',route,failure.error);
            }
            publish();report('ASR Live · '+asrAheadSeconds()+'s trước playhead · tối đa '+Math.min(asrParallel(),primary.limits?.concurrency||2)+' job · ưu tiên đoạn đầu ngắn');
            if(parts.size===plan.length){report('ASR cache hoàn thành');if(typeof serviceProblemClear==='function')serviceProblemClear('asr',primary);return;}
            await new Promise((resolve,reject)=>{
                const onAbort=()=>finish(Object.assign(Error('ASR đã hủy'),{name:'AbortError'}));
                let settled=false;
                function finish(error){if(settled)return;settled=true;job.pump=null;job.retry=null;signal.removeEventListener('abort',onAbort);error?reject(error):resolve();}
                signal.addEventListener('abort',onAbort,{once:true});
                job.pump=()=>{
                    if(settled)return;if(!valid()){onAbort();return;}
                    if(parts.size===plan.length&&!pending.size){finish();return;}
                    const wanted=asrWindowIndices(plan,video?.currentTime||0,asrAheadSeconds()),limit=Math.min(asrParallel(),adaptiveLimit,Math.max(1,primary.limits?.concurrency||2)),needsAction=[...failed.values()].some(f=>f.blocked);
                    if(loading&&!wanted.includes(loading.index))loading.abort();
                    let waiting='';
                    const firstGap=wanted.find(i=>!parts.has(i)),headWaiting=(failed.get(firstGap)?.until||0)>Date.now();
                    // Accepted jobs keep their handles across seek/retry; only missing parts POST.
                    for(const index of wanted){
                        if(pending.size>=limit)break;
                        if(parts.has(index)||pending.has(index))continue;
                        const failure=failed.get(index);if(failure?.blocked){waiting='ASR cần xử lý lỗi · nhấn Thử lại hoặc Đổi model';continue;}
                        if((failure?.until||0)>Date.now()){waiting='ASR chờ thử lại';continue;}
                        const state=remote.get(index)||{};
                        if(loading&&!state.jobId)continue;
                        if(headWaiting&&!state.jobId&&!needsAction)continue;
                        if(needsAction&&!state.jobId){waiting='ASR cần xử lý lỗi · nhấn Thử lại hoặc Đổi model';continue;}
                        const route=state.jobId?{...primary,id:(primary.modelId||primary.id)+'::status',modelId:primary.modelId||primary.id}:primary,health=serviceHealthStatus(route);
                        if(!health.available){waiting='ASR chờ dịch vụ · '+health.label;if(typeof serviceProblem==='function')serviceProblem('asr',route,serviceUnavailableError(route));continue;}
                        idle='';state.onChange=save;remote.set(index,state);
                        const task=runPart(index,state).then(async cues=>{
                            check();parts.set(index,cues);failed.delete(index);remote.delete(index);
                            if(!firstSuccess){firstSuccess=true;adaptiveLimit=Math.min(2,asrParallel());}
                            else if(++successes>=3){successes=0;adaptiveLimit=Math.min(asrParallel(),adaptiveLimit+1);}
                            if(!failed.size&&typeof serviceProblemClear==='function'){serviceProblemClear('asr',primary);serviceProblemClear('asr',(primary.modelId||primary.id)+'::status');}publish();await save();
                        }).catch(async error=>{
                            if(!valid())return;
                            const errorRoute=state.jobId?{...primary,id:(primary.modelId||primary.id)+'::status',modelId:primary.modelId||primary.id}:primary;
                            const kind=typeof serviceErrorKind==='function'?serviceErrorKind(error,errorRoute):error.name==='AbortError'?'abort':error.code==='SERVICE_COOLDOWN'?'cooldown':error.retryable===false?'permanent':'transient';
                            if(kind==='abort')return;
                            const failure=asrFailureState(failed.get(index),error,kind);if(failure)failed.set(index,failure);
                            if(typeof serviceProblem==='function')serviceProblem('asr',errorRoute,failure?.blocked&&kind==='transient'?Object.assign(Error(error.message+' · Đã thử 3 lần'),error,{code:'RETRY_EXHAUSTED',retryable:false}):error);
                            if(kind==='cooldown')report('Đoạn '+(index+1)+' chờ dịch vụ; giữ số lần thử');
                            else{if(kind==='transient'){successes=0;adaptiveLimit=Math.max(1,Math.floor(adaptiveLimit/2));}report('Đoạn '+(index+1)+' lỗi '+failure.count+'/3: '+serviceRedact(error.message||String(error),primary)+(failure.blocked?' · Nhấn Thử lại hoặc Đổi model':''));}
                            await save();
                        }).finally(()=>{pending.delete(index);delete state.onChange;if(valid())asrDispatch(job);});
                        pending.set(index,task);
                    }
                    if(!pending.size){const text=wanted.every(i=>parts.has(i))?'ASR đủ cửa sổ · chờ playhead':waiting||'ASR chờ thử lại';if(text!==idle){idle=text;report(text);}}
                };
                asrDispatch(job);
            });
            await write;check();report('ASR hoàn thành toàn bộ video');
        }catch(error){
            if(asrJob===job&&videoKey()===key&&subtitleSourceMode==='asr'&&$('wvAsrPrimary')?.value===job.provider?.id){
                if(signal.aborted||error.name==='AbortError')asrReport('Đã dừng ASR; giữ checkpoint');
                else{asrReport('Lỗi ASR: '+serviceRedact(String(error.message||error),job.provider||{}));if(typeof serviceProblem==='function')serviceProblem('asr',job.provider,error);}
            }
        }finally{
            // An aborted submit may still be persisting the server's ID or an unknown outcome.
            if(job.pending?.size)await Promise.allSettled([...job.pending.values()]);
            await write;
            for(const id of [sourceTrace,prepare,firstCue])if(id)traceEnd(id,signal.aborted?'abort':job.plan&&job.parts.size===job.plan.length?'deferred':'error');
            if(asrJob===job){asrJob=null;if(button)button.disabled=false;if(cancel)cancel.disabled=true;}}
    }

    function trackLanguage(t){return t?.overrideLang||t?.detectedLang||normalizeLanguage(t?.lan);}
    function trackLabel(t,i){const lang=trackLanguage(t),name=t.lan_doc||'Phụ đề '+(i+1);return name+' · '+languageName(lang)+' ('+lang+')'+(t.source?' · '+t.source:'');}
    function subtitleTrackKey(t){return t?.uid||t?.subtitle_url||String(t?.id??'')+'|'+(t?.source||'')+'|'+(t?.lan||'')+'|'+(t?.lan_doc||'');}
    function subtitleTrackRevision(t){return String(t?.revision??'');}
    function preferredSubtitleIndex(items){
        let preferred='';try{preferred=localStorage.getItem('wv-source-language-preference')||'';}catch{}
        let best=0,score=-1;
        items.forEach((t,i)=>{const lang=trackLanguage(t),n=(preferred&&lang===preferred?1000:0)+(t.native?.mode==='showing'?200:0)+(t.default?100:0)+(siteAdapter.id==='bilibili'&&/^zh/.test(lang)?20:0);if(n>score){best=i;score=n;}});
        return best;
    }
    // Append only immutable raw cue prefixes; never rebuild or invalidate earlier speech.
    function asrAppendTrack(track,previous){
        if(!track?.generatedAsr||!previous?.generatedAsr||track.asrSignature!==previous.asrSignature||!verified||verified.key!==videoKey()||verified.trackId!==subtitleTrackKey(track)||loadedTrackRevision!==subtitleTrackRevision(previous)||subtitleLoadToken)return false;
        const old=previous.cues,newCues=track.cues;
        if(newCues.length<old.length||old.some((c,i)=>c.start!==newCues[i].start||c.end!==newCues[i].end||c.text!==newCues[i].text)){
            // A seek may fill a hole before already loaded cues. Rebuild the sorted track
            // via loadTrack; do not append out-of-order and corrupt context indices.
            return false;
        }
        const limit=Number(mediaInfo?.duration)||Infinity;
        const added=newCues.slice(old.length).filter(c=>Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.end>c.start&&c.text&&c.start>=0&&c.start<limit&&c.end<=limit+2).map(c=>({...c,end:Math.min(limit,c.end)}));
        if(added.length&&segments.length&&added[0].start<segments.at(-1).start)return false;
        for(const c of added)segments.push(c);
        const speech=buildSentences(added);for(const c of speech){c.contextIndex=sentences.length;sentences.push(c);}
        if($('skipMusic').checked)skippedMusic+=added.filter(c=>isMusicCue(c.text)).length;
        loadedTrackRevision=subtitleTrackRevision(track);
        bufferEnd=-1;nextTranslation=nextAudio=nextCaption=0;wake();return true;
    }
    async function loadTrack(i,options={}) {
        const track=tracks[i],key=videoKey();
        if(!track)return false;
        if(subtitleLoadToken&&selectedTrackId===subtitleTrackKey(track)&&mediaInfo?.key===key)return false;
        $('tracks').value=String(i);selectedTrackId=subtitleTrackKey(track);
        if(options.automatic!==true){const lang=trackLanguage(track);if(lang!=='und')try{localStorage.setItem('wv-source-language-preference',lang);}catch{}}
        const token=++generation;subtitleLoadToken=token;restoreNativeCaptions();verified=null;$('verified').textContent='Đang xác minh — TTS khóa';
        invalidateTranslation();stop();last=-1;segments=[];sentences=[];cursor=0;
        if(overlay){overlay.textContent='';overlay.style.display='none';}
        try{
            status('Đang tải phụ đề...');const info=mediaInfo;
            if(!info||info.key!==key)throw Error('Subtitle identity mismatch');
            const cues=(track.externalApi||track.generatedAsr)?(track.identity===key?track.cues:[]):await siteAdapter.getCues(track,info);
            if(token!==generation||key!==videoKey())return false;
            segments=cues.filter(s=>Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>s.start&&s.text).sort((a,b)=>a.start-b.start);
            const rawCount=segments.length,duration=Number(info.duration),limit=Number.isFinite(duration)&&duration>0?duration:Infinity;
            const outside=segments.filter(c=>c.end<=0||c.start>=limit||c.start< -2||c.end>limit+2).length;
            if(!rawCount||outside/rawCount>0.2){segments=[];throw Error(`Timeline không hợp lệ: ${outside}/${rawCount} cue ngoài phạm vi, video ${duration}s`);}
            segments=segments.filter(c=>c.end>0&&c.start<limit&&c.start>=-2&&c.end<=limit+2).map(c=>({...c,start:Math.max(0,c.start),end:Math.min(limit,c.end)})).filter(c=>c.end>c.start);
            if(!segments.length)throw Error('Timeline không hợp lệ: không còn cue hợp lệ');
            if(trackLanguage(track)==='und'){const guess=inferSubtitleLanguage(segments);if(guess!=='und')track.detectedLang=guess;}
            refreshTrackUI();loadedTrackRevision=subtitleTrackRevision(track);verified={key,trackId:selectedTrackId};
            $('verified').textContent=`Đã xác minh | ${track.source} | ${siteAdapter.id}`;
            loadVoices();rebuildSpeech();nextTranslation=nextAudio=nextCaption=0;syncNativeCaptions();wake();return true;
        }catch(e){if(token===generation){status(e.message);$('verified').textContent='Chưa tải được phụ đề';}return false;}
        finally{if(subtitleLoadToken===token)subtitleLoadToken=0;}
    }

    let subtitleSourceMode='soft';
    try{const saved=localStorage.getItem('wv-subtitle-source');if(['soft','api','asr'].includes(saved))subtitleSourceMode=saved;}catch{}
    function applySubtitleSource(mode){
        if(!['soft','api','asr'].includes(mode))return;
        subtitleSourceMode=mode;try{localStorage.setItem('wv-subtitle-source',mode);}catch{}
        reset();scheduleSubtitleDiscovery(0);
    }
    async function analyze(options={}) {
        if(busy||subtitleLoadToken)return false;
        const automatic=options?.automatic===true, key=videoKey();
        if(mediaInfo?.key!==key)reset();
        busy=true;$('load').disabled=true;const run=++analysisSequence,token=generation;
        const valid=()=>run===analysisSequence&&token===generation&&key===videoKey();
        try{
            const info=mediaInfo?.key===key?mediaInfo:await siteAdapter.getMedia(valid);
            if(!valid())return false;
            $('contextMeta').textContent=[info.title,...(info.tags||[])].join(' | ');
            mediaInfo={...info,key};$('media').textContent=siteAdapter.describe(info);
            if(!automatic||!verified)status('Đang tìm phụ đề...');
            let found=[];
            if(subtitleSourceMode==='soft')found=await siteAdapter.getTracks(info,{key,valid,allowApi:$('api').checked,automatic});
            else if(subtitleSourceMode==='api'){const external=await externalSubtitleTrack(info,key,valid,!automatic);if(external)found=[external];}
            else if(subtitleSourceMode==='asr'){const generated=typeof asrTrackFor==='function'?asrTrackFor(key):null;if(generated)found=[generated];}
            if(!valid())return false;
            const old=new Map(tracks.map(t=>[subtitleTrackKey(t),t]));
            const previous=selectedTrackId||subtitleTrackKey(tracks[Number($('tracks').value)]);
            const unique=new Map();
            for(const raw of found){const id=subtitleTrackKey(raw);if(unique.has(id))continue;const prior=old.get(id);unique.set(id,{...raw,lan:normalizeLanguage(raw.lan)!=='und'?normalizeLanguage(raw.lan):languageFromLabel(raw.lan_doc),...(prior?.overrideLang?{overrideLang:prior.overrideLang}:{}),...(prior?.detectedLang&&!raw.detectedLang?{detectedLang:prior.detectedLang}:{})});}
            tracks=[...unique.values()];refreshTrackUI();
            if(!tracks.length){
                if(verified){restoreNativeCaptions();verified=null;segments=[];sentences=[];selectedTrackId='';loadedTrackRevision='';invalidateTranslation();stop();if(overlay){overlay.textContent='';overlay.style.display='none';}}
                $('verified').textContent='Đang chờ phụ đề';
                if(subtitleSourceMode==='soft')status('Chưa thấy softsub. Hãy bật CC hoặc chọn nguồn khác thủ công.');else if(subtitleSourceMode==='asr')status('Chọn model và nhấn Bắt đầu ASR.');
                return false;
            }
            const retained=tracks.findIndex(t=>subtitleTrackKey(t)===previous),index=retained>=0?retained:preferredSubtitleIndex(tracks);
            $('tracks').value=String(index);refreshTrackUI();
            const track=tracks[index];
            if(verified?.key===key&&selectedTrackId===subtitleTrackKey(track)&&loadedTrackRevision===subtitleTrackRevision(track)){updateStatusByCapture();return true;}
            if(asrAppendTrack(track,old.get(subtitleTrackKey(track)))){updateStatusByCapture();return true;}
            return await loadTrack(index,{automatic:true});
        }catch(e){if(valid())status(e.message);return false;}
        finally{if(run===analysisSequence){busy=false;$('load').disabled=false;}}
    }
    // Discovery is independent of the speech scheduler and never toggles a player's CC button.
    let subtitleDiscoveryStarted=false,subtitleDiscoveryTimer=null,subtitleDiscoveryDue=0,subtitleDiscoveryPaused=false;
    let subtitleDiscoveryKey='',subtitleRetry=0,subtitleScanQueued=false;
    const subtitleRetryDelays=[2000,5000,12000];
    function scheduleSubtitleDiscovery(delay=150){
        if(!subtitleDiscoveryStarted)return;
        subtitleScanQueued=true;
        if(subtitleDiscoveryPaused)return;
        const due=Date.now()+delay;
        if(subtitleDiscoveryTimer!==null){if(subtitleDiscoveryDue<=due)return;clearTimeout(subtitleDiscoveryTimer);}
        subtitleDiscoveryDue=due;subtitleDiscoveryTimer=setTimeout(async()=>{
            subtitleDiscoveryTimer=null;
            if(busy||subtitleLoadToken){scheduleSubtitleDiscovery(300);return;}
            subtitleScanQueued=false;
            const key=videoKey(),found=await analyze({automatic:true});
            if(key!==videoKey())return;
            const queued=subtitleScanQueued;
            if(found){subtitleRetry=0;}
            else if(!queued&&!verified&&subtitleRetry<subtitleRetryDelays.length){scheduleSubtitleDiscovery(subtitleRetryDelays[subtitleRetry++]);}
            if(queued)scheduleSubtitleDiscovery();
        },delay);
    }
    function refreshSubtitleDiscovery(){
        if(!subtitleDiscoveryStarted||subtitleDiscoveryPaused)return;
        const key=videoKey();
        if(key!==subtitleDiscoveryKey){subtitleDiscoveryKey=key;subtitleRetry=0;scheduleSubtitleDiscovery(300);}
        siteAdapter.poll?.();updateStatusByCapture();syncNativeCaptions();
    }
    function onSubtitleVideoChanged(){
        restoreNativeCaptions();
        if(!subtitleDiscoveryStarted)return;
        subtitleDiscoveryKey=videoKey();subtitleRetry=0;siteAdapter.poll?.();scheduleSubtitleDiscovery(250);
    }
    function installSubtitleDiscovery(){
        if(subtitleDiscoveryStarted)return;
        subtitleDiscoveryStarted=true;subtitleDiscoveryKey=videoKey();
        siteAdapter.subscribe?.(()=>scheduleSubtitleDiscovery());
        window.addEventListener('pagehide',restoreNativeCaptions);
        scheduleSubtitleDiscovery(200);
    }
    function pauseSubtitleDiscovery(){subtitleDiscoveryPaused=true;if(subtitleDiscoveryTimer!==null)clearTimeout(subtitleDiscoveryTimer);subtitleDiscoveryTimer=null;}
    function resumeSubtitleDiscovery(){subtitleDiscoveryPaused=false;if(subtitleScanQueued||!verified)scheduleSubtitleDiscovery(200);}


    function refreshSubtitleApiOptions(change){
        const select=$('wvSubtitleProvider');if(!select)return;
        let selected=select.value;if(!select.options.length)try{selected=localStorage.getItem('wv-subtitle-api')||'';}catch{}
        const models=serviceProviders('subtitle').filter(p=>p.requests?.subtitle);
        select.replaceChildren(new Option('Không dùng',''),...models.map(p=>new Option(p.displayName,p.id)));
        select.value=models.some(p=>p.id===selected)?selected:'';
        if(selected!==select.value||(!change||change.changed.has(selected))&&(subtitleApiCache||subtitleApiController)){cancelSubtitleApi();if(typeof subtitleSourceMode!=='undefined'&&subtitleSourceMode==='api'&&typeof applySubtitleSource==='function')applySubtitleSource('api');}
    }
    function refreshTrackUI(){const sel=$('tracks'),old=sel.value;sel.replaceChildren(...tracks.map((t,i)=>new Option(trackLabel(t,i),String(i))));if([...sel.options].some(o=>o.value===old))sel.value=old;const track=tracks[Number(sel.value)];const lang=$('sourceLanguage');if(lang){const val=track?.overrideLang||'auto';lang.value=val;lang.disabled=!track;}const note=$('sourceLanguageInfo');if(note)note.textContent=track?'Ngôn ngữ: '+languageName(trackLanguage(track))+' ('+trackLanguage(track)+')'+(track.overrideLang?' · Thủ công':track.detectedLang?' · Nhận diện từ nội dung':''):'Chưa có phụ đề';}
    // Preserve subtitle data. Native tracks remain readable in hidden mode; only renderer
    // visibility is changed for custom players. Restore only values still owned by us.
    const hiddenNativeTracks=new Map(),hiddenCaptionNodes=new Map();
    let captionOwner=null,captionRoot=null,captionObserver=null,captionScanAt=0,captionSyncing=false;
    const captionRendererSelector='.vjs-text-track-display,.plyr__captions,.shaka-text-container,.jw-captions,.dplayer-subtitle,.bpx-player-subtitle,.bilibili-player-video-subtitle,.ytp-caption-window-container';
    function nativeCaptionScope(v){
        const known=v?.closest?.('.video-js,.plyr,.shaka-video-container,.jwplayer,.dplayer,.bpx-player-container,.bilibili-player,.html5-video-player');
        if(known)return known;
        let node=v?.parentElement,best=node;
        for(let i=0;i<3&&node&&node!==document.body&&node!==document.documentElement;i++,node=node.parentElement){
            if(node.querySelectorAll('video').length>1)break;
            best=node;if(node.querySelector(captionRendererSelector))return node;
        }
        return best===document.body||best===document.documentElement?null:best;
    }
    function restoreNativeCaptions(){
        captionObserver?.disconnect();captionObserver=null;
        for(const [track,old]of hiddenNativeTracks){try{if(track.mode==='hidden')track.mode=old;}catch{}}
        hiddenNativeTracks.clear();
        for(const [node,old]of hiddenCaptionNodes){if(node.style.getPropertyValue('visibility')==='hidden'&&node.style.getPropertyPriority('visibility')==='important'){
            if(old.value)node.style.setProperty('visibility',old.value,old.priority);else node.style.removeProperty('visibility');
        }}
        hiddenCaptionNodes.clear();captionOwner=captionRoot=null;captionScanAt=0;
    }
    function suspendCaptionPresentation(){captionObserver?.disconnect();captionObserver=null;captionRoot=null;captionScanAt=0;}
    function syncNativeCaptions(){
        if(captionSyncing||document.hidden)return;
        const replace=!!video&&verified?.key===videoKey()&&segments.length>0&&!!overlay?.isConnected&&!!$('subVisible')?.checked;
        if(!replace){if(captionOwner||hiddenNativeTracks.size||hiddenCaptionNodes.size)restoreNativeCaptions();return;}
        captionSyncing=true;
        try{
            if(captionOwner!==video){restoreNativeCaptions();captionOwner=video;}
            const list=Array.from(video.textTracks||[]).filter(t=>['subtitles','captions'].includes(t.kind));
            for(const [track]of hiddenNativeTracks){if(!list.includes(track)||track.mode!=='hidden')hiddenNativeTracks.delete(track);}
            for(const track of list){if(track.mode==='showing'){hiddenNativeTracks.set(track,'showing');try{track.mode='hidden';}catch{hiddenNativeTracks.delete(track);}}}
            const now=performance.now();if(now<captionScanAt)return;captionScanAt=now+500;
            const scope=nativeCaptionScope(video);
            if(scope!==captionRoot){captionObserver?.disconnect();captionRoot=scope;
                if(scope&&typeof MutationObserver==='function'){captionObserver=new MutationObserver(()=>{captionScanAt=0;syncNativeCaptions();});captionObserver.observe(scope,{childList:true,subtree:true});}
            }
            if(!scope)return;
            for(const node of scope.querySelectorAll(captionRendererSelector)){
                if(node===overlay||node.contains(overlay)||node.contains(video))continue;
                if(!hiddenCaptionNodes.has(node))hiddenCaptionNodes.set(node,{value:node.style.getPropertyValue('visibility'),priority:node.style.getPropertyPriority('visibility')});
                node.style.setProperty('visibility','hidden','important');
            }
            for(const [node]of hiddenCaptionNodes){if(!node.isConnected)hiddenCaptionNodes.delete(node);}
        }finally{captionSyncing=false;}
    }
    function applyOverlayStyle(){
        const cc=$('captionToggle');if(cc){cc.setAttribute('aria-pressed',String($('subVisible').checked));cc.title=$('subVisible').checked?'Ẩn phụ đề':'Hiện phụ đề';cc.setAttribute('aria-label',cc.title);}
        const style={fontFamily:$('subFont').value,fontWeight:$('subWeight').value,fontSize:$('subSize').value+'px',color:$('subColor').value,backgroundColor:$('subBg').value+Math.round(Number($('subOpacity').value)*2.55).toString(16).padStart(2,'0'),lineHeight:$('subSpacing').value,webkitTextStroke:$('subOutline').value+'px black',paintOrder:'stroke fill',width:$('subWidth').value+'%',left:'50%',transform:'translateX(-50%)',borderRadius:'4px',boxSizing:'border-box',padding:'3px 8px',whiteSpace:'pre-wrap',textAlign:'center'};
        if(overlay)Object.assign(overlay.style,style,{bottom:$('subBottom').value+'px',display:$('subVisible').checked&&overlay.textContent?'':'none'});
        const sample=$('captionSample');Object.assign(sample.style,style,{position:'absolute',bottom:'auto',top:'50%',transform:'translate(-50%,-50%)',maxHeight:'100%',overflow:'auto'});const original=segments[0]?.text||'Phụ đề gốc',translated=(sentences[0]&&translations.get(translationKey(sentences[0])))||'Bản dịch · '+languageName(targetLanguage());sample.textContent=($('subMode').value==='zh'?original:$('subMode').value==='both'?original+'\n'+translated:translated).slice(0,220);sample.hidden=!$('subVisible').checked;
        syncNativeCaptions();
    }

    // The media engine owns one watchdog. UI work is optional and never gates playback.
    // Media/request callbacks wake it immediately; this timer only recovers missed events.
    let runtimeUI=null,runtimeTimer=null,runtimeTimerAt=0,runtimeRunning=false,runtimeSuspended=false;
    let runtimeNextBind=0,runtimeNextDiscovery=0,runtimeNextLayout=0,runtimeNextRender=0;
    let runtimeResizeObserver=null,runtimeObservedVideo=null,runtimeWasFrozen=false,runtimeResumePoint=null;
    let tickQueued=false,runtimeLastErrorAt=-Infinity;
    function wake(){if(tickQueued)return;tickQueued=true;queueMicrotask(()=>{tickQueued=false;if(typeof runtimeRunning!=='undefined'&&runtimeRunning)runRuntimeCycle();else tick();});}
    function uiVisible(){return document.hidden!==true&&!!root&&!root.host?.hidden&&!!runtimeUI?.layout?.busy();}
    function uiPageVisible(id){
        if(!uiVisible())return false;
        const page=runtimeUI.layout.currentPage?.()||'';
        return (Array.isArray(id)?id:[id]).some(name=>page===name||page.startsWith(name+'-'));
    }
    function runtimeDelay(){
        if(!video||video.ended)return document.hidden?5000:1500;
        if(video.paused)return document.hidden?5000:1000;
        return document.hidden?500:250;
    }
    function scheduleRuntime(delay=runtimeDelay()){
        if(!runtimeRunning||runtimeSuspended)return;
        const due=performance.now()+Math.max(0,delay);
        if(runtimeTimer!==null&&runtimeTimerAt<=due)return;
        if(runtimeTimer!==null)clearTimeout(runtimeTimer);
        runtimeTimerAt=due;
        runtimeTimer=setTimeout(()=>{runtimeTimer=null;runtimeTimerAt=0;runRuntimeCycle();},Math.max(0,delay));
    }
    function runtimeGeometryChanged(){
        if(document.hidden||runtimeSuspended)return;
        runtimeNextLayout=0;scheduleRuntime(0);
    }
    function observeRuntimeVideo(){
        if(video===runtimeObservedVideo)return;
        runtimeResizeObserver?.disconnect();runtimeObservedVideo=video;
        if(!video||typeof ResizeObserver!=='function')return;
        runtimeResizeObserver??=new ResizeObserver(runtimeGeometryChanged);
        runtimeResizeObserver.observe(video);
    }
    function runRuntimeCycle(){
        if(!runtimeRunning||runtimeSuspended)return;
        try{
        const now=performance.now(),visible=document.hidden!==true,key=videoKey();
        if(key!==route){
            route=key;reset();siteAdapter.resetCapture(key);updateStatusByCapture();
            status('Video đã đổi; đang xác minh phụ đề…');
            clearTimeout(autoTimer);autoTimer=setTimeout(()=>{if(!runtimeSuspended&&videoKey()===key)analyze({automatic:true});},300);
            runtimeNextBind=runtimeNextDiscovery=0;
        }
        if(!video||!video.isConnected||now>=runtimeNextBind){
            runtimeNextBind=now+(visible?1000:5000);bind();observeRuntimeVideo();
        }
        if(now>=runtimeNextDiscovery){
            // Native track/network events still discover new subtitles immediately.
            // Stable hidden media need only a sparse fallback probe.
            runtimeNextDiscovery=now+(verified?(visible?5000:30000):(visible?1000:5000));
            refreshSubtitleDiscovery();
        }
        if(typeof asrDispatch==='function'&&typeof asrJob!=='undefined')asrDispatch(asrJob);
        tick();
        if(visible){
            if(now>=runtimeNextLayout){runtimeNextLayout=now+1000;runtimeUI?.mount?.();}
            if(uiVisible()&&now>=runtimeNextRender){
                runtimeNextRender=now+500;renderVolumes();renderVideoControls();runtimeUI.layout.refresh();renderMetrics();
            }
        }
        }catch(e){
            const now=performance.now();if(now-runtimeLastErrorAt>=5000){runtimeLastErrorAt=now;console.warn('[Web Voice-over] Runtime cycle failed',e?.name||'Error');}
        }finally{scheduleRuntime();}
    }
    function suspendRuntime(){
        if(runtimeSuspended)return;
        runtimeSuspended=true;runtimeWasFrozen=true;
        runtimeResumePoint={key:videoKey(),items:sentences,cursor,time:video?.currentTime||0};
        if(runtimeTimer!==null)clearTimeout(runtimeTimer);runtimeTimer=null;runtimeTimerAt=0;
        clearTimeout(autoTimer);if(typeof cancelAsr==='function')cancelAsr();pauseSubtitleDiscovery();suspendCaptionPresentation();
        if(typeof stopVoicePreviews==='function')stopVoicePreviews();
        if(typeof $==='function')$('wvServiceManager')?.stopTests?.();
        // Successful translation/audio cache entries survive a browser freeze/BFCache.
        // Abort pending work so thawing cannot play stale responses or dead queued jobs.
        invalidateTranslation();stop(false);
        runtimeResizeObserver?.disconnect();runtimeObservedVideo=null;
        runtimeUI?.layout?.close();
        if(decodeContext){const old=decodeContext;decodeContext=null;old.close?.().catch(()=>{});}
    }
    function resumeRuntime(){
        if(!runtimeRunning)return;
        runtimeSuspended=false;
        runtimeNextBind=runtimeNextDiscovery=runtimeNextLayout=runtimeNextRender=0;
        nextTranslation=nextAudio=nextCaption=nextMetrics=0;
        if(runtimeWasFrozen){
            runtimeWasFrozen=false;const previous=runtimeResumePoint;runtimeResumePoint=null;
            reposition();
            // A thaw is not a seek: never replay an already consumed utterance.
            // Actual seeking (including a loop/backward jump while frozen) resets this guard.
            if(previous&&previous.key===videoKey()&&previous.items===sentences&&(video?.currentTime||0)>=previous.time-.25)cursor=Math.max(cursor,previous.cursor);
        }
        resumeSubtitleDiscovery();scheduleRuntime(0);
    }
    function runtimeMediaSeeked(){runtimeResumePoint=null;}
    function runtimeVisibilityChanged(){
        if(document.hidden){
            // Hiding a page is not a stop command. Audio, translation and sync continue.
            suspendCaptionPresentation();if(typeof stopBufferPreview==='function')stopBufferPreview();
        }else{
            nextCaption=nextMetrics=0;runtimeNextBind=runtimeNextLayout=runtimeNextRender=0;
            runtimeNextDiscovery=0;
        }
        if(runtimeTimer!==null)clearTimeout(runtimeTimer);runtimeTimer=null;runtimeTimerAt=0;
        scheduleRuntime(0);
    }
    function installBackgroundRuntime(ui){
        if(runtimeRunning)return;
        runtimeUI=ui;runtimeRunning=true;
        document.addEventListener('visibilitychange',runtimeVisibilityChanged);
        document.addEventListener('freeze',suspendRuntime);
        document.addEventListener('resume',resumeRuntime);
        window.addEventListener('pagehide',suspendRuntime);
        window.addEventListener('pageshow',resumeRuntime);
        root.addEventListener('wv-ui-change',()=>{
            runtimeNextLayout=runtimeNextRender=nextMetrics=0;
            if(uiVisible()){renderVolumes();renderVideoControls();updateStatusByCapture();}
            scheduleRuntime(0);
        });
        scheduleRuntime(0);
    }

    function tick() {
        if(!video||!verified||verified.key!==videoKey()){restoreNativeCaptions();return;}
        const t=video.currentTime,now=performance.now();
        if(typeof syncObserveTimeline==='function')syncObserveTimeline(t);
        const presentation=typeof document==='undefined'||!document.hidden;
        const metricsVisible=typeof uiPageVisible!=='function'||uiPageVisible('buffer')||uiPageVisible('logs');
        processPresentation(t,now,presentation);
        processTranslation(t,now);
        processMetrics(t,now,metricsVisible);
        processSpeech(t,now,metricsVisible);
    }
    function processPresentation(t,now,presentation){
        if(presentation)syncNativeCaptions();
        if(presentation&&now>=nextCaption){
            nextCaption=now+100;let lo=0,hi=segments.length-1,i=-1;
            while(lo<=hi){const m=(lo+hi)>>1;if(segments[m].start<=t){i=m;lo=m+1;}else hi=m-1;}
            if(i>=0&&t>=segments[i].end)i=-1;
            const text=i<0||(!$('showMusic').checked&&isMusicCue(segments[i].text))?'':segments[i].text;
            let sl=0,sr=sentences.length-1,si=-1;while(sl<=sr){const m=(sl+sr)>>1;if(sentences[m].start<=t){si=m;sl=m+1;}else sr=m-1;}
            const sc=si>=0&&t<sentences[si].end?sentences[si]:null,vi=getTranslatedText(sc);
            if(overlay){const mode=$('subMode').value,caption=mode==='zh'?text:mode==='both'?[text,vi].filter(Boolean).join('\n'):vi||text;if(overlay.textContent!==caption)overlay.textContent=caption;const display=$('subVisible').checked&&caption?'':'none';if(overlay.style.display!==display)overlay.style.display=display;}
        }
    }
    function processTranslation(t,now){
        if(!video.seeking&&now>=nextTranslation){nextTranslation=now+500;prefetch(t);}
    }
    function processMetrics(t,now,metricsVisible){
        if(metricsVisible&&now>=nextMetrics){
            nextMetrics=now+500;
            $('bufferDetail').textContent=translationNeeded()?`Buffer: ${bufferCues} / ${bufferCapacity(cueStart(t))} cue | Pending: ${new Set(pending.values()).size} | Cached: ${translations.size} | Batch: ${batchRequests} | Single: ${singleRequests}${translationError?' | Lỗi: '+translationError:''}`:translationIdleLabel();
            $('translationStatus').textContent=typeof translationProviderStatus==='function'?translationProviderStatus():translationNeeded()?(translationError||'Dịch thuật đang bật'):translationIdleLabel();
        }
    }
    function processSpeech(t,now,metricsVisible){
        if(!enabled||video.seeking){if(metricsVisible)$('audioStats').textContent=enabled?'Đang tua':'TTS đang tắt';return;}
        if(now>=nextAudio){nextAudio=now+350;audioPrefetch(t);}
        if(active&&utterance&&speechDeadline&&now>speechDeadline&&((!video.paused&&!buffering)||video.ended)){stop();errors++;if(typeof uiPageVisible!=='function'||uiPageVisible('engine'))$('voiceStatus').textContent='System TTS timeout';}
        if(active){
            // Let Web Speech finish, then skip expired cues. Cached audio keeps its deadline.
            if(!utterance&&!video.paused&&!buffering&&t>=syncCueWindow(active).deadline+.06){stop(false);skippedLate++;}
            else{syncUpdateActive(t);updateSync(t,audioPlayer?.playbackRate??utterance?.rate??1);return;}
        }
        syncIdle(t);updateSync(t,lastSyncRate);
        if(video.paused||buffering||video.ended)return;
        while(cursor<sentences.length&&syncCueWindow(sentences[cursor],cursor).deadline<=t){cursor++;skippedLate++;syncClearRecovery();}
        const c=sentences[cursor];if(!c||syncCueWindow(c,cursor).start>t+.04)return;
        const speechText=getSpeechText(c);
        if(translationNeeded()&&!speechText){translate(c,bufferConfig.batchMax);if(syncAwaitCue(c,'bản dịch',t))return;cursor++;skippedLate++;syncClearRecovery();wake();return;}
        const provider=ttsPrimary();
        if(ttsIsAudio(provider)){
            const ready=cachedAudioForCue(c,speechText);if(ready){playCached(c,ready.audio,t);return;}
            const key=audioKey(c,speechText,provider);requestAudio(c,speechText,provider);
            if(!c.audioWaited){c.audioWaited=true;audioUnderruns++;}
            if(!audioRouteUnavailable(provider,key)&&syncAwaitCue(c,'audio',t))return;
            c.audioFailed=true;cursor++;skippedLate++;syncClearRecovery();return;
        }
        if(provider?.type!=='speech'||!systemSpeechAvailable()){
            if(typeof uiPageVisible!=='function'||uiPageVisible('engine'))$('voiceStatus').textContent='Model TTS đã chọn không khả dụng';
            if(typeof serviceProblem==='function')serviceProblem('tts',provider,Object.assign(Error('Model TTS đã chọn không khả dụng'),{code:'CONFIG_ERROR',retryable:false}));
            c.audioFailed=true;cursor++;skippedLate++;syncClearRecovery();return;
        }
        if(audioRouteUnavailable(provider,audioKey(c,speechText,provider))){c.audioFailed=true;cursor++;skippedLate++;syncClearRecovery();return;}
        playSystemSpeech(c,speechText,provider,t,now);
    }
    const events={
        volumechange:onVideoVolumeChange,
        timeupdate:()=>{renderVideoControls();wake();},
        durationchange:()=>{renderVideoControls();wake();},loadedmetadata:()=>{renderVideoControls();wake();},play:()=>{if(typeof stopVoicePreviews==='function')stopVoicePreviews();else if(typeof stopBufferPreview==='function')stopBufferPreview();if(typeof $==='function')$('wvServiceManager')?.stopTests?.();renderVideoControls();wake();},ratechange:onVideoRateChange,
        pause:()=>{renderVideoControls();if(video?.ended&&utterance)return;syncPauseSpeech();if(utterance)synth.pause();if(audioPlayer)audioPlayer.pause();wake();},
        playing:()=>{buffering=false;hold=null;syncResumeSpeech();if(utterance)synth.resume();if(audioPlayer){const p=audioPlayer;p.play().catch(e=>{if(e?.name==='AbortError'&&(video?.paused||buffering))return;if(audioPlayer===p){stop(false);errors++;}});}wake();},
        waiting:()=>{buffering=true;syncPauseSpeech();if(utterance)synth.pause();if(audioPlayer)audioPlayer.pause();wake();},
        seeking:()=>{if(typeof stopVoicePreviews==='function')stopVoicePreviews();if(typeof $==='function')$('wvServiceManager')?.stopTests?.();syncStartSeek();if(typeof runtimeMediaSeeked==='function')runtimeMediaSeeked();invalidateTranslation();stop(false);reposition();wake();},
        seeked:()=>{buffering=false;syncStartSeek();reposition();syncEndSeek();wake();},
        ended:()=>{
            // A natural media end may emit pause before ended. Finish only an
            // utterance already started, without ever calling video.play().
            if(utterance&&syncSpeech?.audible){syncResumeSpeech();synth.resume();restoreVideoRate();restoreDucking();}
            else stop(false);
            renderVideoControls();wake();
        }
    };

    function refreshTranslationServiceOptions(initial=false){
        const models=serviceProviders('translation');
        for(const id of ['primaryProvider']){
            const select=$(id);if(!select)continue;let selected=select.value;
            if(initial)try{selected=localStorage.getItem('bili-ai-'+id)||select.dataset.saved||selected;}catch{}
            if(selected==='vp')selected='stv';
            select.replaceChildren(new Option('Chưa chọn',''),...models.map(p=>new Option(p.displayName||p.modelName||p.name,p.id)));
            if(!models.length)select.add(new Option('Chưa có model dịch',''));
            select.value=models.some(p=>p.id===selected)?selected:'';
            select.disabled=!models.length;
            try{localStorage.setItem('bili-ai-'+id,select.value);}catch{}
        }
    }
    function installServiceManager(){
        if($('wvServiceManager'))return;
        const make=(tag,text='',cls='')=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
        const wrap=make('div','','group wvServiceManager'),list=make('div'),form=make('div','','wvConfigForm'),statusLine=make('small','','wvServiceStatus');
        wrap.id='wvServiceManager';statusLine.id='serviceManagerStatus';statusLine.setAttribute('role','status');form.hidden=true;
        wrap.append(list,form,statusLine);$('primaryProvider').closest('label').after(wrap);
        const style=make('style');style.textContent='.wvServiceManager{min-width:0}.wvServiceManager [hidden]{display:none!important}.wvConfigRow{display:flex;align-items:center;gap:6px;margin:4px 0}.wvConfigRow select{flex:1;min-width:0;width:0!important}.wvConfigRow>button:first-child{flex:1;text-align:left;min-width:0;white-space:normal;overflow-wrap:anywhere}.wvConfigRow small{display:block;font-weight:normal;color:#aab1bc}.wvConfigForm label{display:block!important;margin:6px 0}.wvConfigForm textarea,.wvConfigForm select,.wvConfigForm input:not([type=checkbox]){box-sizing:border-box;max-width:none!important;width:100%!important}.wvConfigText{font:12px/1.45 monospace!important;min-height:180px!important;height:40vh;max-height:52vh!important;resize:vertical;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;tab-size:2;overscroll-behavior:auto;touch-action:pan-y}@media(pointer:coarse){.wvConfigText{font-size:16px!important;resize:none}}.wvConfigKeys{min-height:38px!important;max-height:90px!important;resize:vertical}.wvServiceStatus,.wvConfigResult{white-space:pre-wrap;overflow-wrap:anywhere}.wvConfigResult{font:11px/1.4 monospace;max-height:160px;overflow:auto}.wvServiceActions{display:flex;flex-wrap:wrap;gap:4px}.wvConfigForm details{margin:6px 0}';root.append(style);
        const add=make('button','+ Thêm dịch vụ'),preset=make('select');preset.setAttribute('aria-label','Mẫu config');
        const presetNames=[['openai','OpenAI-compatible'],['gemini','Gemini 3.8 TTS'],['http','Custom HTTP'],['subtitle','Subtitle API'],['asr','ASR API'],['index-echo','Index Echo 9B (ASR)'],['android','Android Bridge'],['edge','Edge TTS'],['speech','Web Speech'],['stv','Sáng Tác Việt']];
        preset.replaceChildren(...presetNames.map(([v,n])=>new Option(n,v)));
        const label=(text,el)=>{const l=make('label',text);l.append(el);return l;};
        const presetRow=make('div','','wvConfigRow');presetRow.append(preset,add);
        const editor=make('textarea','','wvConfigText');editor.spellcheck=false;editor.autocomplete='off';editor.autocapitalize='off';editor.wrap='soft';editor.setAttribute('aria-label','JSON config');editor.rows=14;
        const keys=make('textarea','','wvConfigKeys');keys.rows=2;keys.spellcheck=false;keys.autocomplete='off';keys.autocapitalize='off';keys.style.webkitTextSecurity='disc';keys.placeholder='Mỗi dòng một key hoặc token';
        const keysLabel=label('API keys / token',keys),reveal=make('button','Sửa API key / token');reveal.type='button';const revealLabel=make('div');revealLabel.append(reveal);
        keysLabel.hidden=true;reveal.onclick=()=>{keysLabel.hidden=!keysLabel.hidden;keys.style.webkitTextSecurity='none';reveal.textContent=keysLabel.hidden?'Sửa API key / token':'Ẩn API key / token';};
        const tools=make('div','','wvServiceActions'),format=make('button','Định dạng'),copy=make('button','Sao chép config'),validate=make('button','Kiểm tra JSON');tools.append(format,copy,validate);
        const help=make('details');help.append(make('summary','Hướng dẫn config'),make('small','preset: openai / gemini / http / android / stv / edge / speech. kind: translation / tts / subtitle / image / asr / ocr. Model có thể có capabilities. requests chứa từng tác vụ (translation, tts, subtitle, image, asr, voices, models, status); path cùng host, method, template, responseType, responsePath, timeUnit, cueFields {start,end,text} để ánh xạ tên trường timestamp/lời thoại. limits: rpm, tpm, concurrency, timeoutMs. Giữ id hiện có để giữ lựa chọn và giọng đã lưu; bỏ id khi thêm model mới. ASR: requests.asr hỗ trợ bodyType multipart, binary hoặc json; timestamp bắt buộc khi chạy video; kiểm thử trả JSON thô, kể cả job_id. OCR chưa có runtime. ASR job: thêm requests.status và polling {jobIdPath,statePath,resultPath,doneValues,errorValues,intervalMs,timeoutMs}. Status kiểm tra thủ công bằng job ID; ASR tự polling khi cấu hình đủ. JSON không chứa API keys; header/body tùy chỉnh vẫn có thể chứa bí mật.'));
        const test=make('details');test.append(make('summary','Kiểm tra request / nghe thử'));
        const refresh=make('button','Đọc config'),operation=make('select'),sample=make('textarea');sample.rows=2;sample.placeholder='Văn bản / URL video / URL ảnh / job ID';operation.setAttribute('aria-label','Tác vụ thử');
        const audioMode=make('select'),audioFile=make('input');audioMode.setAttribute('aria-label','Nguồn audio thử');audioMode.add(new Option('URL audio','url'));audioMode.add(new Option('File audio','file'));audioFile.type='file';audioFile.accept='audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac,.webm';audioFile.setAttribute('aria-label','Chọn file audio');
        audioMode.hidden=audioFile.hidden=true;
        const testRun=make('button','Chạy thử'),preview=make('button','Xem request'),stopButton=make('button','Dừng'),testActions=make('div','','wvServiceActions'),result=make('pre','','wvConfigResult');
        testActions.append(testRun,preview,stopButton);test.append(refresh,operation,audioMode,sample,audioFile,testActions,result);
        const actions=make('div','','wvServiceActions'),save=make('button','Lưu config'),cancel=make('button','Hủy');actions.append(save,cancel);
        form.append(editor,tools,revealLabel,keysLabel,help,test,actions);
        let serviceEdit='',selectedService='',activeFormActions=null,originalText='',originalKeys='',testController=null,testAudio=null,testUrl=null,testRecord=null,draftDirty=true;
        const currentService=()=>serviceRecords().find(s=>s.id===serviceEdit);
        const readKeys=()=>keys.value.split(/\r?\n/).map(k=>k.trim()).filter(Boolean);
        function draft(){return serviceConfigDraft(editor.value,currentService(),readKeys());}
        function notifyForms(resetScroll=false){wrap.dispatchEvent(new CustomEvent('wv-service-form',{bubbles:true,detail:{resetScroll}}));}
        function stopTests(){
            if(testController&&typeof stopSystemVoicePreview==='function')stopSystemVoicePreview();testController?.abort();testController=null;
            if(testAudio){testAudio.onended=testAudio.onerror=null;testAudio.pause();testAudio.removeAttribute('src');testAudio.load();testAudio=null;}
            if(testUrl){URL.revokeObjectURL(testUrl);testUrl=null;}
            testRun.disabled=false;
        }
        wrap.stopTests=stopTests;
        function closeForms(){stopTests();activeFormActions=null;form.hidden=true;list.hidden=false;serviceEdit=selectedService='';editor.value=keys.value=originalText=originalKeys='';keysLabel.hidden=true;reveal.textContent='Sửa API key / token';test.open=false;result.textContent='';sample.value='';audioFile.value='';audioMode.value='url';audioMode.hidden=audioFile.hidden=true;sample.hidden=false;testRecord=null;draftDirty=true;operation.replaceChildren();notifyForms();}
        wrap.closeActiveForm=()=>{if(activeFormActions){if((editor.value!==originalText||keys.value!==originalKeys)&&!confirm('Bỏ thay đổi chưa lưu?'))return true;closeForms();statusLine.textContent='';return true;}if(selectedService){selectedService='';render();notifyForms(true);return true;}return false;};
        wrap.getFormControls=()=>({actions:activeFormActions,status:activeFormActions?statusLine:null});
        wrap.viewTitle=()=>activeFormActions?(currentService()?.name||'Thêm dịch vụ')+' · Config':'Dịch vụ';
        wrap.resetView=()=>{closeForms();render();};
        function keyVisibility(){
            try{const c=JSON.parse(editor.value),p=c.preset||c.type;revealLabel.hidden=['edge','speech'].includes(p)&&!keys.value;if(revealLabel.hidden)keysLabel.hidden=true;reveal.textContent=keysLabel.hidden?'API key / token · '+readKeys().length+' đã lưu':'Ẩn API key / token';}catch{}
        }
        function openService(service,template='openai'){
            closeForms();serviceEdit=service?.id||'';editor.value=serviceConfigText(service||serviceConfigTemplate(template));keys.value=(service?.apiKeys||[]).join('\n');
            originalText=editor.value;originalKeys=keys.value;keyVisibility();list.hidden=true;form.hidden=false;activeFormActions=actions;statusLine.textContent='';notifyForms(true);
        }
        let capabilityFilter='all';
        function render(){
            list.replaceChildren();const filter=make('select');filter.setAttribute('aria-label','Lọc dịch vụ');for(const [id,name] of [['all','Tất cả'],['asr','ASR'],['tts','TTS'],['translation','Dịch'],['subtitle','Subtitle API']])filter.add(new Option(name,id));filter.value=capabilityFilter;filter.onchange=()=>{capabilityFilter=filter.value;render();};list.append(filter);
            for(const service of serviceRecords()){
                if(capabilityFilter!=='all'&&!service.models.some(m=>(m.capabilities||[m.kind]).includes(capabilityFilter)))continue;
                const row=make('div','','wvConfigRow'),name=make('button',service.name),del=make('button','Xóa');del.setAttribute('aria-label','Xóa '+service.name);
                const modelNames=service.models.map(m=>serviceModelLabel(service,m)).join(' · '),caps=[...new Set(service.models.flatMap(m=>m.capabilities||[m.kind]))].map(c=>serviceCapabilityLabel[c]).join(' / ');
                name.append(make('small',[service.transport,service.models.length>1?modelNames:'',caps].filter(Boolean).join(' · ')));
                name.onclick=()=>openService(service);del.onclick=()=>{if(!confirm('Xóa '+service.name+' và '+service.models.length+' model?'))return;try{saveServiceRecords(serviceRecords().filter(s=>s.id!==service.id));statusLine.textContent='Đã xóa dịch vụ';}catch(e){statusLine.textContent=e.message;}};
                row.append(name,del);list.append(row);
            }
            list.append(presetRow);
        }
        add.onclick=()=>openService(null,preset.value);
        cancel.onclick=()=>wrap.closeActiveForm();
        function dirtyDraft(){if(testController||testAudio)stopTests();draftDirty=true;testRecord=null;result.textContent='';}
        editor.oninput=dirtyDraft;
        keys.oninput=dirtyDraft;
        editor.onblur=keyVisibility;keys.onblur=keyVisibility;
        format.onclick=()=>{try{editor.value=JSON.stringify(JSON.parse(editor.value),null,2);dirtyDraft();keyVisibility();statusLine.textContent='Đã định dạng JSON';}catch(e){statusLine.textContent='JSON không hợp lệ: '+e.message;}};
        copy.onclick=async()=>{try{const shared=serviceConfigShareText(editor.value,readKeys());if(!confirm('Sao chép config chia sẻ? Các khóa nhận diện được đã che; kiểm tra bí mật tùy chỉnh trước khi gửi.'))return;await navigator.clipboard.writeText(shared);statusLine.textContent='Đã sao chép config chia sẻ';}catch(e){statusLine.textContent='Không sao chép được: '+e.message;}};
        validate.onclick=()=>{try{const record=draft();validateServiceRecords([...serviceRecords().filter(s=>s.id!==record.id),record]);statusLine.textContent='Config hợp lệ · '+record.models.length+' model';}catch(e){statusLine.textContent=e.message;}};
        save.onclick=()=>{try{
            if(editor.value===originalText&&keys.value===originalKeys&&serviceEdit){closeForms();statusLine.textContent='Không có thay đổi';return;}
            const old=currentService(),record=draft();
            if(old){const missing=old.models.filter(m=>!record.models.some(x=>x.id===m.id));if(missing.length&&!confirm('Config bỏ '+missing.length+' model. Lựa chọn và cache gắn với ID cũ có thể mất. Tiếp tục?'))return;if(old.type!==record.type&&!confirm('Đổi preset của dịch vụ? Kiểm tra API key và endpoint trước khi tiếp tục.'))return;}
            const records=serviceRecords();saveServiceRecords(old?records.map(s=>s.id===record.id?record:s):[...records,record]);closeForms();statusLine.textContent='Đã lưu '+record.name;
        }catch(e){statusLine.textContent=e.message;}};
        // Resolve a draft for testing without writing configuration or changing active models.
        function testRoutes(record){
            const routes=[];
            for(const m of record.models){
                for(const k of m.capabilities||[m.kind])if(k!=='ocr')routes.push({m,k});
                for(const k of serviceAuxiliary)if(m.requests?.[k]||k==='voices'&&record.type==='android')routes.push({m,k});
            }return routes;
        }
        function readTestConfig(){
            testRecord=draft();const routes=testRoutes(testRecord),old=operation.value;
            operation.replaceChildren(...routes.map(({m,k},i)=>new Option(m.name+' · '+serviceCapabilityLabel[k],String(i))));
            if(routes[Number(old)])operation.value=old;
            draftDirty=false;result.textContent='';
            if(!routes.length)throw Error('Không có tác vụ hỗ trợ kiểm tra');
            const kind=routes[Number(operation.value)||0].k;
            updateTestInput(kind,true);
        }
        function updateTestInput(kind,reset=false){
            const isAsr=kind==='asr';audioMode.hidden=!isAsr;audioFile.hidden=!isAsr||audioMode.value!=='file';sample.hidden=isAsr&&audioMode.value==='file';
            sample.placeholder=isAsr?'https://…/audio.mp3':kind==='status'?'Nhập job_id':kind==='subtitle'?'URL video':kind==='image'?'URL ảnh':'Văn bản mẫu';
            if(reset){audioFile.value='';sample.value=kind==='tts'?'Xin chào, đây là giọng đọc thử.':kind==='translation'?'Translate Hello into Vietnamese. Return only the translation.':'';}
        }
        audioMode.onchange=()=>{stopTests();result.textContent='';updateTestInput('asr');};
        audioFile.onchange=()=>{stopTests();result.textContent='';};
        test.ontoggle=()=>{if(test.open&&draftDirty)try{readTestConfig();}catch(e){statusLine.textContent=e.message;}};
        refresh.onclick=()=>{try{stopTests();readTestConfig();statusLine.textContent='Đã đọc config thử';}catch(e){statusLine.textContent=e.message;}};
        operation.onchange=()=>{stopTests();result.textContent='';const kind=testRecord&&testRoutes(testRecord)[Number(operation.value)]?.k;updateTestInput(kind,true);};
        function testDraft(){
            if(draftDirty||!testRecord){readTestConfig();throw Error('Đã đọc config mới. Chọn tác vụ và nhập dữ liệu thử, rồi bấm lại.');}
            const route=testRoutes(testRecord)[Number(operation.value)||0];if(!route)throw Error('Chọn tác vụ');
            const p=flattenServiceModel(testRecord,route.m,route.k),text=sample.value.trim(),kind=route.k;
            if(kind==='asr'){const file=audioMode.value==='file'?audioFile.files?.[0]:null;if(audioMode.value==='file'&&!file)throw Error('Chọn file audio');if(file&&(!file.size||file.size>ASR_MAX_BYTES))throw Error('Audio rỗng hoặc vượt 64 MiB');if(!file&&!text)throw Error('Nhập URL audio');return {p,text,kind,context:{},file};}
            if(!text&&!['voices','models'].includes(kind))throw Error('Nhập dữ liệu thử');
            const context=kind==='subtitle'?{videoUrl:text}:kind==='image'?{imageUrl:text,prompt:'Translate the text in the image.'}:kind==='status'?{jobId:text}:{prompt:text};
            return {p,text,kind,context};
        }
        preview.onclick=()=>{try{const {p,text,kind,context,file}=testDraft();if(['edge','speech'].includes(p.type))throw Error('Engine này không dùng HTTP request');
            if(kind==='asr'){const info=file?{filename:file.name,mime:file.type}:asrTestAudioInfo(text);Object.assign(context,{audioFile:new Blob(['preview'],{type:info.mime||'application/octet-stream'}),audioFilename:info.filename,audioBase64:'__ASR_PREVIEW__',previewOnly:true});}
            result.textContent=JSON.stringify(serviceRequestPreview(p,kind,kind==='image'?context.prompt:text,context),null,2);
        }catch(e){result.textContent=e.message;}};

        stopButton.onclick=()=>{stopTests();statusLine.textContent='Đã dừng';};
        testRun.onclick=async()=>{
            stopTests();let d,ctrl;
            try{
                d=testDraft();const {p,text,kind,context}=d;ctrl=new AbortController();testController=ctrl;testRun.disabled=true;result.textContent='';statusLine.textContent='Đang kiểm tra…';
                if(kind==='tts'){
                    stopVoicePreviews();prepareTtsPreview();
                    if(p.type==='speech'){startSystemVoicePreview(p,text,message=>{if(testController===ctrl){statusLine.textContent=message;if(!message.startsWith('Đang'))stopTests();}},voiceLanguage(),true,true);return;}
                    const blob=await ttsProviderAudio(p,text,ctrl.signal);if(testController!==ctrl)return;
                    testUrl=URL.createObjectURL(blob);const audio=new Audio(testUrl);testAudio=audio;audio.volume=typeof ttsVolume==='number'?ttsVolume:1;audio.playbackRate=preferredSpeechRate();
                    audio.onended=()=>{if(testController===ctrl){stopTests();statusLine.textContent='Nghe thử hoàn tất';}};
                    audio.onerror=()=>{if(testController===ctrl){stopTests();statusLine.textContent='Không phát được audio';}};
                    await audio.play();if(testController===ctrl)statusLine.textContent='Đang nghe thử';return;
                }
                if(kind==='asr'){
                    if(!confirm('Gửi audio thử tới '+p.displayName+'? Có thể phát sinh phí API.')){stopTests();statusLine.textContent='Đã hủy';return;}
                    const input=d.file?{blob:d.file,filename:d.file.name}:await asrTestAudio(text,ctrl.signal,n=>{if(testController===ctrl)statusLine.textContent='Đang tải audio '+(n/1048576).toFixed(1)+' MiB';});
                    if(testController!==ctrl)return;
                    const audioContext=await asrAudioContext(p,input.blob,ctrl.signal,input.filename);
                    if(testController!==ctrl)return;statusLine.textContent='Đang gửi ASR…';
                    const raw=await requestServiceData(p,kind,audioContext,ctrl.signal,{rawResponse:true});
                    if(testController!==ctrl)return;
                    result.textContent=JSON.stringify(serviceRedact(raw,p),null,2).slice(0,200000);statusLine.textContent='ASR: đã nhận phản hồi'+(raw?.job_id?' · Có job ID':'');stopTests();return;
                }
                const data=kind==='translation'?(await requestServiceText(p,text,ctrl.signal)).text:kind==='voices'&&p.type==='android'?await androidBridgeVoices(p,ctrl.signal):await requestServiceData(p,kind,context,ctrl.signal,{rawResponse:kind==='status'});
                if(testController!==ctrl)return;
                const output=kind==='subtitle'?serviceSubtitleCues(data,p.requests?.subtitle?.timeUnit):data;
                result.textContent=JSON.stringify(serviceRedact(output,p),null,2).slice(0,5000);statusLine.textContent='Kiểm tra thành công';stopTests();
            }catch(e){if(!ctrl||testController===ctrl){statusLine.textContent='Lỗi: '+(d?serviceRedact(e.message,d.p):e.message);stopTests();}}
        };
        $('ttsToggle').addEventListener('click',stopTests);window.addEventListener('pagehide',stopTests);
        function applyChanges(change){
            const ids=['primaryProvider'],before=ids.map(id=>$(id)?.value);
            refreshTranslationServiceOptions();
            const affected=!change||ids.some((id,i)=>before[i]!==$(id)?.value||change.changed.has(before[i]));
            if(typeof refreshSubtitleApiOptions==='function')refreshSubtitleApiOptions(change);if(typeof refreshAsrOptions==='function')refreshAsrOptions(change);
            if(affected){invalidateTranslation();stop();reposition();if(typeof loadVoices==='function')loadVoices();wake();}
        }
        refreshTranslationServiceOptions(true);render();statusLine.textContent=serviceRegistryIssue;
        onServiceRegistryChange(change=>{stopTests();render();applyChanges(change);});
    }

    // One view of shared telemetry. Rendering only runs from the visible menu refresh.
    const logKindNames={asr:'ASR',translation:'Dịch',tts:'TTS',subtitle:'Subtitle API',media:'Media',local:'Local',playback:'Phát video',system:'Hệ thống',models:'Model',voices:'Giọng',status:'Trạng thái'};
    const logMetricNames={segment:'ASR trọn đoạn',resume:'Tiếp tục polling',firstCue:'Phụ đề đầu tiên',cachedCue:'Phụ đề từ cache',firstAudio:'Audio TTS đầu tiên'};
    const logPhaseNames={queue:'Hàng đợi',execute:'Thực thi',request:'Request',http:'Request',poll:'Chờ polling',polling:'Chờ polling',local:'Xử lý local',decode:'Giải mã',vad:'VAD',websocket:'WebSocket',working:'Đang xử lý'};
    function logDuration(ms){return Number.isFinite(ms)?ms<1000?Math.round(ms)+' ms':(ms/1000).toFixed(ms<10000?2:1)+' s':'—';}
    function logMatches(item,kind,state,query){return (!kind||item.kind===kind)&&(!state||(state==='active'?item.state==='running':state==='error'?item.state==='error'||item.level==='error':true))&&(!query||[item.name,item.service,item.model,item.message,item.method,item.path,logMetricNames[item.metric]].filter(Boolean).join(' ').toLocaleLowerCase().includes(query));}
    function selectedServiceForLog(kind){
        if(kind==='translation')return serviceProviderFor($('primaryProvider')?.value);
        if(kind==='tts')return ttsPrimary();
        if(kind==='asr')return subtitleSourceMode==='asr'?serviceProviderFor($('wvAsrPrimary')?.value):null;
        if(kind==='subtitle')return subtitleSourceMode==='api'?serviceProviderFor($('wvSubtitleProvider')?.value):null;
        return null;
    }
    function retrySelectedService(kind){
        if(kind==='asr')return retryAsr();
        if(kind==='translation')return retryTranslation();
        if(kind==='tts')return retryAudio();
        if(kind==='subtitle'){const p=selectedServiceForLog(kind);if(p)resetServiceHealth(p);cancelSubtitleApi();return analyze();}
    }
    function installServiceProblems(parent,kind,changeModel,openLog){
        const box=document.createElement('div');box.className='wvServiceProblems';box.hidden=true;parent.prepend(box);
        const cards=new Map(),kinds=kind==='source'?['asr','subtitle']:kind?[kind]:['asr','subtitle','translation','tts'];
        const write=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
        function refresh(){
            const problems=serviceProblemSnapshot(),visible=[];
            for(const k of kinds){const p=selectedServiceForLog(k);const problem=problems.find(x=>x.kind===k&&(p?x.providerId===p.id||k==='asr'&&x.providerId===(p.modelId||p.id)+'::status':!x.providerId));if(!problem)continue;visible.push(k);
                let card=cards.get(k);if(!card){
                    const wrap=document.createElement('div'),title=document.createElement('strong'),message=document.createElement('div'),state=document.createElement('small'),actions=document.createElement('div');
                    wrap.className='wvServiceProblem';message.setAttribute('role','status');
                    const action=(text,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;actions.append(b);return b;};
                    const retry=action('Thử lại',()=>{retrySelectedService(k);refresh();});action('Đổi model',()=>changeModel(k));action('Xem log',()=>openLog(k));wrap.append(title,message,state,actions);box.append(wrap);card={wrap,title,message,state,retry};cards.set(k,card);
                }
                card.wrap.hidden=false;write(card.title,(logKindNames[k]||k)+' · '+(problem.model||problem.service||'Chưa chọn model'));write(card.message,problem.message);
                const remaining=Math.max(0,Math.ceil((problem.retryAt-Date.now())/1000));
                write(card.state,problem.blocked||problem.classification==='permanent'?'Cần thao tác của bạn':Number.isFinite(remaining)&&remaining>0?'Chờ dịch vụ '+remaining+' giây':'Đã gặp lỗi; xem log hoặc thử lại');
                card.retry.disabled=!p||problem.classification==='cooldown'&&Number.isFinite(remaining)&&remaining>0;
            }
            for(const [k,card] of cards)card.wrap.hidden=!visible.includes(k);box.hidden=!visible.length;
        }
        return {refresh};
    }
    function installLogUI(parent){
        const make=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
        const style=make('style');style.textContent=`
            .wvLogToolbar,.wvLogTabs,.wvLogActions{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin:5px 0}.wvLogToolbar select{width:auto!important;flex:1;min-width:95px}.wvLogToolbar input{width:100%;box-sizing:border-box}.wvLogTabs button[aria-pressed=true]{background:#ddd!important;color:#171717!important}.wvLogCounts{font-size:11px;color:#bbb;margin:6px 0;min-height:16px}.wvLogTable{overflow:auto;max-height:370px;overscroll-behavior:contain;touch-action:pan-y}.wvTraceRow{display:grid;grid-template-columns:minmax(0,1.4fr) 50px minmax(0,1fr);gap:8px;align-items:center;min-width:0;padding:6px 2px;border-bottom:1px solid #ffffff12;font-size:11px}.wvTraceRow[data-child=true]{padding-left:14px}.wvTraceRow[data-error=true]{color:#ffaaaa}.wvTraceName{font:inherit!important;padding:2px!important;margin:0!important;min-height:24px!important;background:transparent!important;border:0!important;text-align:left;overflow-wrap:anywhere}.wvTraceName small{font-size:10px;margin:0;color:#999}.wvTraceDuration{font-variant-numeric:tabular-nums;text-align:right}.wvTraceTrack{height:16px;position:relative;background:repeating-linear-gradient(90deg,#ffffff07 0,#ffffff07 1px,transparent 1px,transparent 25%);overflow:hidden;border-radius:3px}.wvTracePhase{position:absolute;top:2px;height:12px;min-width:2px;border-radius:2px;background:#7e83c7}.wvTracePhase[data-phase=queue]{background:#8b919c}.wvTracePhase[data-phase=execute]{background:#657c8b}.wvTracePhase[data-phase=request],.wvTracePhase[data-phase=http]{background:#61a5e8}.wvTracePhase[data-phase=poll],.wvTracePhase[data-phase=polling]{background:#b48ce3}.wvTracePhase[data-phase=local],.wvTracePhase[data-phase=decode],.wvTracePhase[data-phase=vad]{background:#68bb99}.wvTracePhase[data-phase=websocket]{background:#e2b364}.wvTraceRow[data-running=true] .wvTraceTrack{outline:1px solid #ffffff25}.wvLogLegend{font-size:10px;color:#aaa;line-height:1.6}.wvLogAxis{display:flex;justify-content:space-between;font-size:10px;color:#aaa;margin:5px 0}.wvTraceDetail{font:11px/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;padding:8px;background:#ffffff08;border-radius:6px;max-height:260px;overflow:auto;user-select:text}.wvLogEvent{padding:7px 2px;border-bottom:1px solid #ffffff13;font-size:11px;overflow-wrap:anywhere}.wvLogEvent small{font-size:10px;margin:0}.wvLogEvent[data-error=true]{color:#ffaaaa}.wvLogStats table{width:100%;border-collapse:collapse;font-size:10px}.wvLogStats td,.wvLogStats th{padding:5px 3px;text-align:right;border-bottom:1px solid #ffffff13}.wvLogStats td:first-child,.wvLogStats th:first-child{text-align:left}.wvServiceProblem{padding:9px;background:#5b33332e;border:1px solid #c4826845;border-radius:8px;margin:6px 0;font-size:11px;overflow-wrap:anywhere}.wvServiceProblem strong{display:block;margin-bottom:4px}.wvServiceProblem small{margin:4px 0}.wvServiceProblem button{font-size:11px}.wvServiceProblems{margin:4px}.wvLogHelp{font-size:10px;color:#aaa}.wvTraceName small{display:block}.wvLogStats{overflow:auto}
            @media(pointer:coarse){.wvTraceName,.wvServiceProblem button,.wvLogToolbar select,.wvLogActions button,.wvLogTabs button{min-height:44px!important}}
            .wvLogEmpty{padding:14px 2px;color:#aaa;font-size:11px}
        `;root.append(style);
        const tabs=make('div','wvLogTabs'),waterfallButton=make('button','','Waterfall'),eventsButton=make('button','','Log');tabs.append(waterfallButton,eventsButton);
        const toolbar=make('div','wvLogToolbar'),kind=make('select'),state=make('select'),search=make('input');kind.setAttribute('aria-label','Lọc dịch vụ');state.setAttribute('aria-label','Lọc trạng thái');search.type='search';search.placeholder='Tìm dịch vụ, model hoặc tác vụ';search.setAttribute('aria-label',search.placeholder);
        kind.add(new Option('Tất cả dịch vụ',''));for(const [value,name] of Object.entries(logKindNames))kind.add(new Option(name,value));for(const [name,value] of [['Tất cả trạng thái',''],['Đang chạy','active'],['Lỗi','error']])state.add(new Option(name,value));toolbar.append(kind,state,search);
        const actions=make('div','wvLogActions'),record=make('button'),clear=make('button','','Xóa lịch sử'),json=make('button','','Xuất JSON'),chrome=make('button','','Chrome Trace'),zoom=make('select'),followLabel=make('label'),follow=make('input');
        zoom.setAttribute('aria-label','Khoảng thời gian Waterfall');for(const [name,value] of [['Vừa khung','fit'],['30 giây','30'],['2 phút','120'],['5 phút','300']])zoom.add(new Option(name,value));follow.type='checkbox';follow.checked=true;followLabel.append(follow,document.createTextNode(' Theo dõi'));actions.append(record,clear,json,chrome,zoom,followLabel);
        const counts=make('div','wvLogCounts'),stats=make('details','wvLogStats'),statsBody=make('div');stats.append(make('summary','','Độ trễ API và tác vụ trong phiên'),statsBody);
        const legend=make('div','wvLogLegend','Xám: hàng đợi · Xám xanh: tác vụ cha · Xanh dương: request · Tím: chờ polling · Xanh lá: local · Vàng: WebSocket'),axis=make('div','wvLogAxis'),fromLabel=make('span'),toLabel=make('span');axis.append(fromLabel,toLabel);
        const rows=make('div','wvLogTable'),events=make('div','wvLogTable'),detail=make('pre','wvTraceDetail');detail.hidden=true;
        const help=make('small','wvLogHelp','Request là thời gian từ lúc gửi đến khi nhận xong phản hồi. Chưa tách được upload, TTFB hay thời gian xử lý trên server. Bản xuất dùng mã model và lược bỏ đường dẫn, thông báo tự do cùng nội dung yêu cầu.');
        parent.append(tabs,toolbar,counts,stats,actions,legend,axis,rows,events,detail,help);
        let view='waterfall',selected='',eventSignature='',statsSignature='',frozenNow=null,currentChildren=new Map();const expanded=new Set(),rowNodes=new Map();
        const write=(n,t)=>{if(n.textContent!==t)n.textContent=t;};
        function showView(value){view=value;waterfallButton.setAttribute('aria-pressed',String(view==='waterfall'));eventsButton.setAttribute('aria-pressed',String(view==='log'));rows.hidden=legend.hidden=axis.hidden=zoom.hidden=view!=='waterfall';events.hidden=view!=='log';eventSignature='';refresh();}
        waterfallButton.onclick=()=>showView('waterfall');eventsButton.onclick=()=>showView('log');
        record.onclick=()=>{traceSetRecording(!traceSnapshot().recording);refresh();};clear.onclick=()=>{traceClear();selected='';eventSignature='';refresh();};json.onclick=()=>download('web-voiceover-log.json',traceExport('json'),false);chrome.onclick=()=>download('web-voiceover-trace.json',traceExport('chrome'),false);
        for(const input of [kind,state,zoom])input.onchange=()=>{eventSignature=statsSignature='';refresh();};search.oninput=()=>{eventSignature=statsSignature='';refresh();};follow.onchange=()=>{frozenNow=follow.checked?null:traceSnapshot().now;refresh();};stats.ontoggle=()=>{statsSignature='';if(stats.open)refresh();};
        function renderStats(){
            if(!stats.open)return;const q=search.value.trim().toLocaleLowerCase(),groups=perfSnapshot().groups.filter(g=>(g.scope==='request'||g.metric)&&logMatches(g,kind.value,'',q)&&(!state.value||(state.value==='active'?g.active:g.errors)));
            const sig=JSON.stringify(groups);if(sig===statsSignature)return;statsSignature=sig;statsBody.replaceChildren();
            statsBody.append(make('small','wvLogHelp','p50/p95 của các lượt thành công trong phiên. Phụ đề tính từ khi bắt đầu chuẩn bị audio. Audio TTS tính từ yêu cầu tạo âm thanh tới khi có bản đầu tiên trong cache. Vẫn đo khi tạm dừng ghi log.'));
            if(!groups.length){statsBody.append(make('div','wvLogEmpty','Chưa có số đo phù hợp.'));return;}
            const table=make('table'),head=make('tr');for(const name of ['Dịch vụ / model','Xong','Lỗi','p50','p95'])head.append(make('th','',name));table.append(head);
            for(const g of groups){const tr=make('tr');for(const t of [(logKindNames[g.kind]||g.kind)+' · '+(logMetricNames[g.metric]||g.method||'WS')+' '+(g.model||g.service),String(g.count),String(g.errors),logDuration(g.p50),logDuration(g.p95)])tr.append(make('td','',t));table.append(tr);}statsBody.append(table);
        }
        function renderDetail(span,now){
            detail.hidden=!span;if(!span)return;const phases=span.phases.map(p=>(logPhaseNames[p.name]||p.name)+': '+logDuration((p.end??now)-p.start));
            const text=[span.name,(span.service||'')+(span.model?' · '+span.model:''),'Trạng thái: '+span.state,(span.method||'')+' '+(span.path||''),span.status?'HTTP '+span.status:'','Tổng: '+logDuration(span.duration),...phases];
            if(Number.isFinite(span.bytes))text.push('Body nhận: '+span.bytes.toLocaleString('vi-VN')+' byte (không phải kích thước trên đường truyền)');
            if(Number.isFinite(span.sentBytes))text.push('Body gửi: '+span.sentBytes.toLocaleString('vi-VN')+' byte');
            if(span.audioSeconds>0&&span.state==='success')text.push('Audio: '+span.audioSeconds.toFixed(2)+' s · RTF lượt hoàn tất: '+(span.duration/1000/span.audioSeconds).toFixed(3));
            if(span.error)text.push('Lỗi: '+span.error);write(detail,text.filter(Boolean).join('\n'));
        }
        function renderSpans(snapshot,filtered){
            const now=frozenNow??snapshot.now,allIds=new Set(filtered.map(s=>s.id)),children=new Map();for(const span of filtered)if(span.parentId&&allIds.has(span.parentId)){const list=children.get(span.parentId)||[];list.push(span);children.set(span.parentId,list);}
            for(const id of expanded)if(!allIds.has(id))expanded.delete(id);
            currentChildren=children;const visible=[],append=span=>{visible.push(span);if(expanded.has(span.id)||state.value)for(const child of children.get(span.id)||[])append(child);};for(const span of filtered)if(!span.parentId||!allIds.has(span.parentId))append(span);
            const limit=250,list=visible.slice(-limit),min=Math.min(now,...filtered.map(s=>s.start)),end=Math.max(min+1000,...filtered.map(s=>s.end??now)),window=zoom.value==='fit'?Math.max(1000,end-min):Number(zoom.value)*1000,start=zoom.value==='fit'?min:Math.max(min,now-window),range=window;
            write(fromLabel,'+'+((start-min)/1000).toFixed(1)+' s');write(toLabel,'+'+((start+range-min)/1000).toFixed(1)+' s'+(visible.length>limit?' · '+limit+'/'+visible.length+' dòng':''));
            const liveIds=new Set(list.map(s=>s.id));for(const [id,n] of rowNodes)if(!liveIds.has(id)){n.wrap.remove();rowNodes.delete(id);}
            let previous=null;for(const span of list){let nodes=rowNodes.get(span.id);if(!nodes){const wrap=make('div','wvTraceRow'),name=make('button','wvTraceName'),title=make('span'),sub=make('small'),duration=make('div','wvTraceDuration'),track=make('div','wvTraceTrack');name.type='button';name.append(title,sub);wrap.append(name,duration,track);name.onclick=()=>{selected=span.id;if(currentChildren.has(span.id)){if(expanded.has(span.id))expanded.delete(span.id);else expanded.add(span.id);}refresh();};nodes={wrap,name,title,sub,duration,track};rowNodes.set(span.id,nodes);}
                if(previous?previous.nextSibling!==nodes.wrap:rows.firstChild!==nodes.wrap)rows.insertBefore(nodes.wrap,previous?previous.nextSibling:rows.firstChild);previous=nodes.wrap;
                nodes.wrap.dataset.child=String(!!span.parentId&&allIds.has(span.parentId));nodes.wrap.dataset.error=String(span.state==='error');nodes.wrap.dataset.running=String(span.state==='running');nodes.name.setAttribute('aria-pressed',String(selected===span.id));
                write(nodes.title,(children.has(span.id)?expanded.has(span.id)?'▾ ':'▸ ':'')+(span.name||span.method||logKindNames[span.kind]||span.kind));write(nodes.sub,(span.service||span.model||logKindNames[span.kind]||span.kind)+' · '+(span.state==='running'?(logPhaseNames[span.phase]||span.phase||'Đang chạy'):span.state==='success'?'Xong':span.state==='error'?'Lỗi':span.state==='abort'?'Đã hủy':'Đang chờ'));
                write(nodes.duration,logDuration(span.end!=null?span.duration:Math.max(0,now-span.start)));
                const geometry=[start,range,span.end??now,span.phase].join('|');
                if(nodes.geometry===geometry)continue;
                nodes.geometry=geometry;nodes.track.replaceChildren();for(const phase of span.phases){const a=Math.max(start,phase.start),b=Math.min(start+range,phase.end??now);if(b<a)continue;const bar=make('i','wvTracePhase');bar.dataset.phase=phase.name;bar.style.left=((a-start)/range*100)+'%';bar.style.width=Math.max(.2,(b-a)/range*100)+'%';bar.title=(logPhaseNames[phase.name]||phase.name)+' · '+logDuration((phase.end??now)-phase.start);nodes.track.append(bar);}
            }
            if(!list.length){if(!rows.querySelector('.wvLogEmpty'))rows.append(make('div','wvLogEmpty','Chưa có tác vụ phù hợp. Các tác vụ mới sẽ xuất hiện tại đây.'));}else rows.querySelector('.wvLogEmpty')?.remove();
            renderDetail(list.find(s=>s.id===selected),now);
        }
        function renderEvents(snapshot,filtered){
            const sig=JSON.stringify(filtered.map(e=>[e.id,e.count,e.message]));if(sig===eventSignature)return;eventSignature=sig;const oldTop=events.scrollTop,wasAtBottom=events.scrollHeight-events.scrollTop-events.clientHeight<32;events.replaceChildren();
            for(const event of filtered.slice(-250)){const row=make('div','wvLogEvent');row.dataset.error=String(event.level==='error');row.append(make('small','',(event.wallTime?new Date(event.wallTime).toLocaleTimeString('vi-VN',{hour12:false}):'+'+(event.time/1000).toFixed(1)+'s')+' · '+(logKindNames[event.kind]||event.kind)+(event.service?' · '+event.service:'')),make('div','',event.message+(event.count>1?' ×'+event.count:'')));events.append(row);}
            if(!filtered.length)events.append(make('div','wvLogEmpty','Chưa có sự kiện phù hợp.'));events.scrollTop=follow.checked&&wasAtBottom?events.scrollHeight:oldTop;
        }
        function refresh(){
            const snapshot=traceSnapshot(),query=search.value.trim().toLocaleLowerCase();write(record,snapshot.recording?'Tạm dừng ghi':'Tiếp tục ghi');record.setAttribute('aria-pressed',String(snapshot.recording));
            const filtered=snapshot.spans.filter(s=>logMatches(s,kind.value,state.value,query)),filteredEvents=snapshot.events.filter(e=>logMatches(e,kind.value,state.value,query));
            const active=filtered.filter(s=>s.state==='running').length,failed=filtered.filter(s=>s.state==='error').length;write(counts,view==='waterfall'?filtered.length+' tác vụ · '+active+' đang chạy · '+failed+' lỗi'+(!snapshot.recording?' · Đã tạm dừng ghi':''):filteredEvents.length+' sự kiện · '+filteredEvents.filter(e=>e.level==='error').length+' lỗi'+(!snapshot.recording?' · Đã tạm dừng ghi':''));
            renderStats();if(view==='waterfall')renderSpans(snapshot,filtered);else{detail.hidden=true;renderEvents(snapshot,filteredEvents);}
        }
        showView('waterfall');
        return {refresh,filter(value){kind.value=Object.hasOwn(logKindNames,value)?value:'';state.value='';search.value='';eventSignature=statsSignature='';}};
    }

    // Universal launcher. Preserve the live settings controls and handlers.
    function installControlLayout(position){
        const section=root.querySelector('section'),bar=root.querySelector('header'),body=$('body');
        const pane=n=>root.querySelector('[data-pane="'+n+'"]');
        const label=id=>$(id)?.closest('label')||$(id);
        const make=(tag,cls='',text='')=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
        const paths={audio:'M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4',source:'M4 5h16v14H4zM10 10a2 2 0 1 0 0 4m8-4a2 2 0 1 0 0 4',translate:'M3 5h12M9 2v3m3 0q-1 9-9 12M5 7q3 7 10 10m0 4 4-10 4 10m-7-3h6',engine:'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zm-6 8a6 6 0 0 0 12 0m-6 6v4m-3 0h6',font:'M3 5h18M12 5v15M8 20h8',sync:'M4 7h16l-4-4M20 17H4l4 4',merge:'M4 5h5l9 14m-14 0h5L18 5m-5 0h5v5m-5 9h5v-5',buffer:'M3 4h18v5H3zM3 15h18v5H3z',logs:'M4 5h16M4 12h16M4 19h16M8 3v4M15 10v4M11 17v4',volume:'M3 9v6h4l5 4V5L7 9H3zm13-1q6 4 0 8',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',close:'m6 6 12 12M18 6 6 18',check:'m5 12 4 4L19 6'};
        const svg=id=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[id]+'"/></svg>';
        const pages=[['source','Nguồn phụ đề','source'],['translate','Dịch thuật','translate'],['engine','Giọng đọc','engine'],['volume','Âm lượng','volume'],['font','Caption','font'],['advanced','Cài đặt nâng cao','sync']];
        const style=make('style');style.textContent=":host{color-scheme:dark}\nsection,section.collapsed{position:relative;display:block;width:max-content;max-width:none;max-height:none;padding:0;overflow:visible;border:0;border-radius:0;background:transparent;box-shadow:none;color:#f4f4f4;font:13px/1.4 Arial,sans-serif}\nsection>header{position:static;display:flex;min-height:0;padding:0;margin:0;gap:0;background:transparent;touch-action:none;user-select:none}\n.wvLauncher{display:grid;place-items:center;position:relative;width:40px;height:40px;padding:0;margin:0;border:1px solid #ffffff20;border-radius:50%;background:#181818dc;color:#f4f4f4;box-shadow:0 2px 8px #0004;cursor:pointer;touch-action:none;backdrop-filter:blur(10px)}\n.wvLauncher:hover,.wvLauncher[aria-expanded=true]{background:#363636ed}\n.wvLauncher svg{width:23px;height:23px}.wvDot{position:absolute;right:5px;bottom:5px;width:6px;height:6px;border-radius:50%;background:#777;box-shadow:0 0 0 2px #181818}\n.wvLauncher[data-active=true] .wvDot{background:#8adbb2}.wvLauncher[data-active=false] svg{opacity:.65}\n.wvLauncher svg,.wvMenuPanel svg{stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}\n.wvMenuPanel{position:absolute;z-index:5;display:flex;flex-direction:column;box-sizing:border-box;width:290px;overflow:hidden;background:#222222f2;color:#f5f5f5;border:1px solid #ffffff15;border-radius:12px;box-shadow:0 6px 24px #0007;backdrop-filter:blur(14px);font:13px/1.45 Arial,sans-serif;overscroll-behavior:contain}\n.wvMenuHead{flex:none;display:flex;align-items:center;gap:8px;min-height:38px;padding:5px 8px;border-bottom:1px solid #ffffff15;box-sizing:border-box}\n.wvMenuHead b{min-width:0;flex:1;font-size:13px;font-weight:600}\n.wvMenuHead button{display:grid;place-items:center;flex:none;width:28px;height:28px;margin:0;padding:4px;border:0;background:transparent;color:inherit;border-radius:50%}\n.wvMenuHead button:hover{background:#ffffff18}.wvMenuHead svg{width:17px;height:17px}\n.wvMenuScroll{min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#666 transparent;padding:4px 0}\n.wvHome,.wvChoices{padding:0 4px}.wvMenuRow{display:flex;align-items:center;width:100%;min-height:36px;box-sizing:border-box;gap:9px;padding:8px;margin:0;border:0;border-radius:5px;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}\n.wvMenuRow:hover,.wvMenuRow:focus-visible{background:#ffffff14}.wvMenuRow .wvLabel{flex:1;min-width:0}.wvMenuRow .wvValue{max-width:46%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#bdbdbd;font-size:11px;flex:none}\n.wvMenuRow svg{width:17px;height:17px;flex:none;vertical-align:middle}.wvMenuRow .wvArrow svg{width:13px;height:13px;color:#bdbdbd}\n.wvSwitch{width:33px;height:18px;border-radius:20px;background:#666;position:relative;flex:none}.wvSwitch:after{content:\"\";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eee;transition:transform .15s}\n.wvMenuRow[aria-checked=true] .wvSwitch{background:#e8e8e8}.wvMenuRow[aria-checked=true] .wvSwitch:after{transform:translateX(15px);background:#292929}\n.wvPage{padding:5px 10px 9px;min-width:0;overflow-wrap:anywhere}.wvPage .tabpane{overflow:visible}.wvPage .group,.wvPage details{background:transparent;border:0;border-radius:0;border-bottom:1px solid #ffffff13;padding:7px 0;margin:3px 0}\n.wvPage .group>b,.wvPage summary,.wvPage .sectionTitle{font-size:12px;color:#e4e4e4}.wvPage label{margin:6px 0}.wvPage small{color:#aaa}\n.wvPage button:not(.wvMenuRow){border:0;background:#ffffff12;color:#eee;border-radius:6px;min-height:30px;padding:5px 9px;margin:3px 2px}\n.wvPage button:not(.wvMenuRow):hover{background:#ffffff26}\n.wvPage select,.wvPage input:not([type=checkbox]):not([type=range]):not([type=color]),.wvPage textarea{background:#333;color:#eee;border:1px solid #ffffff20;border-radius:6px;min-height:30px;padding:5px 7px}\n.wvPage input[type=range]{accent-color:#ddd;width:100%;max-width:none}.wvPage input[type=checkbox]{accent-color:#ddd;width:16px;height:16px}\n.wvPage .metric,.wvPage .metric.wide{background:#ffffff08;border:0;border-radius:6px}.wvPage .meter i{background:#bbb}.wvPage #status{color:#ddd;border:0;padding:4px 0;max-height:none}\n.wvPage #volumeControls{display:block}.wvPage #volumeControls label{margin:8px 0}\n.wvPage .wvChoiceSource{display:none!important}.wvPage .wvChoiceLink{padding:8px 4px}.wvPage .wvChoiceLink:disabled{opacity:.4}\n.wvMenuFoot{flex:none;padding:5px 9px;border-top:1px solid #ffffff13;color:#999;font-size:10px}\n@media (pointer:coarse){.wvLauncher{width:42px;height:42px} .wvMenuRow{min-height:34px}.wvHome .wvMenuRow{padding-top:4px;padding-bottom:4px}.wvHome #videoControls{padding:4px 8px}.wvHome #videoTime{white-space:nowrap}.wvHome #videoRate{max-width:66px}.wvMenuHead button{width:34px;height:34px}}";style.textContent+="\n.wvMenuPanel{font-size:13px}.wvMenuRow{min-height:36px;padding:7px 8px}.wvMenuRow[aria-pressed=true]{background:#ffffff12}.wvMenuRow:disabled{opacity:.45;cursor:default}.wvMenuHead{background:#242424;min-height:40px}\n.wvMenuFoot{padding:4px 9px;font-size:10px}.wvPage{padding:5px 8px 8px}\n.wvPage .group,.wvPage details{margin:0;padding:5px 0;border:0}.wvPage .group:empty{display:none}.wvPage .group>b{display:block;margin:5px 3px;font-size:11px;color:#aaa;font-weight:500}\n.wvPage .wvField{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:34px;padding:3px 5px;margin:0;box-sizing:border-box}.wvField>span:first-child{flex:1;min-width:0}\n.wvPage .wvToggleField input[type=checkbox]{appearance:none;-webkit-appearance:none;position:relative;width:32px;height:18px;flex:none;margin:0;border:0;border-radius:20px;background:#666;cursor:pointer;vertical-align:middle}\n.wvPage .wvToggleField input[type=checkbox]:before{content:\"\";position:absolute;left:2px;top:2px;width:14px;height:14px;background:#eee;border-radius:50%;transition:transform .15s}\n.wvPage .wvToggleField input[type=checkbox]:checked{background:#ddd}.wvPage .wvToggleField input[type=checkbox]:checked:before{transform:translateX(14px);background:#292929}\n.wvPage .wvField input:disabled{opacity:.4;cursor:default}.wvPage .wvField input[type=number]{width:68px;max-width:42%;flex:none;text-align:right;height:28px;min-height:28px}.wvPage .wvField input[type=color]{width:38px;height:24px;flex:none;border:0;background:#444;border-radius:5px;padding:2px}\n.wvPage .wvSelectLabel{display:block;margin:0;padding:0}.wvPage .wvChoiceLink{min-height:34px;padding:6px 4px;gap:5px}.wvPage .wvChoiceLink>span:first-child{display:none}.wvPage .wvChoiceLink .wvValue{max-width:48%}\n.wvPage .rangeLabel,.wvPage .wvVolumeField{display:flex;flex-direction:column;padding:5px;margin:1px 0;gap:2px}.wvPage .rangeHead{font-size:12px}.wvPage input[type=range]{height:18px;max-width:none;margin:1px 0;padding:0}\n.wvPage #captionPreview{height:56px;background:#141414;margin:3px 0 6px}.wvPage .compactGrid,.wvPage .pair{display:block}.wvPage .compactGrid label{margin:0}\n.wvPage .wvDetailLink{border-top:1px solid #ffffff10;margin-top:3px}.wvPage .wvDetailLink>span:first-child{display:none}\n.wvPage .wvSourceSummary{padding:8px;background:#ffffff08;border-radius:8px;margin:2px 0 5px;overflow-wrap:anywhere}.wvSourceSummary b{display:block;font-size:13px}.wvSourceSummary small{font-size:11px;margin:2px 0}\n.wvPage .wvAction{width:100%;margin:4px 0!important}.wvPage #media{color:#ccc}.wvPage #status{color:#bdbdbd;font-size:11px}\n.wvPage .wvSection{display:block;color:#bdbdbd;font-size:11px;font-weight:500;margin:8px 5px 3px}.wvPage .metrics{display:flex;flex-direction:column;gap:2px;margin:3px 0 6px}\n.wvPage .metric{display:flex;justify-content:space-between;align-items:center;gap:6px;background:transparent;padding:4px 5px}.wvPage .metric span{margin:0;color:#aaa}.wvPage .metric strong{font-size:12px;font-weight:500;text-align:right}.wvPage .metric.wide{display:grid;grid-template-columns:1fr auto;padding:8px;background:#ffffff09}.wvPage .metric.wide strong{font-size:14px}.wvPage .metric.wide .meter{grid-column:1/-1;height:4px;background:#ffffff20;margin:3px 0 0}.wvPage .metric.wide span{display:inline}.wvPage .metric[data-warning=true] strong{color:#efb68a}\n.wvPage #inspectSummary,.wvPage #inspectDetail{background:#181818;max-height:none!important;overflow-wrap:anywhere;padding:5px;white-space:pre-wrap}\n.wvPage [data-pane=\"3\"] .compactGrid label{display:flex;grid-template-columns:none;gap:5px}.wvPage [data-pane=\"3\"] .compactGrid label span:first-child{flex:1}\n@media (pointer:coarse){.wvPage .wvField,.wvPage .wvChoiceLink{min-height:40px}.wvPage input[type=range]{height:24px}}\n";root.append(style);
        const polish=make('style');polish.textContent=`
            .wvTtsModelSettings{padding:7px 0;border-bottom:1px solid #ffffff18}.wvTtsModelSettings select,.wvTtsModelSettings textarea{width:100%;min-height:36px;box-sizing:border-box}.wvVolumeField input[type=range]{width:100%;max-width:none;touch-action:pan-y}.wvMenuRow{min-height:40px}.wvMenuHead button{width:36px;height:36px}.wvMenuPanel [hidden]{display:none!important}
            .wvMenuPanel{isolation:isolate}.wvMenuPanel[data-compact=true] .wvMenuFoot{display:none}.wvPage,.wvMenuScroll{scrollbar-gutter:stable}
            .wvPage textarea{min-height:92px;max-height:240px;resize:vertical;line-height:1.45;font:12px/1.45 ui-monospace,monospace}
            .wvPage input:not([type=checkbox]):not([type=range]):not([type=color]){min-width:0;box-sizing:border-box}
            .wvChoiceSearch{box-sizing:border-box;width:calc(100% - 8px);margin:5px 4px 7px;padding:7px 9px;border-radius:7px;min-height:34px}
            .wvChoices .wvMenuRow .wvLabel{white-space:normal;overflow-wrap:anywhere}.wvEmpty{padding:8px}
            .wvPage .wvTrackChoice{align-items:flex-start;flex-wrap:wrap}.wvPage .wvTrackChoice .wvLabel{flex-basis:100%;font-size:11px;color:#aaa}
            .wvPage .wvTrackChoice .wvValue{flex:1;max-width:none;white-space:normal;overflow-wrap:anywhere;color:#eee;text-align:left}
            .wvPage .wvTrackChoice .wvArrow{align-self:center}.wvSourceSummary b{font-size:12px}.wvSourceSummary small{margin:4px 0 0}
            .wvBufferSummary{border-top:1px solid #ffffff15;padding:7px 5px;font-size:11px;color:#aaa}
            #wvServiceManager{padding:0;min-width:0}#wvServiceManager input,#wvServiceManager select,#wvServiceManager textarea{max-width:100%}
            .wvMenuHead button:focus-visible,.wvMenuRow:focus-visible{outline:2px solid #8ecfff;outline-offset:-2px}
            .wvMenuPanel{touch-action:pan-y;max-width:calc(100vw - 16px)}.wvMenuScroll{flex:1 1 auto;overflow-y:auto;overflow-x:hidden;touch-action:pan-y;min-height:0;-webkit-overflow-scrolling:touch}
            .wvMenuHead,.wvMenuActions,.wvMenuFoot{flex-shrink:0}.wvMenuHead b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
            .wvMenuActions{display:flex;flex-direction:column;background:#242424;border-top:1px solid #ffffff20;padding:5px 8px;overflow:hidden;overscroll-behavior:contain;touch-action:pan-y;box-sizing:border-box}
            .wvMenuActions .wvServiceStatus{flex:1 1 auto;min-height:0;font:11px/1.4 Arial;max-height:54px;overflow:auto;margin:2px 0 5px}
            .wvMenuActions .wvServiceActions{flex:0 0 auto;display:flex;gap:6px}.wvMenuActions button{flex:1;border:0;border-radius:6px;min-height:34px;background:#414141;color:#fff;margin:0;padding:6px 10px}
            .wvMenuActions button:first-child{background:#dedede;color:#181818}.wvMenuPanel textarea{max-width:100%;box-sizing:border-box}
            .wvMenuScroll>*{min-width:0}.wvMenuPanel #duckSettings{border-top:1px solid #ffffff12;margin-top:6px;padding-top:5px}
            @media (pointer:coarse){.wvMenuActions button,.wvMenuScroll .wvAction,.wvMenuScroll .wvRow,.wvMenuHead button{min-height:44px}.wvMenuScroll input[type=number],.wvMenuScroll input[type=text],.wvMenuScroll input[type=url],.wvMenuScroll input[type=search],.wvMenuScroll textarea{font-size:16px}}
        `;root.append(polish);
        const stash=make('div');stash.hidden=true;section.append(stash);stash.append($('ttsToggle'),$('collapse'),$('videoControls'));
        bar.replaceChildren();
        const launch=make('button','wvLauncher');launch.type='button';launch.title='Cài đặt thuyết minh';launch.setAttribute('aria-label',launch.title);launch.setAttribute('aria-expanded','false');launch.innerHTML=svg('audio');launch.append(make('span','wvDot'));bar.append(launch);
        const panel=make('div','wvMenuPanel');panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Cài đặt thuyết minh');section.append(panel);
        const head=make('div','wvMenuHead'),back=make('button'),title=make('b','','Web Voice-over'),closeButton=make('button');back.type=closeButton.type='button';back.innerHTML=svg('left');closeButton.innerHTML=svg('close');back.setAttribute('aria-label','Quay lại');closeButton.setAttribute('aria-label','Đóng');head.append(back,title,closeButton);panel.append(head);
        const scroll=make('div','wvMenuScroll'),home=make('div','wvHome'),choices=make('div','wvChoices'),actionDock=make('div','wvMenuActions');actionDock.hidden=true;panel.append(scroll,actionDock);scroll.append(home,choices);
        panel.append(make('div','wvMenuFoot','Web Voice-over v'+VERSION+' · '+siteAdapter.id));
        const contents={};
        function content(id,nodes){const p=make('div','wvPage');p.hidden=true;p.append(...nodes);scroll.append(p);contents[id]=p;}
        const syncGroups=[label('minRate').closest('.group'),label('videoFloor').closest('.group'),$('sync')].filter(Boolean);
        const speedBox=make('div');content('speed',[speedBox]);
        pane(0).prepend($('status'));$('status').style.maxHeight='none';$('status').style.overflow='visible';
        if(siteAdapter.id!=='bilibili')label('api').hidden=true;
        label('subVisible').hidden=false;
        for(const [id,n] of [['source',0],['translate',1],['engine',2],['buffer',3],['logs',4],['font',5]]){const p=pane(n);p.hidden=false;content(id,[p]);}
                content('volume',[$('volumeControls'),$('duckControls')]);body.hidden=true;
        // Keep commonly used actions on the first page and move advanced settings to a page stack.
        const source=pane(0),caption=pane(5),translation=pane(1),enginePane=pane(2),buffer=pane(3),logs=pane(4);
        const detailsPages=[],parentPages=new Map(),pageNames=new Map(pages.map(([id,title])=>[id,title]));
        content('advanced',[]);
        for(const [id,title] of [['speed','Tốc độ và đồng bộ'],['logs','Log dịch vụ']]){
            parentPages.set(id,'advanced');pageNames.set(id,title);detailsPages.push({id,title,parent:'advanced'});
        }
        function advanced(id,title,parent,nodes){
            const live=[...new Set(nodes.filter(Boolean))];if(!live.length)return;
            content(id,live);parentPages.set(id,parent);pageNames.set(id,title);detailsPages.push({id,title,parent});
        }
        function detachDetails(el){if(!el)return [];const kids=[...el.children].filter(e=>e.tagName!=='SUMMARY');el.remove();return kids;}
        pageNames.set('buffer','Buffer');
        const sourceSummary=make('div','wvSourceSummary'),sourceCount=make('b'),sourceTitle=make('small');sourceSummary.append(sourceCount,sourceTitle);source.prepend(sourceSummary);
        sourceTitle.append($('media'));$('load').classList.add('wvAction');$('load').textContent='Quét lại phụ đề';
        const verifyBox=$('verified').closest('details');advanced('source-info','Thông tin nguồn','source',detachDetails(verifyBox));
        const context=$('contextAuto').closest('details'),prompt=$('promptSingle').closest('details');
        const providerGroup=$('wvServiceManager');
        advanced('translation-context','Ngữ cảnh dịch','translate',detachDetails(context));
        advanced('translation-prompt','Prompt dịch','translate',detachDetails(prompt));
        advanced('services','Dịch vụ và model','advanced',[providerGroup]);
        stash.append($('languageProviderNote'));
        stash.append($('translationStatus'));
        const mergeGroup=label('mergeCue').closest('.group'),musicDetails=$('skipMusic').closest('details'),fontDetails=$('subFont').closest('details');caption.append($('export'));
        advanced('caption-style','Kiểu chữ và nền','font',detachDetails(fontDetails));
        advanced('caption-process','Xử lý lời thoại','advanced',[mergeGroup,...detachDetails(musicDetails)]);
        const cfg=$('batchMax').closest('details');advanced('buffer-config','Cấu hình buffer','buffer',detachDetails(cfg));
        const logsUI=installLogUI($('wvServiceLogs'));
        for(const e of [buffer.querySelector('b'),...buffer.querySelectorAll(':scope > b')].filter(Boolean))e.classList.add('wvSection');
        // Retain access to video defaults without duplicating the player's own control bar.
        const videoRate=$('videoRate'),videoTime=$('videoTime');
        const playbackBar=$('videoControls');home.prepend(playbackBar);
        function speedSlider(id,text,min,max,step,value,handler){const l=make('label','wvVolumeField'),head=make('span','rangeHead'),out=make('output'),input=make('input');input.id=id;out.id=id+'Out';Object.assign(input,{type:'range',min,max,step,value});input.setAttribute('aria-label',text);head.append(make('span','',text),out);l.append(head,input);input.oninput=()=>{out.textContent=Number(input.value).toFixed(2)+'×';handler(Number(input.value));};out.textContent=Number(value).toFixed(2)+'×';speedBox.append(l);return input;}
        const videoSlider=speedSlider('wvVideoSpeed','Tốc độ video',.5,3,.05,preferredRate??baseVideoRate(),onUserVideoRate);
        let savedSpeech=1;try{const v=localStorage.getItem('wv-tts-preferred-rate');if(v!==null&&Number.isFinite(+v))savedSpeech=clamp(+v,.5,2);}catch{}
        const speechSlider=speedSlider('ttsPreferredRate','Tốc độ TTS ưu tiên',.5,2,.05,savedSpeech,v=>{try{localStorage.setItem('wv-tts-preferred-rate',String(v));}catch{}onSyncSettingsChange();});
        const syncDetails=make('details');syncDetails.append(make('summary','','Cài đặt đồng bộ'),...syncGroups.filter(x=>x!==$('sync')));speedBox.append(syncDetails,$('sync'));
        const resetSpeed=make('button','wvAction','Khôi phục mặc định');resetSpeed.onclick=()=>{videoSlider.value='1';videoSlider.oninput();speechSlider.value='1';speechSlider.oninput();$('minRate').value='.9';$('rate').value='1.5';for(const [id,v] of [['minRate',.9],['rate',1.5],['videoFloor',80],['syncOffset',0]]){$(id).value=v;$(id).dispatchEvent(new Event('change',{bubbles:true}));}};speedBox.append(resetSpeed);
        stash.append($('edgeVoice'),$('voices'),$('customTtsVoice'));
        const apiLabel=label('api');contents['source-info'].append(apiLabel,$('sourceLanguageInfo'));
        const subtitleApiLabel=make('label','','Model Subtitle API'),subtitleApiSelect=make('select');subtitleApiSelect.id='wvSubtitleProvider';subtitleApiLabel.append(subtitleApiSelect);
        const sourceMode=make('select');sourceMode.id='wvSubtitleSource';for(const [id,title] of [['soft','Softsub'],['api','Subtitle API'],['asr','ASR API']])sourceMode.add(new Option(title,id));sourceMode.value=subtitleSourceMode;
        const sourceLabel=make('label','','Loại nguồn');sourceLabel.append(sourceMode);sourceSummary.after(sourceLabel);
        const asrMain=make('select');asrMain.id='wvAsrPrimary';
        const asrMainLabel=make('label','','Model ASR');asrMainLabel.append(asrMain);
        const asrStart=make('button','','Bắt đầu / tiếp tục ASR'),asrCancel=make('button','','Dừng ASR'),asrStatus=make('small','','Chưa bắt đầu');
        asrStart.id='wvAsrStart';asrCancel.id='wvAsrCancel';asrStatus.id='wvAsrStatus';asrCancel.disabled=true;
        const asrActions=make('div');asrActions.append(asrStart,asrCancel,asrStatus);
        source.append(subtitleApiLabel,asrMainLabel,asrActions);
        const applySource=make('button','wvAction','Áp dụng nguồn');source.append(applySource);
        const asrBufferStatus=make('small','','Chưa bắt đầu');asrBufferStatus.id='wvAsrBufferStatus';
        const asrLogLink=make('button','','Xem log dịch vụ');asrLogLink.onclick=()=>{logsUI.filter('asr');show('logs');};asrActions.append(asrLogLink);
        const bufferLogLink=make('button','','Log và độ trễ dịch vụ');bufferLogLink.onclick=()=>show('logs');buffer.prepend(asrBufferStatus,bufferLogLink);
        const asrConfig=make('label','','ASR: độ dài đoạn tối đa (giây)');const chunk=make('input');chunk.id='wvAsrChunk';Object.assign(chunk,{type:'number',min:5,max:120,step:5,value:asrChunkSeconds()});asrConfig.append(chunk);contents['buffer-config'].prepend(asrConfig);
        const aheadLabel=make('label','','ASR: buffer trước (giây)'),ahead=make('input'),parallelLabel=make('label','','ASR: job song song'),parallel=make('input');Object.assign(ahead,{type:'number',min:30,max:600,step:30,value:asrAheadSeconds()});Object.assign(parallel,{type:'number',min:1,max:8,step:1,value:asrParallel()});aheadLabel.append(ahead);parallelLabel.append(parallel);asrConfig.after(aheadLabel,parallelLabel);ahead.onchange=()=>{try{localStorage.setItem('wv-asr-ahead',String(Math.max(30,Math.min(600,Number(ahead.value)||180))));}catch{}ahead.value=asrAheadSeconds();asrDispatch(asrJob);};parallel.onchange=()=>{try{localStorage.setItem('wv-asr-parallel',String(Math.max(1,Math.min(8,Math.round(Number(parallel.value)||4)))));}catch{}parallel.value=asrParallel();asrDispatch(asrJob);};
        const vadLabel=make('label','','VAD: điểm cắt audio'),vadSelect=make('select');vadSelect.id='wvAsrVad';for(const [id,name] of [['off','Tắt · Đoạn cố định'],['rms','RMS · Khoảng lặng'],['silero','Silero VAD · WASM (thử nghiệm)']])vadSelect.add(new Option(name,id));vadSelect.value=asrVadMode();vadLabel.append(vadSelect);asrConfig.after(vadLabel);
        const vadNote=make('small','','DASH có chỉ mục tải theo vị trí phát. Nguồn giải mã toàn tệp giới hạn 10 phút. Đoạn đầu tối đa 6 giây. Job đã gửi giữ ranh giới cũ. Tăng số job dần sau thành công, luôn theo giới hạn model. Silero tải khi dùng; lỗi sẽ báo để bạn tự chọn lại. Audio gửi dạng WAV 16 kHz.');vadLabel.after(vadNote);
        vadSelect.onchange=()=>{try{localStorage.setItem('wv-asr-vad',vadSelect.value);}catch{}cancelAsr();asrReport('Đã đổi VAD; nhấn Bắt đầu để tạo phụ đề mới');};
        chunk.onchange=()=>{chunk.value=String(Math.max(5,Math.min(120,Number(chunk.value)||30)));try{localStorage.setItem('wv-asr-chunk',chunk.value);}catch{}cancelAsr();};
        refreshSubtitleApiOptions();refreshAsrOptions();
        function sourceFields(){const mode=sourceMode.value;subtitleApiSelect.hidden=mode!=='api';subtitleApiLabel.hidden=mode!=='api';asrMain.hidden=mode!=='asr';asrMainLabel.hidden=asrActions.hidden=mode!=='asr';$('tracks').hidden=mode!=='soft';$('load').hidden=mode==='asr';asrConfig.hidden=aheadLabel.hidden=parallelLabel.hidden=vadLabel.hidden=vadNote.hidden=subtitleSourceMode!=='asr';asrBufferStatus.hidden=subtitleSourceMode!=='asr';asrStart.disabled=!!asrJob||subtitleSourceMode!=='asr'||mode!==subtitleSourceMode||!asrMain.value;asrCancel.disabled=!asrJob;}
        sourceMode.onchange=sourceFields;
        applySource.onclick=()=>{applySubtitleSource(sourceMode.value);sourceFields();refresh();};
        asrStart.onclick=()=>startAsr();asrCancel.onclick=()=>cancelAsr();
        subtitleApiSelect.onchange=()=>{try{localStorage.setItem('wv-subtitle-api',subtitleApiSelect.value);}catch{}if(subtitleSourceMode==='api')applySubtitleSource('api');};
        asrMain.onchange=()=>{try{localStorage.setItem('wv-asr-primary',asrMain.value);}catch{}if(subtitleSourceMode==='asr')applySubtitleSource('asr');sourceFields();};
        sourceFields();
        const duck=$('duckSettings'),duckDetails=make('details');duckDetails.append(make('summary','','Thời gian giảm âm'));for(const id of ['duckAttack','duckHold','duckRelease'])duckDetails.append(label(id));duck.append(duckDetails);const level=$('duckLevel');level.type='range';level.style.width='100%';level.style.maxWidth='none';level.addEventListener('input',()=>level.dispatchEvent(new Event('change',{bubbles:true})));
        const duckActual=make('small');duckActual.id='wvDuckActual';duck.prepend(duckActual);
        const voiceGroup=enginePane.querySelector('.group>b');if(voiceGroup)voiceGroup.remove();
        for(const id of ['translate','duckEnabled','mergeCue','skipMusic','showMusic','subVisible','api','contextAuto']){
            const el=$(id),l=label(id);if(!el||!l||l===el)continue;
            const text=[...l.childNodes].filter(n=>n!==el).map(n=>n.textContent).join('').trim();if(!text)continue;
            l.replaceChildren(make('span','',text),el);l.classList.add('wvField','wvToggleField');
        }
        for(const id of ['minRate','rate','videoFloor','syncOffset','duckLevel','duckAttack','duckHold','duckRelease','mergeGap','mergeLength','subColor','subBg','batchMax','bufferMax']){
            const el=$(id),l=label(id);if(!el||!l||l===el)continue;const text=[...l.childNodes].filter(n=>n!==el).map(n=>n.textContent).join(' ').replace(/\s+/g,' ').trim();if(text){l.replaceChildren(make('span','',text),el);l.classList.add('wvField');}
        }
        for(const id of ['ttsVolume','videoVolume']){const l=label(id),input=$(id),out=$(id+'Out'),line=make('span','rangeHead');line.append(make('span','',id==='ttsVolume'?'Âm lượng TTS':'Âm lượng video'),out);l.replaceChildren(line,input);l.classList.add('wvVolumeField');}

        let page='home',choice=null,choiceSignature='',isOpen=false;const scrollPositions=new Map(),actionParents=new WeakMap();let dockedActions=null,dockedStatus=null;
        const rows=new Map(),links=[];
        function row(parent,text,icon,fn,suffix=true){
            const b=make('button','wvMenuRow');b.type='button';const pic=make('span');if(icon)pic.innerHTML=svg(icon);else pic.style.width='17px';b.append(pic,make('span','wvLabel',text));const value=make('span','wvValue');b.append(value);if(suffix){const a=make('span','wvArrow');a.innerHTML=svg('right');b.append(a);}b.onclick=fn;parent.append(b);return {b,value,pic};
        }
        const tts=row(home,'Thuyết minh TTS','audio',()=>{$('ttsToggle').click();refresh();},false);tts.b.setAttribute('role','switch');tts.b.append(make('span','wvSwitch'));
        const cc={b:$('captionToggle')};
        stash.append(label('subVisible'));
        for(const [id,text,icon] of pages)rows.set(id,row(home,text,icon,()=>show(id)));
        const bufferRow=row(home,'Buffer','buffer',()=>show('buffer'));playbackBar.after(bufferRow.b);
        const cacheUI=installBufferPreview(make,bufferRow,contents.buffer,content,()=>show('buffer'),()=>show('buffer-preview'));
        parentPages.set('buffer-preview','buffer');pageNames.set('buffer-preview','Xem trước cache');
        const issueViews=[['home',home,null],['buffer',buffer,null],['source',source,'source'],['translate',translation,'translation'],['engine',enginePane,'tts']].map(([page,parent,kind])=>({page,...installServiceProblems(parent,kind,k=>show(k==='translation'?'translate':k==='tts'?'engine':'source'),k=>{logsUI.filter(k==='subtitle'?'subtitle':k);show('logs');})}));

        for(const d of detailsPages){const l=row(contents[d.parent],d.title,null,()=>{if(d.id==='services')parentPages.set('services',d.parent);show(d.id);});l.b.classList.add('wvDetailLink');}

        for(const id of ['source','translate','engine'])row(contents[id],'Dịch vụ và model',null,()=>{parentPages.set('services',id);show('services');}).b.classList.add('wvDetailLink');

        const selectNames={wvAsrVad:'VAD',wvSubtitleSource:'Loại nguồn',wvSubtitleProvider:'Model Subtitle API',wvAsrPrimary:'Model ASR',sourceLanguage:'Ngôn ngữ nguồn',targetLanguage:'Dịch sang',videoRate:'Tốc độ mặc định',contextPrev:'Câu trước',contextNext:'Câu sau',tracks:'Phụ đề',engine:'Model TTS',edgeVoice:'Giọng Edge (tự động)',voices:'Giọng Web Speech (tự động)',primaryProvider:'Model dịch',subFont:'Font',subWeight:'Kiểu chữ',subMode:'Ngôn ngữ phụ đề',contextStyle:'Phong cách dịch'};
        for(const [id,name] of Object.entries(selectNames)){const el=$(id);if(!el||!el.closest('.wvPage'))continue;const container=make('div'),lab=el.closest('label');if(lab&&lab.contains(el)&&lab.querySelectorAll('input,select,textarea').length===1){lab.replaceChildren(el,container);lab.classList.add('wvSelectLabel');}else el.after(container);const l=row(container,name,null,()=>showChoice(el,name));l.b.classList.add('wvChoiceLink');if(id==='tracks')l.b.classList.add('wvTrackChoice');el.classList.add('wvChoiceSource');links.push({el,container,...l});}
        function ttsMenuVoiceLabel(){return ttsVoiceLabel(ttsPrimary());}
        function status(id){switch(id){
            case 'source':return ({soft:'Softsub',api:'Subtitle API',asr:'ASR API'})[subtitleSourceMode];
            case 'translate':return $('translate').checked?languageName(targetLanguage()):'Tắt';
            case 'engine':return ttsMenuVoiceLabel();
            case 'font':return $('subVisible').checked?'Bật':'Tắt';
            case 'sync':return 'Tự động';
            case 'merge':return $('mergeCue').checked?'Bật':'Tắt';
            case 'volume':return Math.round((videoVolume??video?.volume??1)*100)+'% / '+Math.round(ttsVolume*100)+'%';
            case 'speed':return (preferredRate??baseVideoRate()).toFixed(2)+'× / '+preferredSpeechRate().toFixed(2)+'×';
            default:return '';
        }}
        function menuViewport(){const vv=window.visualViewport;return {left:vv?.offsetLeft||0,top:vv?.offsetTop||0,width:vv?.width||innerWidth,height:vv?.height||innerHeight};}
        function place(){
            if(!isOpen||document.hidden)return;
            const b=menuViewport(),media=position.viewport(),r=launch.getBoundingClientRect();if(b.width<1||b.height<1)return;
            const pad=8,compact=b.width<640||media.height<320,wide=['services','translation-prompt','logs'].includes(page)&&!choice;
            const w=Math.min(compact?420:page==='logs'?760:wide?440:340,Math.max(1,b.width-pad*2)),height=Math.max(1,b.height-pad*2);
            panel.style.width=w+'px';panel.style.maxHeight=height+'px';actionDock.style.maxHeight=Math.max(50,height*.35)+'px';panel.dataset.compact=String(b.height<320);panel.style.bottom='auto';
            panel.style.left=(clamp(r.right-w,b.left+pad,Math.max(b.left+pad,b.left+b.width-w-pad))-r.left)+'px';
            const actual=Math.min(height,panel.getBoundingClientRect().height),above=r.top-b.top-pad-6,below=b.top+b.height-r.bottom-pad-6;
            const preferred=above>=actual?r.top-actual-6:below>=actual?r.bottom+6:above>below?r.top-actual-6:r.bottom+6;
            panel.style.top=(clamp(preferred,b.top+pad,Math.max(b.top+pad,b.top+b.height-actual-pad))-r.top)+'px';
        }
        function syncFormActions(){
            const manager=$('wvServiceManager'),current=manager?.getFormControls?.()||{},actions=current.actions||null,statusNode=current.status||null;
            if(dockedActions!==actions){if(dockedActions)actionParents.get(dockedActions)?.append(dockedActions);dockedActions=actions;if(actions){if(!actionParents.has(actions))actionParents.set(actions,actions.parentElement);actionDock.append(actions);}}
            if(dockedStatus!==statusNode){if(dockedStatus)manager?.append(dockedStatus);dockedStatus=statusNode;if(statusNode)actionDock.prepend(statusNode);}
            actionDock.hidden=!isOpen||page!=='services'||!!choice||!actions;
        }
        function notifyView(){root.dispatchEvent(new CustomEvent('wv-ui-change',{detail:{page:choice?'choice:'+page:page,open:isOpen}}));}
        function rememberScroll(){scrollPositions.set(choice?'choice:'+choice.el.id:page,scroll.scrollTop);}
        const choiceSearch=make('input','wvChoiceSearch'),choiceList=make('div');
        choiceSearch.type='search';choiceSearch.placeholder='Tìm ngôn ngữ, giọng hoặc model…';choiceSearch.setAttribute('aria-label','Tìm lựa chọn');
        choices.append(choiceSearch,choiceList);
        const searchText=text=>String(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase();
        choiceSearch.oninput=()=>{choiceSignature='';drawChoices();};
        function drawChoices(){
            if(!choice)return;const el=choice.el,options=[...el.options],query=searchText(choiceSearch.value);
            const signature=JSON.stringify([query,options.map(o=>[o.value,o.textContent,o.disabled,o.selected])]);if(signature===choiceSignature)return;
            choiceSignature=signature;choiceList.replaceChildren();choiceSearch.hidden=options.length<8;
            for(const opt of options){if(query&&!searchText(opt.textContent+' '+opt.value).includes(query))continue;
                const value=opt.value,l=row(choiceList,opt.textContent,opt.selected?'check':null,()=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));show(page);},false);
                l.b.disabled=opt.disabled;l.b.setAttribute('aria-pressed',String(opt.selected));
            }
            if(!choiceList.childElementCount)choiceList.append(make('small','wvEmpty','Không có lựa chọn phù hợp'));
        }
        function show(id,remember=true){if(remember)rememberScroll();if(page==='buffer-preview'&&id!=='buffer-preview')stopBufferPreview();if(id==='buffer-preview'&&page!=='buffer-preview')cacheUI.openPreview();if(page==='services'&&id!=='services')$('wvServiceManager')?.resetView?.();page=id;choice=null;choiceSignature='';home.hidden=id!=='home';choices.hidden=true;back.hidden=id==='home';for(const [key,p] of Object.entries(contents))p.hidden=key!==id;title.textContent=id==='home'?'Web Voice-over':pageNames.get(id)||'Cài đặt';scroll.scrollTop=scrollPositions.get(id)||0;syncFormActions();if(id==='source')sourceFields();if(id==='buffer')renderMetrics();refresh();notifyView();}
        function showChoice(el,name){rememberScroll();choice={el,name};choiceSearch.value='';choiceSignature='';home.hidden=true;for(const p of Object.values(contents))p.hidden=true;choices.hidden=false;back.hidden=false;title.textContent=name;drawChoices();scroll.scrollTop=0;syncFormActions();place();notifyView();}
        function close(){if(!isOpen)return;stopBufferPreview();rememberScroll();const manager=$('wvServiceManager');manager?.resetView?.();stopVoicePreviews();const hadFocus=panel.contains(root.activeElement);isOpen=false;panel.hidden=true;launch.setAttribute('aria-expanded','false');choice=null;syncFormActions();if(hadFocus)launch.focus({preventScroll:true});notifyView();}
        function open(id='home'){isOpen=true;panel.hidden=false;launch.setAttribute('aria-expanded','true');show(id,false);}
        function refresh(){
            if(document.hidden)return;const state=!enabled?'Đã tắt':!verified?'Chờ phụ đề':video?.paused?'Tạm dừng':active?'Đang đọc':syncRecovery?'Đang tải':lastAudioError?'Lỗi TTS':'Sẵn sàng';launch.dataset.active=String(!!(enabled&&active&&!video?.paused));launch.title='Thuyết minh · '+state;tts.value.textContent=state;tts.b.setAttribute('aria-checked',String(enabled));if(!isOpen)return;sourceFields();cc.b.setAttribute('aria-checked',String($('subVisible').checked));sourceCount.textContent=segments.length?segments.length.toLocaleString('vi-VN')+' cue · '+(verified?'Đã xác minh':'Chưa xác minh'):(busy?'Đang quét phụ đề…':'Chưa có phụ đề');for(const [id,r] of rows){if(id==='buffer')continue;const value=status(id);if(r.value.textContent!==value)r.value.textContent=value;}
            for(const l of links){l.container.hidden=l.el.hidden||l.el.style.display==='none';l.b.disabled=l.el.disabled;const v=l.el.selectedOptions[0]?.textContent||'Chưa chọn';if(l.value.textContent!==v)l.value.textContent=v;l.b.title=v;}
            if(!choice&&['home','buffer','buffer-preview'].includes(page))cacheUI.refresh(page);
            if(!choice&&page==='logs')logsUI.refresh();for(const view of issueViews)if(!choice&&(view.page===page||page==='home'&&view.page==='home'))view.refresh();
            if(page==='volume')duckActual.textContent='Âm video khi đọc: '+Math.round((videoVolume??video?.volume??1)*Number(level.value)/100)+'%';if(page==='speed')renderVideoControls();if(page==='services'&&!choice)title.textContent=$('wvServiceManager')?.viewTitle?.()||'Dịch vụ và model';if(page==='translate'){const on=$('translate').checked;for(const l of links)if(['targetLanguage','primaryProvider','contextStyle'].includes(l.el.id))l.container.hidden=!on||l.el.hidden;for(const e of translation.querySelectorAll(':scope > .wvDetailLink'))e.hidden=!on;}if(choice)drawChoices();syncFormActions();place();
        }
        function navigateBack(){if(choice){show(page);return;}if(page==='services'&&$('wvServiceManager')?.closeActiveForm?.())return;if(page!=='home')show(parentPages.get(page)||'home');else close();}
        launch.onclick=()=>{if(isOpen)close();else open();};back.onclick=navigateBack;closeButton.onclick=close;
        document.addEventListener('pointerdown',e=>{if(isOpen&&!e.composedPath().includes(root.host))close();},true);
        document.addEventListener('keydown',e=>{if(e.key==='Escape'&&isOpen){navigateBack();e.stopPropagation();}},true);
        // Keep native vertical scrolling and text editing; only stop gestures reaching the player.
        for(const name of ['pointerdown','pointerup','touchstart','touchmove','touchend','wheel'])panel.addEventListener(name,e=>e.stopPropagation(),{passive:true});
        panel.addEventListener('input',refresh);panel.addEventListener('change',refresh);panel.addEventListener('toggle',refresh,true);
        let serviceListScroll=0,serviceFormOpen=false;
        root.addEventListener('wv-service-form',e=>{const editing=!!$('wvServiceManager')?.getFormControls?.().actions;if(!editing&&e.detail?.resetScroll){scroll.scrollTop=0;}else if(editing&&!serviceFormOpen){serviceListScroll=scroll.scrollTop;scroll.scrollTop=0;}else if(!editing&&serviceFormOpen){scroll.scrollTop=serviceListScroll;}else if(editing&&e.detail?.resetScroll)scroll.scrollTop=0;serviceFormOpen=editing;syncFormActions();if(page==='services')title.textContent=$('wvServiceManager')?.viewTitle?.()||'Dịch vụ và model';place();});
        refresh();
        return {open,close,refresh,busy:()=>isOpen,currentPage:()=>choice?'choice:'+page:page};
    }



    // Read-only cache views. No API requests or scans when UI is closed.
    let bufferPreviewStopper=null;
    function stopBufferPreview(){bufferPreviewStopper?.();}
    function cacheCueState(c){
        const useTranslation=translationNeeded(),text=getSpeechText(c),translated=useTranslation?text:null;
        const cached=text?cachedAudioForCue(c,text):null;
        return {translated,text,ready:!useTranslation||!!translated,audio:cached?.audio||null,key:cached?.key||null};
    }
    function bufferSnapshot(){
        const useTranslation=translationNeeded(),hasAudio=enabled&&edgeEnabled();
        if(!verified||!video||!sentences.length)return {total:0,tr:0,au:0,useTranslation,hasAudio};
        const start=cueStart(video.currentTime),total=bufferCapacity(start);let tr=0,au=0,tGap=false,aGap=false;
        for(let i=start;i<start+total;i++){
            const s=cacheCueState(sentences[i]);if(!s.ready)tGap=true;if(!tGap)tr++;
            if(!s.ready||!s.audio)aGap=true;if(!aGap)au++;if(tGap&&aGap)break;
        }
        return {total,tr:useTranslation?tr:0,au:hasAudio?au:0,useTranslation,hasAudio};
    }
    function bufferReadyLabel(s){return !s.total?'0/0':s.hasAudio?s.au+'/'+s.total:s.useTranslation?s.tr+'/'+s.total:'Tắt';}
    function installBufferPreview(make,homeRow,buffer,content,openBuffer,openPreview){
        const style=make('style');style.textContent='.wvCacheBar{height:6px;background:#484848;border-radius:5px;overflow:hidden;display:flex;gap:0;margin:3px 0 6px}.wvCacheBar i{height:100%;display:block;flex:none}.wvCacheAudio{background:#66bb8a}.wvCacheText{background:#6299db}.wvCacheHome{margin:0 8px 5px;cursor:pointer}.wvCacheSummary{padding:6px;background:#ffffff08;border-radius:8px;margin:4px 0 8px}.wvCacheLine{display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:11px;color:#ccc}.wvCacheLegend{font-size:10px;color:#aaa;line-height:1.5}.wvTimelineTrack{position:relative;margin:10px 0 6px;height:18px}.wvTimelineTrack canvas{width:100%;height:12px;display:block;border-radius:3px;touch-action:pan-y}.wvTimelineCursor{position:absolute;width:2px;height:20px;top:-4px;background:#fff;pointer-events:none}.wvTimelinePreview{position:absolute;width:5px;height:5px;background:#e4bf75;border-radius:50%;top:13px;pointer-events:none}.wvPreviewItem{background:#ffffff09;border-radius:7px;padding:7px;margin:5px 0;overflow-wrap:anywhere}.wvPreviewItem small{margin:2px 0;color:#aaa}.wvPreviewItem p{margin:4px 0;white-space:pre-wrap;font-size:12px}.wvPreviewNav{display:flex;align-items:center;justify-content:space-between}.wvCacheHome:focus-visible{outline:2px solid #8ecfff}.wvLauncher{-webkit-touch-callout:none;user-select:none;-webkit-user-select:none}';root.append(style);
        const write=(n,t)=>{if(n.textContent!==t)n.textContent=t;};
        const fmt=t=>{const s=Math.max(0,Math.floor(Number(t)||0));return(s>=3600?Math.floor(s/3600)+':':'')+String(Math.floor(s/60)%60).padStart(2,'0')+':'+String(s%60).padStart(2,'0');};
        function bar(parent){const shell=make('div','wvCacheBar'),a=make('i','wvCacheAudio'),tr=make('i','wvCacheText');shell.append(a,tr);parent.append(shell);return {a,tr};}
        const homeWrap=make('div','wvCacheHome');homeWrap.tabIndex=0;homeWrap.setAttribute('role','button');homeWrap.setAttribute('aria-label','Mở Buffer');homeWrap.onclick=openBuffer;homeWrap.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openBuffer();}};homeRow.b.after(homeWrap);
        const homeBar=bar(homeWrap),asrHome=make('small','wvCacheLegend'),summary=make('div','wvCacheSummary'),label=make('div','wvCacheLine'),count=make('strong');label.append(make('span','','Buffer hiện tại'),count);summary.append(label);const mainBar=bar(summary),legend=make('div','wvCacheLegend'),readySeconds=make('div','wvCacheLine'),workState=make('small','wvCacheLegend');summary.append(readySeconds,legend,workState);const asrDetail=make('div','wvCacheLegend');summary.append(asrDetail);homeWrap.append(asrHome);
        const timeHeading=make('div','wvCacheLine'),timeNow=make('span'),durationLabel=make('span');timeHeading.append(timeNow,durationLabel);
        const track=make('div','wvTimelineTrack'),canvas=make('canvas'),marker=make('i','wvTimelineCursor'),previewMarker=make('i','wvTimelinePreview');canvas.width=720;canvas.height=12;canvas.setAttribute('aria-label','Bản đồ cache toàn video');track.append(canvas,marker,previewMarker);
        const range=make('input');range.type='range';range.min='0';range.step='0.1';range.setAttribute('aria-label','Vị trí xem cache');
        const rangeLabel=make('div','wvCacheLine'),rangeTime=make('span');rangeLabel.append(make('span','','Vị trí xem cache'),rangeTime);
        const timeline=make('div','wvCacheSummary'),scope=make('select'),follow=make('button','wvAction','Về vị trí đang phát');scope.add(new Option('Gần vị trí phát','near'));scope.add(new Option('Toàn video','all'));timeline.append(scope,timeHeading,track,make('div','wvCacheLegend','Xanh lá: audio · Xanh dương: bản dịch · Tím: phụ đề gốc · Vàng: đang xử lý · Xám: chưa xử lý · Tối: khoảng lặng đã biết'),rangeLabel,range,make('small','','Vạch trắng: đang phát. Chấm vàng: vị trí xem trước. Chỉ xem cache hiện có, không tua hay tải thêm.'),follow);
        const open=make('button','wvAction','Bản đồ và xem trước cache');open.type='button';open.onclick=openPreview;buffer.prepend(summary,open);
        const view=make('div'),mode=make('select'),filter=make('select'),previewTitle=make('small'),notice=make('small'),list=make('div'),nav=make('div','wvPreviewNav'),prev=make('button','','‹ Trước'),next=make('button','','Sau ›'),pageLabel=make('small');
        mode.setAttribute('aria-label','Loại preview');filter.setAttribute('aria-label','Trạng thái cache');
        for(const [name,value] of [['Tất cả','both'],['Bản dịch','translation'],['Audio','audio']])mode.add(new Option(name,value));
        for(const [name,value] of [['Tất cả trạng thái','all'],['Đã sẵn sàng','ready'],['Chưa sẵn sàng','missing']])filter.add(new Option(name,value));
        prev.type=next.type='button';nav.append(prev,pageLabel,next);view.append(timeline,mode,filter,previewTitle,notice,list,nav);content('buffer-preview',[view]);
        let previewAt=null,previewPage=0,media=null,items=null,timelineSignature='',lastDraw=0,previewSignature='',lastPreviewKey=null,previewAudio=null,previewUrl=null,previewButton=null;
        function stopPreview(){
            if(previewAudio){previewAudio.onended=previewAudio.onerror=null;previewAudio.pause();previewAudio.removeAttribute('src');previewAudio.load();previewAudio=null;}
            if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}
            if(previewButton){previewButton.textContent='▶ Nghe';write(notice,'Đã dừng nghe thử');}previewButton=null;lastPreviewKey=null;
        }
        bufferPreviewStopper=stopPreview;
        function playPreview(c,button){
            if(!video||document.hidden)return;
            const state=cacheCueState(c);if(!state.audio){write(notice,'Audio không còn trong cache.');return;}
            if(lastPreviewKey===state.key){stopPreview();return;}
            stopVoicePreviews();$('wvServiceManager')?.stopTests?.();try{prepareTtsPreview();}catch(e){write(notice,e.message);return;}
            previewUrl=URL.createObjectURL(state.audio.blob);const p=new Audio(previewUrl);previewAudio=p;p.playbackRate=preferredSpeechRate();lastPreviewKey=state.key;previewButton=button;p.volume=ttsVolume;
            button.textContent='■ Dừng';write(notice,'Đang nghe audio cache · '+state.audio.duration.toFixed(1)+'s');
            const finish=message=>{if(previewAudio!==p)return;stopPreview();write(notice,message);};
            p.onended=()=>finish('Nghe thử hoàn tất');p.onerror=()=>finish('Không phát được audio cache');p.play().catch(()=>finish('Không phát được audio cache'));
        }
        function updateBar(target,s){const denom=Math.max(1,s.total),aw=s.au/denom*100+'%',tw=Math.max(0,s.tr-s.au)/denom*100+'%';if(target.a.style.width!==aw)target.a.style.width=aw;if(target.tr.style.width!==tw)target.tr.style.width=tw;}
        function selectTime(v){previewAt=clamp(Number(v)||0,0,Number.isFinite(video?.duration)?video.duration:Math.max(0,Number(v)||0));previewPage=0;previewSignature='';stopPreview();renderPosition();drawPreview(signature());}
        range.oninput=()=>selectTime(range.value);scope.onchange=()=>{previewAt=video?.currentTime||0;timelineSignature='';previewSignature='';renderPosition();drawTimeline(signature());drawPreview(signature());};follow.onclick=()=>selectTime(video?.currentTime||0);
        function bounds(){const d=video?.duration||0,t=video?.currentTime||0;if(scope.value==='all')return [0,d];const a=Math.max(0,Math.floor(t/60)*60-60);return [a,Math.min(d,a+300)];}
        // The range is the only position control; the canvas is a read-only overview.
        function renderPosition(){
            const d=video?.duration,t=video?.currentTime||0,finite=Number.isFinite(d)&&d>0;write(timeNow,fmt(t));write(durationLabel,finite?fmt(d):'Live / chưa rõ');range.disabled=!finite;track.hidden=!finite;
            const [a,b]=bounds(),span=Math.max(.001,b-a),chosen=clamp(previewAt??t,a,b);write(rangeTime,fmt(chosen));if(!finite)return;write(timeNow,fmt(a));write(durationLabel,fmt(b));range.min=String(a);range.max=String(b);if(root.activeElement!==range)range.value=String(chosen);marker.style.left=clamp((t-a)/span*100,0,100)+'%';previewMarker.style.left='calc('+clamp((chosen-a)/span*100,0,100)+'% - 2px)';
        }
        function drawTimeline(sig){
            const [start,end]=bounds(),d=end-start;sig+='|'+scope.value+'|'+start+'|'+end;if(!(d>0&&Number.isFinite(d))||sig===timelineSignature)return;
            const now=performance.now();if(timelineSignature&&now-lastDraw<1000)return;timelineSignature=sig;lastDraw=now;
            const ctx=canvas.getContext('2d');if(!ctx)return;const w=canvas.width,h=canvas.height,cached=new Uint8Array(w);
            const fill=(from,to,level)=>{const a=Math.max(0,Math.floor((from-start)/d*w)),b=Math.min(w,Math.ceil((to-start)/d*w));if(b>a)cached.fill(level,a,b);};
            if(subtitleSourceMode==='asr'){const asr=asrBufferSnapshot(),done=new Set(asr.done),inflight=new Set(asr.inflight);for(let i=0;i<asr.plan.length;i++){const part=asr.plan[i];if(done.has(i))fill(part.from/16000,part.to/16000,1);else if(inflight.has(i))fill(part.from/16000,part.to/16000,5);}}
            else if(verified&&sentences.length)fill(0,sentences.at(-1).end,1);
            for(const c of sentences){const a=Math.max(0,Math.floor((c.start-start)/d*w)),b=Math.min(w,Math.ceil((c.end-start)/d*w));if(a>=w||b<=a)continue;const s=cacheCueState(c),waiting=pending.has(translationKey(c))||s.text&&audioJobs.has(audioKey(c,s.text)),level=s.audio?4:waiting?5:s.translated?3:2;for(let x=a;x<b;x++)cached[x]=level;}
            const colors=['#484848','#252525','#a18acb','#6299db','#66bb8a','#d1ae61'];for(let a=0;a<w;){let b=a+1;while(b<w&&cached[b]===cached[a])b++;ctx.fillStyle=colors[cached[a]];ctx.fillRect(a,0,b-a,h);a=b;}
        }
        function drawPreview(signature){
            const [a,b]=bounds(),t=clamp(previewAt??video?.currentTime??0,a,b),start=cueStart(t),end=Math.min(sentences.length,start+bufferConfig.bufferMax);
            const sig=[signature,start,end,mode.value,filter.value,previewPage,!!video?.paused,enabled].join('|');if(sig===previewSignature)return;previewSignature=sig;
            const data=[];for(let i=start;i<end;i++){const c=sentences[i],s=cacheCueState(c),ready=mode.value==='audio'?!!s.audio:mode.value==='translation'?!!s.translated:(s.ready&&(!edgeEnabled()||!!s.audio));if(filter.value!=='all'&&(filter.value==='ready')!==ready)continue;data.push({c,s,i});}
            const pages=Math.max(1,Math.ceil(data.length/10));previewPage=Math.min(previewPage,pages-1);
            write(previewTitle,fmt(t)+' · '+data.length+' cue'+(!edgeEnabled()?' · Web Speech không có audio cache':''));
            if(!previewAudio)write(notice,enabled&&!video?.paused?'Tạm dừng video hoặc tắt TTS để nghe thử.':'Chỉ đọc cache hiện có; không gửi API.');
            list.replaceChildren();previewButton=null;
            for(const {c,s,i} of data.slice(previewPage*10,previewPage*10+10)){
                const item=make('div','wvPreviewItem'),head=make('div','wvCacheLine'),status=make('span','',s.audio?'Audio '+s.audio.duration.toFixed(1)+'s':s.translated?'Đã dịch':translationNeeded()?'Chưa dịch':'Câu gốc');head.append(make('span','','#'+(i+1)+' · '+fmt(c.start)+' – '+fmt(c.end)),status);item.append(head);
                if(mode.value!=='audio')item.append(make('small','',c.text));item.append(make('p','',mode.value==='audio'?(s.text||'Chưa có bản dịch'):(s.translated||(translationNeeded()?'Chưa có bản dịch':c.text))));if(mode.value==='both'&&s.audio&&s.text!==s.translated&&s.translated)item.append(make('small','','Audio đọc: '+s.text));
                if(mode.value!=='translation'){if(s.audio){const btn=make('button','',lastPreviewKey===s.key?'■ Dừng':'▶ Nghe');btn.type='button';btn.disabled=!video;btn.onclick=()=>playPreview(c,btn);if(lastPreviewKey===s.key)previewButton=btn;item.append(btn,make('small','',s.audio.voiceLabel||s.audio.modelName||s.audio.provider||'Audio cache'));}else item.append(make('small','',edgeEnabled()?'Chưa có audio':'Web Speech không lưu audio'));}
                list.append(item);
            }
            if(!data.length)list.append(make('small','','Không có cue phù hợp tại vị trí này.'));
            prev.disabled=previewPage===0;next.disabled=previewPage+1>=pages;write(pageLabel,(previewPage+1)+' / '+pages);
        }
        function signature(){return [translationCacheRevision,translationEpoch,translations.size,audioGenerated,audioCache.size,audioEpoch,audioJobs.size,pending.size,typeof asrJob!=='undefined'?asrJob?.parts?.size:0,typeof asrJob!=='undefined'?asrJob?.pending?.size:0,bufferConfig.bufferMax,translationNeeded(),ttsPrimary()?.id,ttsPrimary()?.voice,ttsPrimary()?.prompts?.tts,video?.duration,verified?.key,loadedTrackRevision,sentences.length].join('|');}
        mode.onchange=filter.onchange=()=>{previewPage=0;previewSignature='';stopPreview();drawPreview(signature());};
        prev.onclick=()=>{previewPage=Math.max(0,previewPage-1);previewSignature='';stopPreview();drawPreview(signature());};
        next.onclick=()=>{previewPage++;previewSignature='';stopPreview();drawPreview(signature());};
        return {openPreview(){if(previewAt===null)previewAt=video?.currentTime||0;previewPage=0;previewSignature='';},refresh(page){
            if(document.hidden)return;
            if(media!==video||items!==sentences){media=video;items=sentences;previewAt=null;previewPage=0;timelineSignature=previewSignature='';stopPreview();}
            if(page==='home'||page==='buffer'){
                const asr=subtitleSourceMode==='asr'?asrBufferSnapshot():null;
                asrHome.hidden=asrDetail.hidden=!asr;
                if(asr){const label='ASR trước: '+Math.floor(asr.ahead)+'/'+asr.target+'s · '+asr.pending+' job · '+asr.cues+' cue';write(asrHome,label);write(asrDetail,label+' · Tổng '+fmt(asr.covered)+'/'+fmt(asr.duration)+(asr.complete?' · Hoàn thành':asr.running?' · Đang nhận dạng':' · Đã dừng'));}
                const s=bufferSnapshot(),text=bufferReadyLabel(s);
                const ahead=readyAheadSnapshot(),seconds=Math.floor(ahead.playable);write(homeRow.value,(ahead.mode==='speech'?'Văn bản · ':'')+seconds+'s'+(s.total&&text!=='Tắt'?' · '+text:''));homeWrap.title='Thời gian video sẵn sàng liên tục từ vị trí đang phát';write(readySeconds,(ahead.mode==='speech'?'Văn bản sẵn sàng: ':ahead.mode==='audio'?'Audio sẵn sàng trước: ':'Phụ đề sẵn sàng trước: ')+seconds+' giây');write(workState,'Đang chạy: ASR '+(asr?.pending||0)+' · Dịch '+new Set(pending.values()).size+' · TTS '+audioJobs.size);updateBar(homeBar,s);updateBar(mainBar,s);write(count,text);
                write(legend,(s.useTranslation?'Bản dịch: '+s.tr+'/'+s.total:'Dịch thuật tắt')+' · '+(s.hasAudio?'Audio: '+s.au+'/'+s.total:enabled?(ahead.mode==='speech'?'Web Speech · văn bản':'Chưa chọn model TTS'):'TTS tắt'));
            }else if(page==='buffer-preview'){if(previewAt===null)previewAt=video?.currentTime||0;renderPosition();drawTimeline(signature());drawPreview(signature());}
        }};
    }

    function bind(){
        const v=siteAdapter.selectVideo();if(v===video)return;
        restoreNativeCaptions();
        if(video)Object.entries(events).forEach(([k,f])=>video.removeEventListener(k,f));
        stopVoicePreviews();$('wvServiceManager')?.stopTests?.();stop(false);last=-1;video=v;buffering=false;reposition();
        if(overlay)overlay.remove();overlay=null;
        if(!v){renderVideoControls();renderVolumes();onSubtitleVideoChanged();return;}
        if(preferredRate!==null)v.playbackRate=preferredRate;
        if(videoVolume!==null){try{v.volume=videoVolume;}catch{}}
        renderVideoControls();renderVolumes();Object.entries(events).forEach(([k,f])=>v.addEventListener(k,f));
        const parent=v.closest('.bpx-player-container')||v.parentElement||v.getRootNode().host;
        if(parent){
            overlay=document.createElement('div');overlay.dataset.wvCaption='true';
            overlay.style.cssText='position:absolute;bottom:65px;left:5%;width:90%;text-align:center;color:white;font:600 16px Arial;line-height:1.35;overflow-wrap:anywhere;white-space:pre-wrap;text-shadow:0 2px 4px black;pointer-events:none;z-index:999';
            if(getComputedStyle(parent).position==='static')parent.style.position='relative';
            parent.append(overlay);applyOverlayStyle();
        }
        onSubtitleVideoChanged();
    }

    function createOverlayHost(){
        const host=document.createElement('div');host.id='wv-overlay';host.style.cssText='position:fixed;right:16px;top:8px;z-index:2147483647';host.hidden=true;document.body.append(host);root=host.attachShadow({mode:'open'});$=id=>root.getElementById(id);
        return host;
    }
    function installPanelMarkup(){
        root.innerHTML=`<style>:host{all:initial}textarea{width:100%;box-sizing:border-box;background:#292929;color:white}section{width:320px;background:#181818;color:white;padding:14px;border-radius:12px;font:14px Arial;box-shadow:0 4px 20px #0006}button,select,input{font:inherit;color:white;background:#333;border:1px solid #555;border-radius:5px;padding:6px}select{width:100%;margin:6px 0}button{cursor:pointer;margin:4px 2px}small{display:block;color:#aaa;margin:6px 0}#status{color:#00aeec;overflow-wrap:anywhere}header{display:flex;align-items:center;justify-content:space-between;gap:8px}header b{flex:1}section.collapsed header b{display:none}#ttsToggle{flex:none;margin:0;padding:6px 9px;white-space:nowrap}#ttsToggle{display:grid;place-items:center;width:30px;height:28px;padding:0;background:#272a31;border:1px solid #555;color:#aaa}#ttsToggle[aria-checked=true]{color:#5ee0a0;background:#173d30;border-color:#269866}#ttsToggle .ttsWaves{display:none}#ttsToggle[aria-checked=true] .ttsWaves{display:inline}#ttsToggle[aria-checked=true] .ttsMute{display:none} .switchTrack{display:inline-block;width:34px;height:20px;border-radius:12px;background:#666;position:relative} .switchTrack:after{content:"";position:absolute;left:3px;top:3px;width:14px;height:14px;border-radius:50%;background:white;transition:transform .15s} #ttsToggle[aria-checked=true] .switchTrack{background:#16864c} #ttsToggle[aria-checked=true] .switchTrack:after{transform:translateX(14px)}#collapse{flex:none;width:30px;height:30px;margin:0;padding:0}section.collapsed{width:max-content;padding:8px 10px}#body[hidden]{display:none!important}section{max-height:90vh;overflow:auto;box-sizing:border-box;max-width:calc(100vw - 32px)}select{box-sizing:border-box}.tabbar{display:flex;flex-wrap:wrap;gap:3px;margin:8px 0}.tabbar button{flex:1;padding:5px 3px;font-size:12px;margin:0}.tabbar button[aria-selected=true]{background:#006d91}.tabpane[hidden]{display:none!important} .group{background:#242424;padding:10px;border-radius:8px;margin:8px 0}.group label,[data-pane="5"] label{display:block;margin:8px 0}section{width:390px}section.collapsed{width:max-content}#captionPreview{height:150px;position:relative;background:linear-gradient(140deg,#304c54,#17252c);overflow:hidden;border-radius:8px;margin:8px 0} .metrics{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0}.metric{background:#262626;border-radius:7px;padding:8px;min-width:0;overflow-wrap:anywhere}.metric span{display:block;color:#aaa;font-size:11px;margin-bottom:4px}.metric strong{font-size:14px;font-weight:600}.meter{height:7px;background:#444;border-radius:5px;overflow:hidden;margin-top:6px}.meter i{display:block;height:100%;background:#38bdf8}details{margin:8px 0}summary{cursor:pointer}input[type=number]{width:65px}input[type=range]{max-width:100%}pre{font-size:12px} .rawMetric{display:none!important}section{width:370px;padding:12px;background:#191b20;font:13px/1.45 Arial}header{position:sticky;top:-12px;background:#191b20;z-index:3;padding:8px 0}header b{font-size:14px}.tabbar{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}.tabbar button{padding:8px 4px;background:#272a31;border-color:#383c45}.tabbar button[aria-selected=true]{background:#075d78;border-color:#2796b5}.group,details{background:#22252b;border:1px solid #343841;border-radius:8px;padding:10px;margin:8px 0}details details{padding:7px;background:#191b20}summary{font-weight:600;color:#e1e5eb}label{display:block;margin:7px 0}input[type=checkbox]{accent-color:#26a8c7;vertical-align:middle}input[type=range]{accent-color:#38bdf8;width:100%;padding:0}input[type=color]{width:42px;height:28px;padding:2px;vertical-align:middle}select{margin:4px 0 8px}button{padding:7px 10px}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #38bdf8}small{line-height:1.5;overflow-wrap:anywhere}.metrics{gap:7px}.metric{background:#22252b;border:1px solid #343841}.metric strong{font-size:16px}.metric.wide{grid-column:1/-1}.metric.wide strong{font-size:23px}.meter{height:8px}.meter i{background:#39b98a}#status{border-top:1px solid #343841;padding-top:8px}#inspectSummary{background:#191b20;padding:8px;border-radius:6px} .pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pair label{min-width:0}.sectionTitle{font-weight:600;margin:12px 0 4px;color:#e1e5eb} .muted{color:#aab1bc;font-size:12px} [hidden]{display:none!important}</style><section><header><b>Web Voice-over v${VERSION}</b><button id="ttsToggle" role="switch" aria-checked="false" aria-label="TTS" title="Bật/tắt TTS"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3z"/><g class="ttsWaves"><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/></g><path class="ttsMute" d="m16 9 5 6m0-6-5 6"/></svg></button><button id="collapse" aria-label="Thu gon" aria-expanded="true" title="Thu gon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg></button></header><div id="body"><div id="videoControls"><button id="videoPlay" aria-label="Play">▶</button><button id="captionToggle" aria-pressed="true" aria-label="Ẩn phụ đề">CC</button><select id="videoRate" aria-label="Tốc độ video mặc định"></select><span id="videoTime">--:-- / --:--</span></div><div id="volumeControls"><label>Video <output id="videoVolumeOut">100%</output><input type="range" id="videoVolume" min="0" max="100" value="100" aria-label="Âm lượng video"></label><label>TTS <output id="ttsVolumeOut">100%</output><input type="range" id="ttsVolume" min="0" max="100" value="100" aria-label="Âm lượng TTS"></label></div><nav class="tabbar" role="tablist"><button role="tab" data-tab="0">Video</button><button role="tab" data-tab="1">Dịch</button><button role="tab" data-tab="2">TTS</button><button role="tab" data-tab="3">Buffer</button><button role="tab" data-tab="4">Log</button><button role="tab" data-tab="5">Caption</button></nav><div class="tabpane" data-pane="0"><small id="media"></small><small id="verified" style="color:#4ade80;overflow-wrap:anywhere">Chưa xác minh — TTS khóa</small><small id="capture"></small><label><input id="api" type="checkbox" checked> Tìm softsub qua API của trang</label><button id="load">Lấy subtitle</button><select id="tracks"></select><label>Ngôn ngữ nguồn<select id="sourceLanguage"></select></label><small id="sourceLanguageInfo">Chưa có phụ đề</small><div class="group"><b>Gộp phụ đề</b><label><input id="mergeCue" type="checkbox" checked> Gộp cue thành câu</label><label>Khoảng cách tối đa (ms) <input id="mergeGap" type="number" min="0" max="1500" step="50" value="500"></label><label>Thời lượng tối đa (s) <input id="mergeLength" type="number" min="2" max="20" value="8"></label></div></div><div class="tabpane" data-pane="1" hidden><div><label><input id="translate" type="checkbox" checked> Bật dịch phụ đề</label></div><label>Dịch sang<select id="targetLanguage"></select></label><small id="languageProviderNote"></small><small id="translationStatus"></small><label id="translationModelField">Model dịch<select id="primaryProvider"></select></label><details><summary>Translation Context</summary><small id="contextMeta"></small><label><input type="checkbox" id="contextAuto"> Title / Tags / Description</label><div>Trước <select id="contextPrev"></select> Sau <select id="contextNext"></select></div><select id="contextStyle"><option value="auto">Auto</option><option value="modern">Hiện đại</option><option value="wuxia">Võ hiệp</option><option value="xianxia">Tiên hiệp</option><option value="historical">Cổ trang</option><option value="technical">Kỹ thuật</option><option value="literal">Sát nghĩa</option></select><small id="contextStatus"></small></details><details><summary>Prompt Editor</summary><label>Single</label><textarea id="promptSingle" rows="5"></textarea><label>Batch</label><textarea id="promptBatch" rows="5"></textarea><button id="promptSave">Áp dụng</button><button id="promptReset">Mặc định</button><small id="promptStatus"></small></details></div><div class="tabpane" data-pane="2" hidden><select id="engine"><option value="edge">Edge TTS Audio</option><option value="system">Web Speech (hệ thống)</option></select><select id="edgeVoice"><option value="vi-VN-HoaiMyNeural">Hoài My · Tiếng Việt</option><option value="vi-VN-NamMinhNeural">Nam Minh · Tiếng Việt</option></select><select id="voices"></select><small id="voiceStatus"></small><label>Tốc độ tối thiểu <input id="minRate" type="number" min="0.5" max="2" step="0.1" value="0.9"></label><br><label>Tốc độ tối đa <input id="rate" type="number" min="0.5" max="2" step="0.1" value="1.5"></label><label>Tốc độ video tối thiểu (%) <input id="videoFloor" type="number" min="50" max="100" step="5" value="80"></label><label>Độ lệch TTS (ms) <input id="syncOffset" type="number" min="-2000" max="2000" step="50" value="0"></label><small id="syncHelp">Tự cân bằng tốc độ đọc và video. Độ lệch âm đọc sớm, dương đọc muộn. Tốc độ video tối thiểu tính theo tốc độ bạn chọn.</small><small id="sync"></small></div><div class="tabpane" data-pane="3" hidden><small class="rawMetric" id="bufferDetail">Chưa phát</small><b>Bản dịch</b><div class="metrics" id="bufferDetailCards"></div><small class="rawMetric" id="audioStats">Audio buffer: 0</small><b>Audio TTS</b><div class="metrics" id="audioStatsCards"></div></div><div class="tabpane" data-pane="4" hidden><div id="wvServiceLogs"></div></div><div class="tabpane" data-pane="5" hidden><details open><summary>Subtitle trên video</summary><div id="captionPreview"><span id="captionSample">Ngươi chính là Quỷ Đế sao?</span></div><label>Font <select id="subFont"><option value="Arial" selected>Arial</option><option value="Segoe UI">Segoe UI</option><option value="Tahoma">Tahoma</option><option value="Verdana">Verdana</option><option value="Times New Roman">Times New Roman</option></select></label><label>Kiểu chữ <select id="subWeight"><option value="400">Thường</option><option value="600" selected>Vừa</option><option value="700">Đậm</option></select></label><label>Ngôn ngữ <select id="subMode"><option value="vi" selected>Bản dịch</option><option value="zh">Bản gốc</option><option value="both">Song ngữ</option></select></label><label>Màu chữ <input id="subColor" type="color" value="#ffffff"></label><label>Màu nền <input id="subBg" type="color" value="#000000"></label><label>Độ đậm nền (%) <input id="subOpacity" type="range" value="50" min="0" max="100" step="1"> <output id="subOpacityOut"></output></label><label>Viền chữ (px) <input id="subOutline" type="range" value="1" min="0" max="4" step="1"> <output id="subOutlineOut"></output></label><label>Chiều rộng (%) <input id="subWidth" type="range" value="90" min="30" max="100" step="1"> <output id="subWidthOut"></output></label><label>Khoảng cách dòng <input id="subSpacing" type="range" value="1.3" min="1" max="2" step="0.1"> <output id="subSpacingOut"></output></label><button id="captionReset">Khôi phục mặc định</button><div><label><input id="subVisible" type="checkbox" checked> Hiện subtitle trên video</label></div><div><label>Cỡ chữ: <output id="subSizeOut">16</output> px <input id="subSize" type="range" min="10" max="48" value="16"></label></div><div><label>Vị trí từ đáy: <output id="subBottomOut">65</output> px <input id="subBottom" type="range" min="0" max="200" value="65"></label></div></details><div><label><input id="skipMusic" type="checkbox" checked> Bỏ TTS lời bài hát / nhạc</label></div><div><label><input id="showMusic" type="checkbox" checked> Hiện subtitle nhạc</label></div><button id="export">JSON</button></div><small id="status">Ready</small></div></section>`;
    }
    function createPanelController(host){
        // Position relative to visible video geometry, independent of any player library.
        const dragHandle=root.querySelector('header');
        let drag=null,ignoreDragClickUntil=0,relative=null;const touchDevice=()=>innerWidth<=600||window.matchMedia?.('(pointer:coarse)').matches||navigator.maxTouchPoints>0;
        try{const pos=JSON.parse(localStorage.getItem('wv-overlay-position-v2')||'null');if(pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.y))relative={x:clamp(pos.x,0,1),y:clamp(pos.y,0,1)};}catch{}
        function panelViewport(){
            const r=video?.getBoundingClientRect(),vv=window.visualViewport,l=vv?.offsetLeft||0,t=vv?.offsetTop||0,right=l+(vv?.width||innerWidth),bottom=t+(vv?.height||innerHeight);
            if(!r)return {left:l,top:t,width:0,height:0};const x=Math.max(l,r.left),y=Math.max(t,r.top);
            return {left:x,top:y,width:Math.max(0,Math.min(right,r.right)-x),height:Math.max(0,Math.min(bottom,r.bottom)-y)};
        }
        function limits(){const b=panelViewport(),r=dragHandle.getBoundingClientRect(),pad=4;return {b,minX:b.left+pad,minY:b.top+pad,maxX:Math.max(b.left+pad,b.left+b.width-r.width-pad),maxY:Math.max(b.top+pad,b.top+b.height-r.height-pad)};}
        function placePanel(x,y){const z=limits();host.style.left=clamp(x,z.minX,z.maxX)+'px';host.style.top=clamp(y,z.minY,z.maxY)+'px';host.style.right=host.style.bottom='auto';}
        function rememberPosition(){const z=limits(),r=host.getBoundingClientRect();relative={x:clamp((r.left-z.minX)/Math.max(1,z.maxX-z.minX),0,1),y:clamp((r.top-z.minY)/Math.max(1,z.maxY-z.minY),0,1)};try{localStorage.setItem('wv-overlay-position-v2',JSON.stringify(relative));}catch{}}
        function followVideo(){const z=limits();if(relative)placePanel(z.minX+(z.maxX-z.minX)*relative.x,z.minY+(z.maxY-z.minY)*relative.y);else{const b=panelViewport();placePanel(b.left+b.width-48,b.top+b.height-48-Math.min(48,b.height*.15));}}
        // Capture the launcher immediately. Touch events do not depend on player pointer handlers.
        function beginDrag(id,x,y,kind){if(drag)return;const r=host.getBoundingClientRect();drag={id,x,y,left:r.left,top:r.top,moved:false,kind};activity();}
        function moveDrag(id,x,y){if(!drag||drag.id!==id)return false;const dx=x-drag.x,dy=y-drag.y;if(!drag.moved&&Math.hypot(dx,dy)<5)return false;drag.moved=true;placePanel(drag.left+dx,drag.top+dy);layout.refresh();return true;}
        function finishDrag(id,cancel=false){if(!drag||drag.id!==id)return false;const moved=drag.moved;if(moved){rememberPosition();ignoreDragClickUntil=performance.now()+500;}drag=null;activity();return !moved&&!cancel;}
        dragHandle.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'||e.isPrimary===false||e.button!==0)return;beginDrag(e.pointerId,e.clientX,e.clientY,'pointer');try{e.target.setPointerCapture(e.pointerId);}catch{}e.stopPropagation();});
        dragHandle.addEventListener('pointermove',e=>{if(drag?.kind==='pointer'&&moveDrag(e.pointerId,e.clientX,e.clientY)){e.stopPropagation();if(e.cancelable)e.preventDefault();}});
        dragHandle.addEventListener('pointerup',e=>{if(drag?.kind==='pointer'){finishDrag(e.pointerId);e.stopPropagation();}});
        for(const name of ['pointercancel','lostpointercapture'])dragHandle.addEventListener(name,e=>{if(drag?.kind==='pointer')finishDrag(e.pointerId,true);});
        dragHandle.addEventListener('touchstart',e=>{if(drag||e.touches.length!==1)return;const t=e.changedTouches[0];beginDrag(t.identifier,t.clientX,t.clientY,'touch');if(e.cancelable)e.preventDefault();e.stopPropagation();},{passive:false});
        dragHandle.addEventListener('touchmove',e=>{if(drag?.kind!=='touch')return;const t=[...e.changedTouches].find(t=>t.identifier===drag.id);if(t)moveDrag(t.identifier,t.clientX,t.clientY);if(e.cancelable)e.preventDefault();e.stopPropagation();},{passive:false});
        for(const name of ['touchend','touchcancel'])dragHandle.addEventListener(name,e=>{if(drag?.kind!=='touch')return;const t=[...e.changedTouches].find(t=>t.identifier===drag.id);if(!t)return;const tap=finishDrag(t.identifier,name==='touchcancel');if(e.cancelable)e.preventDefault();e.stopPropagation();if(tap){ignoreDragClickUntil=performance.now()+500;dragHandle.querySelector('.wvLauncher')?.click();}},{passive:false});
        dragHandle.addEventListener('click',e=>{if(e.isTrusted&&performance.now()<ignoreDragClickUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
        dragHandle.addEventListener('contextmenu',e=>{if(touchDevice())e.preventDefault();});
        let layout;
        let lastAction=performance.now(),lastVideo=null,lastPointerCheck=0;
        function activity(e){
            if(document.hidden)return;
            const now=performance.now();if(e?.type==='pointermove'&&now-lastPointerCheck<100)return;lastPointerCheck=now;
            if(e&&!e.composedPath().includes(host)){const r=video?.getBoundingClientRect();if(!r||e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return;}
            lastAction=performance.now();host.style.opacity='1';host.style.pointerEvents='auto';
        }
        function mountOverlayUI(){
            if(document.hidden)return;
            if(video!==lastVideo){drag=null;lastVideo=video;layout.close();activity();}
            const b=panelViewport(),full=document.fullscreenElement;
            if(!video||!video.isConnected||((b.width<48||b.height<48)&&!layout.busy())||(full&&(full===video||!full.contains(video)))){drag=null;host.hidden=true;layout.close();return;}
            const parent=full||document.body;if(host.parentElement!==parent)parent.append(host);
            host.hidden=false;host.style.position='fixed';host.style.width='max-content';host.style.maxWidth='none';
            if(!drag)followVideo();layout.refresh();
            const idle=!touchDevice()&&!video.paused&&!video.ended&&!layout.busy()&&!drag&&performance.now()-lastAction>2500;
            host.style.opacity=idle?'0':'1';host.style.pointerEvents=idle?'none':'auto';host.style.transition='opacity 180ms';
        }
        function connectLayout(value){layout=value;
        document.addEventListener('pointermove',activity,{capture:true,passive:true});document.addEventListener('pointerdown',activity,{capture:true,passive:true});
        document.addEventListener('fullscreenchange',runtimeGeometryChanged);window.addEventListener('scroll',runtimeGeometryChanged,{capture:true,passive:true});window.addEventListener('resize',runtimeGeometryChanged);window.visualViewport?.addEventListener('resize',runtimeGeometryChanged);window.visualViewport?.addEventListener('scroll',runtimeGeometryChanged);
        }
        return {viewport:panelViewport,mount:mountOverlayUI,connectLayout};
    }

    function installSettingsControls(){
        $('sourceLanguage').add(new Option('Tự nhận diện','auto'));$('sourceLanguage').disabled=true;
        for(const code of languageCodes){const name=languageName(code)+' ('+code+')';$('sourceLanguage').add(new Option(name,code));$('targetLanguage').add(new Option(name,code));}
        try{const saved=localStorage.getItem('wv-target-language');if(languageCodes.includes(saved))$('targetLanguage').value=saved;}catch{}
        function languageChanged(){invalidateTranslation();stop();loadVoices();reposition();applyOverlayStyle();retryTranslation();retryAudio();wake();}
        $('sourceLanguage').onchange=()=>{const t=tracks[Number($('tracks').value)];if(!t)return;t.overrideLang=$('sourceLanguage').value==='auto'?'':$('sourceLanguage').value;if(t.overrideLang)try{localStorage.setItem('wv-source-language-preference',t.overrideLang);}catch{}refreshTrackUI();languageChanged();};
        $('targetLanguage').onchange=()=>{try{localStorage.setItem('wv-target-language',$('targetLanguage').value);}catch{}languageChanged();};
        for(const r of [.5,.75,.8,.9,1,1.1,1.25,1.5,1.75,2])$('videoRate').add(new Option(r+'x',String(r)));
        $('videoRate').onchange=()=>{onUserVideoRate(Number($('videoRate').value));renderVideoControls();wake();};
        $('videoPlay').onclick=()=>{if(video){if(video.paused||video.ended)video.play().catch(e=>status(String(e)));else video.pause();}};renderVideoControls();
        $('videoVolume').oninput=()=>setVideoBaselineVolume(Number($('videoVolume').value)/100);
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
        const voiceTest=document.createElement('button');voiceTest.textContent='Thử giọng hệ thống';voiceTest.onclick=startSystemVoicePreview;
        group(tp,'Giọng đọc',[$('engine'),$('edgeVoice'),$('voices'),voiceTest,$('voiceStatus')]);
        const rates=document.createElement('div');rates.className='pair';rates.append(labelOf('minRate'),labelOf('rate'));group(tp,'Tốc độ đọc (x)',[rates]);
        group(tp,'Đồng bộ tự động',[labelOf('videoFloor'),labelOf('syncOffset'),$('syncHelp')]);tp.append($('sync'));for(const el of [...tp.children])if(el.tagName==='BR')el.remove();
        const cp=pane(5), cd=cp.querySelector('details');cd.replaceWith(...cd.children);cp.querySelector('summary')?.remove();
        labelOf('subVisible').hidden=true;cp.prepend(labelOf('subMode'),$('captionPreview'));cp.append(merge);merge.classList.add('mergeCompact');
        group(cp,'Hiển thị',[labelOf('subSize'),labelOf('subBottom')]);
        group(cp,'Kiểu chữ và nền',[labelOf('subFont'),labelOf('subWeight'),labelOf('subColor'),labelOf('subBg'),labelOf('subOpacity'),labelOf('subOutline'),labelOf('subWidth'),labelOf('subSpacing')]).classList.add('captionAdvanced');
        group(cp,'Nhạc và xuất phụ đề',[labelOf('skipMusic'),labelOf('showMusic'),$('export')]);cp.append($('captionReset'));for(const el of [...cp.children])if(el.tagName==='DIV'&&!el.children.length)el.remove();
        const bp=pane(3);
        const cfgPanel=document.createElement('details');cfgPanel.open=true;cfgPanel.innerHTML='<summary>Cài đặt buffer</summary>';bp.append(cfgPanel);
        const configFields=[['batchMax','Batch (cue)',1,15],['bufferMax','Tải trước tối đa (cue)',1,600],['audioParallel','Request TTS đồng thời',1,16],['audioMB','Giới hạn cache audio (MB)',32,256]];
        const cfgGrid=document.createElement('div');cfgGrid.className='compactGrid';cfgPanel.append(cfgGrid);
        for(const [id,label,min,max] of configFields){const l=document.createElement('label');l.textContent=label;const e=document.createElement('input');Object.assign(e,{id,type:'number',min,max,step:1,defaultValue:bufferDefaults[id],value:bufferConfig[id]});l.append(e);cfgGrid.append(l);}
        function saveBuffer(){for(const [id,,min,max] of configFields){const e=$(id);bufferConfig[id]=clamp(e.value!==''&&Number.isFinite(+e.value)?Math.round(+e.value):bufferDefaults[id],min,max);}normalizeBuffer();while(audioBytes>cacheLimit()&&audioCache.size){const k=audioCache.keys().next().value;audioBytes-=audioCache.get(k).blob.size;audioCache.delete(k);}for(const [id] of configFields)$(id).value=bufferConfig[id];bufferEnd=-1;nextTranslation=nextAudio=nextMetrics=0;try{localStorage.setItem('bili-ai-buffer-unified',JSON.stringify({batchMax:bufferConfig.batchMax,bufferMax:bufferConfig.bufferMax,audioMB:bufferConfig.audioMB,audioParallel:bufferConfig.audioParallel}));}catch{status('Không lưu được cài đặt');}wake();}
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
        function selectTab(i){try{localStorage.setItem('bili-ai-tab',i);}catch{}tabs.forEach(b=>b.setAttribute('aria-selected',String(Number(b.dataset.tab)===i)));panes.forEach(p=>p.hidden=Number(p.dataset.pane)!==i);renderMetrics();}tabs.forEach(b=>b.onclick=()=>selectTab(Number(b.dataset.tab)));selectTab(clamp(Number(localStorage.getItem('bili-ai-tab')||0),0,5));

        const captionDefaults={"subSize": "16", "subBottom": "65", "subVisible": true, "subFont": "Arial", "subWeight": "600", "subMode": "vi", "subColor": "#ffffff", "subBg": "#000000", "subOpacity": "50", "subOutline": "1", "subWidth": "90", "subSpacing": "1.3"};
        function saveCaption(id){const el=$(id);if($(id+'Out'))$(id+'Out').textContent=el.value;try{localStorage.setItem('bili-ai-'+id,el.type==='checkbox'?String(el.checked):el.value);}catch{}}
        for(const id of Object.keys(captionDefaults)){const el=$(id);try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null){if(el.type==='checkbox')el.checked=v==='true';else el.value=v;}}catch{}el.oninput=()=>{saveCaption(id);applyOverlayStyle();nextCaption=0;wake();};saveCaption(id);}
        $('captionToggle').onclick=()=>{const el=$('subVisible');el.checked=!el.checked;saveCaption('subVisible');applyOverlayStyle();wake();};
        $('captionReset').onclick=()=>{for(const [id,v] of Object.entries(captionDefaults)){const el=$(id);if(el.type==='checkbox')el.checked=v;else el.value=v;saveCaption(id);}applyOverlayStyle();};applyOverlayStyle();
        for(const id of ['mergeCue','mergeGap','mergeLength','skipMusic','showMusic']){const el=$(id);try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null){if(el.type==='checkbox')el.checked=v==='true';else el.value=v;}}catch{}el.addEventListener('change',()=>{if(el.type==='number')el.value=clamp(el.value!==''&&Number.isFinite(Number(el.value))?Number(el.value):Number(el.defaultValue),Number(el.min),Number(el.max));try{localStorage.setItem('bili-ai-'+id,el.type==='checkbox'?String(el.checked):el.value);}catch{}if(id.startsWith('merge')){ $('mergeGap').disabled=$('mergeLength').disabled=!$('mergeCue').checked;if(segments.length)rebuildSpeech();}});} $('mergeGap').disabled=$('mergeLength').disabled=!$('mergeCue').checked;

        for(const [id,min,max,fallback] of [['videoFloor',50,100,80],['syncOffset',-2000,2000,0]]){const el=$(id);try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null&&Number.isFinite(Number(v)))el.value=clamp(Number(v),min,max);}catch{}el.onchange=()=>{el.value=clamp(el.value!==''&&Number.isFinite(Number(el.value))?Number(el.value):fallback,min,max);try{localStorage.setItem('bili-ai-'+id,el.value);}catch{}onSyncSettingsChange();wake();};}
        const duckControls=document.createElement('div');duckControls.id='duckControls';duckControls.innerHTML='<label><span>Tự giảm âm lượng video khi TTS đọc</span><input id="duckEnabled" type="checkbox"></label><div id="duckSettings"><label>Âm lượng còn lại (%) <input id="duckLevel" type="number" min="0" max="100" step="5" value="20"></label><label>Giảm âm trong (ms) <input id="duckAttack" type="number" min="0" max="2000" step="25" value="100"></label><label>Giữ âm thấp sau câu (ms) <input id="duckHold" type="number" min="0" max="3000" step="50" value="300"></label><label>Khôi phục âm trong (ms) <input id="duckRelease" type="number" min="0" max="3000" step="25" value="250"></label><small>Mức còn lại tính theo âm lượng video. Ví dụ: video 50% × còn lại 20% = 10%.</small></div>';$('volumeControls').after(duckControls);
        function updateDuckFields(){const on=$('duckEnabled').checked;$('duckSettings').hidden=!on;for(const id of ['duckLevel','duckAttack','duckHold','duckRelease'])$(id).disabled=!on;}
        for(const id of ['duckEnabled','duckLevel','duckAttack','duckHold','duckRelease']){const el=$(id);try{const value=localStorage.getItem('bili-ai-'+id);if(value!==null){if(el.type==='checkbox')el.checked=value==='true';else if(Number.isFinite(Number(value)))el.value=clamp(Number(value),Number(el.min),Number(el.max));}}catch{}el.onchange=()=>{if(el.type!=='checkbox')el.value=clamp(el.value!==''&&Number.isFinite(Number(el.value))?Number(el.value):Number(el.defaultValue),Number(el.min),Number(el.max));try{localStorage.setItem('bili-ai-'+id,el.type==='checkbox'?String(el.checked):el.value);}catch{}updateDuckFields();refreshDucking();wake();};}updateDuckFields();
        const backgroundHelp=document.createElement('small');backgroundHelp.className='wvBufferSummary';backgroundHelp.textContent='Tiếp tục dịch và đọc khi trang ở nền nếu video vẫn phát. Khi video tạm dừng, tải trước chỉ giữ trong giới hạn buffer.';pane(3).append(backgroundHelp);
        const promptFields={single:'promptSingle',batch:'promptBatch'};
        const fillPrompts=()=>{for(const [k,id] of Object.entries(promptFields))$(id).value=prompts[k];};fillPrompts();
        const savePrompts=()=>{invalidateTranslation();stop();translations.clear();reposition();try{localStorage.setItem('bili-ai-prompts',JSON.stringify(prompts));}catch{}$('promptStatus').textContent='Đã áp dụng; cache dịch đã xóa';};
        $('promptSave').onclick=()=>{for(const [k,id] of Object.entries(promptFields))prompts[k]=$(id).value.trim()||promptDefaults[k];savePrompts();};$('promptReset').onclick=()=>{prompts={...promptDefaults};fillPrompts();savePrompts();};
        for(const id of ['minRate','rate']){try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null)$(id).value=v;}catch{}$(id).onchange=()=>{const lo=minRate(),hi=maxRate();$('minRate').value=lo;$('rate').value=hi;try{localStorage.setItem('bili-ai-minRate',lo);localStorage.setItem('bili-ai-rate',hi);}catch{}onSyncSettingsChange();wake();};}
        $('contextAuto').checked=contextConfig.auto;$('contextStyle').value=contextConfig.style;
        for(const [id,k] of [['contextPrev','prev'],['contextNext','next']]){for(let i=0;i<=10;i++)$(id).add(new Option(String(i),String(i)));$(id).value=String(contextConfig[k]);}

        for(const id of ['edgeVoice'])$(id).onchange=()=>{if(id==='edgeVoice')try{localStorage.setItem('wv-edge-voice-'+voiceLanguage(),$('edgeVoice').value);}catch{}edgeCooldownUntil=0;cancelAudioJobs();stop();reposition();loadVoices();retryAudio();};

        $('translate').onchange=()=>{invalidateTranslation();stop();reposition();$('voices').value='';loadVoices();applyOverlayStyle();wake();};$('skipMusic').onchange=()=>{if(segments.length)rebuildSpeech();};$('load').onclick=analyze;$('tracks').onchange=()=>loadTrack(Number($('tracks').value));$('ttsToggle').onclick=()=>setTtsEnabled(!enabled);$('export').onclick=()=>{if(segments.length)download('subtitle.json',JSON.stringify(segments,null,2),false);};
        // Persist controls previously missing storage; existing handlers remain intact.
        const selectedModel=$('primaryProvider');
        selectedModel.add(new Option('Chưa chọn',''));
        try{selectedModel.dataset.saved=localStorage.getItem('bili-ai-primaryProvider')||'index';}catch{selectedModel.dataset.saved='index';}
        selectedModel.onchange=()=>{try{localStorage.setItem('bili-ai-primaryProvider',selectedModel.value);}catch{}invalidateTranslation();stop();reposition();retryTranslation();wake();};
        for(const id of ['engine','edgeVoice','translate','api']){const el=$(id);try{const v=localStorage.getItem('bili-ai-'+id);if(v!==null){if(el.type==='checkbox')el.checked=v==='true';else if([...el.options].some(o=>o.value===v))el.value=v;}}catch{}el.addEventListener('change',()=>{try{localStorage.setItem('bili-ai-'+id,el.type==='checkbox'?String(el.checked):el.value);}catch{status('Không lưu được cài đặt');}});}
        $('voices').addEventListener('change',()=>{try{localStorage.setItem('bili-ai-voice-'+voiceLanguage(),$('voices').value);}catch{}retryAudio();});
        for(const id of ['contextAuto','contextPrev','contextNext','contextStyle'])$(id).addEventListener('change',applyContext);
        for(const id of Object.values(promptFields))$(id).addEventListener('change',()=>{$('promptSave').click();});
        $('ttsToggle').addEventListener('click',()=>{try{localStorage.setItem('bili-ai-enabled',String(enabled));}catch{}});
        try{enabled=siteAdapter.id==='bilibili'&&localStorage.getItem('bili-ai-enabled')==='true';$('ttsToggle').setAttribute('aria-checked',String(enabled));}catch{}
        return {voiceTest};
    }

    let uiStarted=false,initialVideoProbe=null,initialVideoObserver=null;
    function waitForInitialVideo(){
        if(initialVideoObserver)return;
        const cleanup=()=>{clearTimeout(initialVideoProbe);initialVideoProbe=null;initialVideoObserver?.disconnect();initialVideoObserver=null;document.removeEventListener('visibilitychange',onVisible);};
        const probe=()=>{initialVideoProbe=null;if(uiStarted){cleanup();return;}if(siteAdapter.selectVideo()){cleanup();init();return;}initialVideoProbe=setTimeout(probe,document.hidden?30000:10000);};
        const queue=()=>{clearTimeout(initialVideoProbe);initialVideoProbe=setTimeout(probe,300);};
        const onVisible=()=>{if(!document.hidden)queue();};
        initialVideoObserver=new MutationObserver(records=>{
            if(records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&(node.matches?.('video')||node.shadowRoot||node.querySelector?.('video')))))queue();
        });
        initialVideoObserver.observe(document.documentElement,{childList:true,subtree:true});
        document.addEventListener('visibilitychange',onVisible);queue();
    }
    function init(){
        if(uiStarted)return;
        if(window!==window.top&&siteAdapter.id==='bilibili')return;
        if(window!==window.top&&(innerWidth<240||innerHeight<140))return;
        if(siteAdapter.id==='html5'&&!siteAdapter.selectVideo()){waitForInitialVideo();return;}
        if(root)return;
        const host=createOverlayHost();
        uiStarted=true;
        installPanelMarkup();
        const {voiceTest}=installSettingsControls();
        const panel=createPanelController(host);
        try{if(/Android/i.test(navigator.userAgent)&&localStorage.getItem('bili-ai-engine')===null)$('engine').value='system';}catch{}synth?.addEventListener?.('voiceschanged',loadVoices);loadVoices();setTimeout(loadVoices,1000);setTimeout(loadVoices,3000);updateStatusByCapture();
        installServiceManager();
        installCustomTtsEditor(voiceTest);
        const layout=installControlLayout({viewport:panel.viewport});
        panel.connectLayout(layout);
        bind();panel.mount();
        installSubtitleDiscovery();
        installBackgroundRuntime({layout,mount:panel.mount});
        autoTimer=setTimeout(analyze,800);
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

