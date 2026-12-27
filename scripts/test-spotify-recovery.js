/* Run with: node scripts/test-spotify-recovery.js
   Executes the actual application sources against simulated browser/Spotify responses.
   No Spotify credentials, network calls or dependencies are needed. */
const fs=require('node:fs');
const path=require('node:path');
const files=Object.fromEntries(['spotify.js','app.js','session.js','index.html','session.html'].map(p=>[p,fs.readFileSync(path.join(__dirname,'..',p),'utf8')]));
async function suite(files) {
  const results=[];
  const equal=(a,b,msg)=>{if(a!==b)throw Error(msg+` (expected ${b}, got ${a})`);};
  const ok=(v,msg)=>{if(!v)throw Error(msg);};
  const rejects=async(p,code)=>{try{await p;}catch(e){equal(e.code,code,"error classification");return e;}throw Error("Expected rejection "+code);};
  const test=async(name,fn)=>{try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:String(e.stack||e)});}};
  const prefix="muziekmix.spotify.";
  const historyKey="muziekmix.playedHistory.v1",recentKey="muziekmix.recentPlaybackHistory.v1";
  const oldClient="a".repeat(32),newClient="b".repeat(32);
  const scope="streaming user-read-email user-read-private user-modify-playback-state user-read-playback-state";
  const store=(seed={})=>{
    const m=new Map(Object.entries(seed).map(([k,v])=>[k,String(v)]));
    return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),dump:()=>Object.fromEntries(m)};
  };
  class Params {
    constructor(v=""){this.values=new Map(typeof v==="string"?v.replace(/^\?/,"").split("&").filter(Boolean).map(x=>{const i=x.indexOf("=");return [decodeURIComponent(i<0?x:x.slice(0,i)),decodeURIComponent(i<0?"":x.slice(i+1).replace(/\+/g," "))];}):Object.entries(v).map(([k,v])=>[k,String(v)]));}
    get(k){return this.values.get(k)??null;}
    has(k){return this.values.has(k);}
    toString(){return [...this.values].map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&");}
  }
  const response=(status,data={})=>({status,ok:status>=200&&status<300,json:async()=>data,headers:{get:()=>null}});
  const flush=async()=>{for(let i=0;i<80;i++)await Promise.resolve();};
  function auth(options={}){
    const localStorage=store({
      [prefix+"authVersion"]:"3",[prefix+"access"]:"old-access",[prefix+"refresh"]:"old-refresh",
      [prefix+"expiry"]:Date.now()+(options.expired?-1000:3600000),[prefix+"sessionClientId"]:oldClient,
      [prefix+"scope"]:options.legacy?"streaming user-read-private":scope,
      [historyKey]:'["old-song"]',[recentKey]:'["old-song","old-song"]',...options.seed
    });
    const sessionStorage=store(),calls=[],queue=[];
    const loc={origin:"https://example.test",pathname:"/Random-song/",search:"",href:"",assign(url){this.href=url;}};
    const window={APP_CONFIG:{spotifyClientId:oldClient,spotifyAuthVersion:3,spotifyRedirectUri:"https://example.test/Random-song/"},location:loc};
    let rand=0;
    const env={window,localStorage,sessionStorage,location:loc,document:{title:"test"},history:{replaceState(){loc.search="";}},URLSearchParams:Params,AbortController:class{constructor(){this.signal={};}abort(){}},crypto:{getRandomValues(a){for(let i=0;i<a.length;i++)a[i]=++rand%256;return a;},subtle:{digest:async()=>new Uint8Array(32)}},TextEncoder:class{encode(s){return Uint8Array.from(s,c=>c.charCodeAt(0));}},btoa:s=>Array.from(s,c=>String.fromCharCode(65+(c.charCodeAt(0)%26))).join(""),setTimeout:()=>1,clearTimeout:()=>{},fetch:async(url,opts)=>{calls.push({url,opts});if(!queue.length)throw Error("Unexpected request "+url);const item=queue.shift();if(typeof item==="function")return item(url,opts);if(item instanceof Error)throw item;return item;}};
    new Function(...Object.keys(env),files["spotify.js"])(...Object.values(env));
    return {api:window.SpotifyApp,localStorage,sessionStorage,loc,calls,queue,window,historyIntact(){equal(localStorage.getItem(historyKey),'["old-song"]',"unique history");equal(localStorage.getItem(recentKey),'["old-song","old-song"]',"recent history");}};
  }
  await test("Player 403 + valid profile preserves login",async()=>{
    const h=auth();h.queue.push(response(403,{error:{reason:"PREMIUM_REQUIRED",message:"Restriction"}}),response(200,{id:"user"}));
    await rejects(h.api.request("/me/player/play?device_id=x","PUT",{uris:["x"]}),"SPOTIFY_PLAYBACK_FORBIDDEN");
    ok(h.api.hasSession(),"login lost");equal(h.api.connectionIssue(),"","wrong recovery");equal(h.calls.length,2,"profile recheck");h.historyIntact();
  });
  await test("Search 403 + revoked profile invalidates only authorization",async()=>{
    const h=auth();h.queue.push(response(403),response(403));
    await rejects(h.api.request("/search"),"SPOTIFY_ACCESS_INVALID");
    ok(!h.api.hasSession(),"revoked token retained");equal(h.api.connectionIssue(),"access","persistent recovery");h.historyIntact();
  });
  await test("Playback 403 + temporary profile failure retains login",async()=>{
    const h=auth();h.queue.push(response(403),response(503));
    await rejects(h.api.request("/me/player/play","PUT"),"SPOTIFY_TEMPORARY");
    ok(h.api.hasSession(),"login lost");equal(h.api.connectionIssue(),"","false recovery");h.historyIntact();
  });
  for(const status of [429,500,503]){
    await test("Refresh HTTP "+status+" preserves tokens",async()=>{
      const h=auth({expired:true});h.queue.push(response(status,{error:"server_error"}));
      await rejects(h.api.token(),"SPOTIFY_TEMPORARY");equal(h.localStorage.getItem(prefix+"refresh"),"old-refresh","refresh removed");equal(h.api.connectionIssue(),"","false recovery");h.historyIntact();
    });
  }
  await test("Refresh network error preserves tokens",async()=>{
    const h=auth({expired:true});h.queue.push(new TypeError("network"));
    await rejects(h.api.token(),"SPOTIFY_TEMPORARY");ok(h.api.hasSession(),"login lost");h.historyIntact();
  });
  await test("invalid_grant requires new login",async()=>{
    const h=auth({expired:true});h.queue.push(response(400,{error:"invalid_grant"}));
    await rejects(h.api.token(),"SPOTIFY_SESSION_EXPIRED");ok(!h.api.hasSession(),"expired session retained");equal(h.api.connectionIssue(),"expired","reason not persisted");h.historyIntact();
  });
  await test("Concurrent refresh uses one request and preserves omitted refresh token",async()=>{
    const h=auth({expired:true});h.queue.push(response(200,{access_token:"fresh",expires_in:3600}));
    const out=await Promise.all([h.api.token(),h.api.token()]);equal(out.join(","),"fresh,fresh","refresh results");equal(h.calls.length,1,"duplicate refresh");equal(h.localStorage.getItem(prefix+"refresh"),"old-refresh","refresh lost");
  });
  await test("401 refresh and single retry",async()=>{
    const h=auth();h.queue.push(response(401),response(200,{access_token:"fresh",expires_in:3600}),response(200,{id:"user"}));
    equal((await h.api.profile()).id,"user","profile");equal(h.calls.length,3,"wrong retries");equal(h.calls[2].opts.headers.Authorization,"Bearer fresh","stale token");
  });
  await test("Second 401 persists expiry",async()=>{
    const h=auth();h.queue.push(response(401),response(200,{access_token:"fresh"}),response(401));
    await rejects(h.api.profile(),"SPOTIFY_SESSION_EXPIRED");ok(!h.api.hasSession(),"invalid session kept");h.historyIntact();
  });
  await test("Device 404 differs from track 404",async()=>{
    const h=auth();h.queue.push(response(404),response(404));await rejects(h.api.request("/me/player/play","PUT"),"SPOTIFY_DEVICE_UNAVAILABLE");await rejects(h.api.request("/tracks/abc"),"TRACK_NOT_FOUND");ok(h.api.hasSession(),"login lost");
  });
  async function begin(h,source="own",clientId=newClient){
    await h.api.login({source,clientId});
    const p=new Params(h.loc.href.split("?")[1]);
    ok(p.get("scope").split(" ").includes("user-read-email"),"SDK permission absent");
    equal(p.get("show_dialog"),"true","consent not forced");
    equal(p.get("code_challenge_method"),"S256","wrong PKCE");
    return p.get("state");
  }
  await test("Legacy scope requires confirmation but preserves session",async()=>{
    const h=auth({legacy:true});ok(!h.api.hasRequiredScopes(),"legacy incorrectly valid");ok(h.api.hasSession(),"legacy login erased");
  });
  await test("Cancelled developer switch keeps original connection",async()=>{
    const h=auth(),state=await begin(h);
    equal(h.api.currentClientId(),oldClient,"switch committed before authorization");
    h.loc.search="?error=access_denied&state="+state;
    await rejects(h.api.handleCallback(),"SPOTIFY_CALLBACK");
    equal(h.api.currentClientId(),oldClient,"cancel changed source");equal(h.localStorage.getItem(prefix+"access"),"old-access","old login erased");h.historyIntact();
  });
  await test("New account denied by allowlist keeps original login",async()=>{
    const h=auth(),state=await begin(h,"shared");
    h.loc.search="?code=abc&state="+state;h.queue.push(response(200,{access_token:"new",refresh_token:"new-refresh",scope}),response(403));
    await rejects(h.api.handleCallback(),"SPOTIFY_CALLBACK");
    equal(h.api.currentClientId(),oldClient,"failed new source committed");equal(h.localStorage.getItem(prefix+"access"),"old-access","old login erased");h.historyIntact();
  });
  await test("Successful switch validates new profile then commits",async()=>{
    const h=auth(),state=await begin(h,"shared");
    h.loc.search="?code=abc&state="+state;h.queue.push(response(200,{access_token:"new",refresh_token:"new-refresh",scope}),response(200,{id:"new-user"}));
    equal((await h.api.handleCallback()).id,"new-user","callback profile");
    equal(h.api.currentClientId(),newClient,"wrong client");equal(h.api.clientSource(),"shared","wrong source");ok(h.api.hasRequiredScopes(),"new scopes missing");equal(h.localStorage.getItem(prefix+"refresh"),"new-refresh","wrong refresh");h.historyIntact();
  });
  await test("Invalid state blocks code exchange",async()=>{
    const h=auth();await begin(h);h.loc.search="?code=abc&state=wrong";await rejects(h.api.handleCallback(),"SPOTIFY_CALLBACK");equal(h.calls.length,0,"unverified code exchanged");h.historyIntact();
  });
  await test("Incomplete consent does not replace valid session",async()=>{
    const h=auth(),state=await begin(h);h.loc.search="?code=abc&state="+state;h.queue.push(response(200,{access_token:"new",refresh_token:"new-refresh",scope:"streaming"}),response(200,{id:"user"}));await rejects(h.api.handleCallback(),"SPOTIFY_CALLBACK");equal(h.localStorage.getItem(prefix+"access"),"old-access","old login lost");
  });
  await test("Logout does not let a late refresh resurrect old credentials",async()=>{
    const h=auth({expired:true});let resolve;h.queue.push(()=>new Promise(r=>resolve=r));
    const refresh=h.api.token();await flush();h.api.clear();resolve(response(200,{access_token:"new"}));await rejects(refresh,"SPOTIFY_TEMPORARY");ok(!h.api.hasSession(),"logout undone");equal(h.api.connectionIssue(),"","logout produced recovery");h.historyIntact();
  });
  await test("Stale API response after another tab switches login is ignored",async()=>{
    const h=auth();let resolve;h.queue.push(()=>new Promise(r=>resolve=r));
    const request=h.api.profile();await flush();
    h.localStorage.setItem(prefix+"revision","other-tab");h.localStorage.setItem(prefix+"access","new-access");
    resolve(response(403));await rejects(request,"SPOTIFY_TEMPORARY");equal(h.localStorage.getItem(prefix+"access"),"new-access","new login erased");
  });
  function dom(html){
    const elements=new Map();
    function node(selector,tag=""){
      const attrs=new Map(),classes=new Set(),handlers=new Map();
      const el={value:"",textContent:"",innerHTML:"",hidden:/\bhidden\b/.test(tag),disabled:/\bdisabled\b/.test(tag),open:false,style:{},dataset:{},
        classList:{toggle:(c,on)=>{if(on===undefined)on=!classes.has(c);on?classes.add(c):classes.delete(c);return on;},add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)},
        setAttribute:(k,v)=>attrs.set(k,String(v)),getAttribute:k=>attrs.get(k),removeAttribute:k=>attrs.delete(k),
        addEventListener:(k,fn)=>{const a=handlers.get(k)||[];a.push(fn);handlers.set(k,a);},removeEventListener:(k,fn)=>handlers.set(k,(handlers.get(k)||[]).filter(f=>f!==fn)),
        fire(k="click"){return Promise.all((handlers.get(k)||[]).map(fn=>fn({target:el,preventDefault(){}})));},
        showModal(){this.open=true;},close(){this.open=false;},querySelector(){return null;},closest(){return null;}
      };
      elements.set(selector,el);return el;
    }
    for(const m of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g))node("#"+m[1],m[0]);
    for(const name of ["player-card","progress-track","back-button"])if(html.includes(name))node("."+name);
    const document={querySelector:s=>elements.get(s)||null,querySelectorAll:()=>[],addEventListener(){},createElement:()=>node("script"),head:{appendChild(){}}};
    return {document,elements,$:s=>{const el=elements.get(s);if(!el)throw Error("Missing element "+s);return el;}};
  }
  function session({stall=false,genres=["rock"],selected=["rock"],catalog,history=[],recent=[],trackResponse,playbackResponse,playbackApiResponse,canonicalize,deviceResponse,playRequest,transferResponse}={}){
    const ui=dom(files["session.html"]),localStorage=store({[historyKey]:JSON.stringify(history),[recentKey]:JSON.stringify(recent)}),sessionStorage=store({"muziekmix.session.genres":JSON.stringify(selected)});
    let currentSdk=null,failPlay=false,blockReady=stall,redirect="",playState=null,clock=0,activeDevice="",deviceChecks=0;
    class SessionDate extends Date { static now(){return clock;} }
    const calls=[],instances=[],apiCalls=[],transferCalls=[];
    const tracks=catalog || [1,2,3].map(n=>({title:"Song "+n,artist:"Artist",year:2000,genres,spotifyUri:"spotify:track:track"+n}));
    const window={TRACKS:tracks,canonicalHistoryKey:canonicalize,location:{replace:u=>redirect=u,assign:u=>redirect=u},SpotifyApp:{hasSession:()=>true,hasRequiredScopes:()=>true,profile:async()=>({id:"user"}),token:async()=>"token",request:async(path,method,body)=>{
      apiCalls.push(path);
      if(path.startsWith("/tracks/")){
        const uri="spotify:track:"+path.split("/").pop();
        const expected=tracks.find(t=>t.top2000Playback?.uri===uri)?.top2000Playback;
        const response=expected?{uri,name:expected.title,artists:expected.artists.map(name=>({name})),album:{id:"album",images:[]},duration_ms:expected.durationMs}:{uri,name:"Song",artists:[{name:"Artist"}],album:{id:"album",images:[]},duration_ms:180000};
        return trackResponse?trackResponse(uri,response):response;
      }
      if(path==="/me/player/devices"){
        const device="device-"+instances.length;
        const context={device,activeDevice,checks:++deviceChecks,instances:instances.length,playCalls:calls.length,transfers:transferCalls.length};
        return deviceResponse?deviceResponse(context):{devices:[{id:device,is_active:activeDevice===device}]};
      }
      if(path==="/me/player"&&method==="PUT"){
        transferCalls.push(body.device_ids[0]);
        if(transferResponse)await transferResponse(body,transferCalls.length);
        activeDevice=body.device_ids[0];
        return null;
      }
      if(path.startsWith("/me/player/play")){
        calls.push(body.uris[0]);if(failPlay){failPlay=false;throw Object.assign(Error("Playback restricted"),{code:"SPOTIFY_PLAYBACK_FORBIDDEN"});}
        if(playRequest)await playRequest({uri:body.uris[0],device:path.split("device_id=")[1],attempt:calls.length,instances:instances.length,activeDevice,sdk:currentSdk});
        activeDevice=path.split("device_id=")[1];
        const nextState={paused:false,position:0,duration:180000,track_window:{current_track:{uri:body.uris[0]}}};
        playState=playbackResponse?playbackResponse(body.uris[0],nextState,calls.length,playState):nextState;
        currentSdk.emit("player_state_changed",playState);return null;
      }
      if(path==="/me/player"&&method===undefined&&playbackApiResponse)return playbackApiResponse(calls.at(-1),calls.length,instances.length);
      throw Error("Unexpected session call "+path);
    }},Spotify:{Player:class {
      constructor(){this.handlers={};currentSdk=this;instances.push(this);}
      addListener(k,fn){this.handlers[k]=fn;}
      emit(k,v){this.handlers[k]?.(v);}
      async connect(){if(!blockReady)this.emit("ready",{device_id:"device-"+instances.length});return true;}
      disconnect(){this.disconnected=true;}
      async activateElement(){}
      async getCurrentState(){return playState;}
      async pause(){if(playState){playState={...playState,paused:true};this.emit("player_state_changed",playState);}}
      async resume(){if(playState){playState={...playState,paused:false};this.emit("player_state_changed",playState);}}
    }}};
    const env={...ui,window,localStorage,sessionStorage,document:ui.document,Date:SessionDate,setTimeout:(fn,ms)=>{const h={active:true};if(ms===18000&&blockReady||ms<=1000)Promise.resolve().then(()=>{if(h.active){clock+=ms;fn();}});return h;},clearTimeout:h=>{if(h)h.active=false;},setInterval:()=>1,clearInterval:()=>{}};
    new Function(...Object.keys(env),files["session.js"])(...Object.values(env));
    return {...ui,localStorage,sessionStorage,calls,instances,apiCalls,transferCalls,failNext(){failPlay=true;},unblock(){blockReady=false;},sdk:()=>currentSdk,redirect:()=>redirect,played:()=>JSON.parse(localStorage.getItem(historyKey)||"[]"),recent:()=>JSON.parse(localStorage.getItem(recentKey)||"[]")};
  }
  await test("Player init, failed play retries same song, double-next, reconnect and history",async()=>{
    const h=session();await flush();
    ok(!h.$("#startPlayback").disabled,"player did not initialize");
    h.failNext();await h.$("#startPlayback").fire();await flush();
    equal(h.played().length,0,"failed play recorded");equal(h.calls.length,1,"unexpected play count");ok(!h.$("#startPlayback").disabled,"failed play button blocked");
    await h.$("#startPlayback").fire();await flush();equal(h.calls[0],h.calls[1],"retry skipped song");equal(h.played().length,1,"first play not counted");equal(h.recent().length,1,"first recent event incorrect");
    const a=h.$("#nextButton").fire(),b=h.$("#nextButton").fire();await Promise.all([a,b]);await flush();equal(h.calls.length,3,"double click skipped");equal(h.played().length,2,"history count wrong");
    const last=h.calls.at(-1);h.sdk().emit("not_ready");await flush();ok(h.$("#nextButton").disabled,"disconnected next allowed");ok(!h.$("#retryPlayer").hidden,"retry missing");
    await h.$("#retryPlayer").fire();await flush();equal(h.instances.length,2,"player not replaced");ok(!h.$("#pauseButton").disabled,"resume unavailable");
    await h.$("#pauseButton").fire();await flush();equal(h.calls.at(-1),last,"resume changed song");equal(h.played().length,2,"resume changed unique history");equal(h.recent().length,2,"resume counted as new song");
  });
  const missingDevice=()=>Object.assign(Error("Het Spotify-afspeelapparaat is niet beschikbaar."),{code:"SPOTIFY_DEVICE_UNAVAILABLE"});
  await test("Next recovers a delayed device registration and transfer before playing the same pending track",async()=>{
    let checksAfterTransfer=0;
    const h=session({
      playRequest:({attempt})=>{if(attempt===2)throw missingDevice();},
      deviceResponse:({device,checks,transfers})=>({devices:[
        {id:"other-device",is_active:true},
        ...(checks<3?[]:[{id:device,is_active:transfers>0&&++checksAfterTransfer>=3}])
      ]})
    });
    await flush();await h.$("#startPlayback").fire();await flush();
    await h.$("#nextButton").fire();await flush();
    equal(h.calls.length,3,"wrong playback retries");
    equal(h.calls[1],h.calls[2],"device repair changed pending song");
    equal(h.transferCalls.join(","),"device-1","did not transfer exclusively to this browser");
    equal(h.instances.length,1,"unnecessary SDK recreation");
    ok(checksAfterTransfer>=3,"play was not gated on active device");
    equal(h.played().length,2,"history lost or duplicated");
    ok(h.$("#retryPlayer").hidden,"misleading reconnect prompt");
    ok(!h.$("#revealButton").disabled,"cannot reveal recovered playback");
  });
  await test("A device that still returns 404 is replaced once and the pending recording is retried",async()=>{
    const h=session({playRequest:({attempt,instances})=>{if(attempt>1&&instances===1)throw missingDevice();}});
    await flush();await h.$("#startPlayback").fire();await flush();
    await h.$("#nextButton").fire();await flush();
    equal(h.instances.length,2,"SDK was not replaced exactly once");
    equal(h.calls.length,4,"wrong number of attempts");
    equal(new Set(h.calls.slice(1)).size,1,"recovery skipped pending recording");
    equal(h.transferCalls.join(","),"device-2","wrong transfer device");
    equal(h.played().length,2,"history mismatch");
    ok(h.$("#retryPlayer").hidden,"retry remains visible");
  });
  await test("A disconnected device is not reported as reconnected until Spotify lists the new browser ID",async()=>{
    let registered=false;
    const h=session({deviceResponse:({device})=>({devices:registered?[{id:device,is_active:false}]:[{id:"other-device",is_active:true}]})});
    await flush();await h.$("#startPlayback").fire();await flush();
    h.sdk().emit("not_ready");await flush();
    await h.$("#retryPlayer").fire();await flush();
    ok(!h.$("#retryPlayer").hidden,"false successful reconnect");
    ok(h.$("#nextButton").disabled,"next enabled on unregistered device");
    equal(h.transferCalls.length,0,"manual registration check transferred playback");
    equal(h.played().length,1,"failed reconnect changed history");
    registered=true;
    await h.$("#retryPlayer").fire();await flush();
    ok(h.$("#retryPlayer").hidden,"registered device not accepted");
    await h.$("#nextButton").fire();await flush();
    equal(h.played().length,2,"reconnected next not played");
  });
  await test("Persistent device errors stop after bounded recovery and preserve the pending track for a later click",async()=>{
    let broken=true;
    const h=session({playRequest:({attempt})=>{if(attempt>1&&broken)throw missingDevice();}});
    await flush();await h.$("#startPlayback").fire();await flush();
    await h.$("#nextButton").fire();await flush();
    equal(h.instances.length,2,"infinite reconnect");
    equal(h.calls.length,4,"unbounded playback retries");
    equal(h.played().length,1,"failed playback counted");
    ok(!h.$("#retryPlayer").hidden,"no repair button");
    ok(h.$("#nextButton").disabled,"unavailable device still enabled");
    broken=false;
    await h.$("#retryPlayer").fire();await flush();
    await h.$("#nextButton").fire();await flush();
    equal(h.calls.at(-1),h.calls[1],"reconnect lost pending song");
    equal(h.played().length,2,"recovered track not counted exactly once");
  });
  await test("Device loss during playback request recovers without selecting another device",async()=>{
    const h=session({playRequest:({attempt,sdk})=>{if(attempt===2){sdk.emit("not_ready");throw missingDevice();}}});
    await flush();await h.$("#startPlayback").fire();await flush();
    await h.$("#nextButton").fire();await flush();
    equal(h.instances.length,2,"device loss not recovered");
    equal(h.calls[1],h.calls[2],"wrong retry recording");
    equal(h.transferCalls.join(","),"device-2","wrong device");
    equal(h.played().length,2,"failed device changed history");
  });
  await test("Track genres stay hidden until reveal and reset on next track",async()=>{
    for(const [genres,expected] of [
      [["rock"],"Genre: Rock"],
      [["rock","pop","rock","alles","unknown"],"Genres: Pop · Rock"]
    ]){
      const h=session({genres});await flush();
      const label=h.$("#trackGenres");
      ok(label.hidden,"genre visible before first playback");
      await h.$("#startPlayback").fire();await flush();
      ok(label.hidden,"genre visible before reveal");
      equal(label.textContent,expected,"wrong catalog genres");
      await h.$("#revealButton").fire();await flush();
      ok(!label.hidden,"genre missing after reveal");
      await h.$("#nextButton").fire();await flush();
      ok(label.hidden,"genre visible on next concealed track");
      await h.$("#revealButton").fire();await flush();
      equal(label.textContent,expected,"next genre incorrect");ok(!label.hidden,"next genre not revealed");
      ok(!h.elements.has("#spotifyTrackLink"),"obsolete link remains");
    }
  });
  const makeTrack=(title,genre,includeInAll=true)=>({title,artist:"Artist",year:2000,genres:[genre],includeInAll,spotifyUri:"spotify:track:"+title});
  const normal=makeTrack("normal","rock"),other=makeTrack("other","pop",false),christmas=makeTrack("christmas","kerst",false);
  const catalog=[normal,other,christmas];
  const trackHistoryKey=t=>`${t.title}\u0000${t.artist}`.toLocaleLowerCase("nl");
  await test("Alles excludes Christmas during initial selection, expansion and session-repeat fallback",async()=>{
    for(const history of [[],[normal,other].map(trackHistoryKey)]){
      const h=session({selected:["alles"],catalog,history});await flush();
      await h.$("#startPlayback").fire();await flush();
      equal(h.calls[0],"spotify:track:normal","initial Alles selected wrong track");
      await h.$("#nextButton").fire();await flush();
      equal(h.calls[1],"spotify:track:other","expanded/repeat Alles excluded ordinary remainder");
      await h.$("#nextButton").fire();await flush();
      equal(h.calls.length,2,"Alles played a third track despite last 100");
      ok(h.calls.every(uri=>!uri.endsWith(":christmas")),"Christmas leaked through Alles fallback");
    }
  });
  await test("Other genre and repeat fallbacks cannot select Christmas without opt-in",async()=>{
    for(const history of [[],[normal,other].map(trackHistoryKey)]){
      const h=session({selected:["rock"],catalog:[normal,other,{...christmas,includeInAll:true}],history});await flush();
      await h.$("#startPlayback").fire();await flush();
      equal(h.calls[0],"spotify:track:normal","rock initial track incorrect");
      await h.$("#nextButton").fire();await flush();
      equal(h.calls[1],"spotify:track:other","regular genre fallback missing");
      await h.$("#nextButton").fire();await flush();
      equal(h.calls.length,2,"unexpected third track");
    }
  });
  await test("Christmas genre is playable, revealed and available in explicit multi-select",async()=>{
    const h=session({selected:["kerst"],catalog});await flush();
    await h.$("#startPlayback").fire();await flush();
    equal(h.calls[0],"spotify:track:christmas","explicit Christmas failed");
    ok(h.$("#trackGenres").hidden,"Christmas revealed too early");
    await h.$("#revealButton").fire();await flush();
    equal(h.$("#trackGenres").textContent,"Genre: Kerstmuziek","Christmas label missing");
    ok(!h.$("#trackGenres").hidden,"Christmas label hidden on reveal");
    const mix=session({selected:["rock","kerst"],catalog});await flush();
    await mix.$("#startPlayback").fire();await flush();
    await mix.$("#nextButton").fire();await flush();
    equal(new Set(mix.calls).size,2,"mixed genre repeated");
    ok(mix.calls.includes("spotify:track:normal")&&mix.calls.includes("spotify:track:christmas"),"explicit mix failed");
  });
  await test("Home available counts require explicit Christmas selection",async()=>{
    // Execute the actual selection and count functions, without connecting Spotify or initializing the DOM.
    const marker="\n  function renderGenres()";
    ok(files["app.js"].includes(marker),"app genre selection boundary missing");
    const code=files["app.js"].slice(0,files["app.js"].indexOf(marker))+"\n  return {availableCount,poolForGenres};\n})();";
    const mixed={...christmas,genre:"kerst",genres:["kerst","rock"],includeInAll:true};
    const window={TRACKS:[normal,other,mixed],SpotifyApp:{connectionIssue:()=>""}};
    const api=new Function("window","localStorage","return "+code)(window,store({[historyKey]:JSON.stringify([trackHistoryKey(normal)])}));
    equal(api.availableCount(["alles"]),0,"Alles count includes Christmas or excluded tracks");
    equal(api.availableCount(["rock"]),0,"rock count includes Christmas");
    equal(api.availableCount(["kerst"]),1,"Christmas count incorrect");
    equal(api.poolForGenres(["rock","kerst"]).length,2,"explicit mix count incorrect");
  });
  await test("Top 2000 shares existing global history with other genres in both directions",async()=>{
    const shared={...makeTrack("shared","rock"),genres:["rock","top2000"]};
    const onlyTop=makeTrack("onlytop","top2000"),onlyRock=makeTrack("onlyrock","rock");
    const sharedCatalog=[shared,onlyTop,onlyRock,christmas];
    for(const [playedVia,nextGenre,newTrack] of [["rock","top2000",onlyTop],["top2000","rock",onlyRock]]){
      const first=session({selected:[playedVia],catalog:[shared,christmas]});await flush();
      await first.$("#startPlayback").fire();await flush();
      equal(first.calls[0],shared.spotifyUri,"shared recording not played");
      equal(first.played().length,1,"shared recording missing or duplicated in history");
      equal(first.recent().length,1,"shared recording missing from last 100");
      await first.$("#revealButton").fire();await flush();
      equal(first.$("#trackGenres").textContent,"Genres: Rock · Top 2000","shared genres not revealed");
      const next=session({selected:[nextGenre],catalog:sharedCatalog,history:first.played(),recent:first.recent()});await flush();
      await next.$("#startPlayback").fire();await flush();
      equal(next.calls[0],newTrack.spotifyUri,"already played shared recording was selected before a fresh recording");
      equal(next.played().length,2,"global history count incorrect");
    }
    const mixed=session({selected:["rock","top2000"],catalog:[shared,onlyTop,onlyRock]});await flush();
    await mixed.$("#startPlayback").fire();await flush();
    await mixed.$("#nextButton").fire();await flush();
    await mixed.$("#nextButton").fire();await flush();
    equal(new Set(mixed.calls).size,3,"shared recording counted twice in multi-select");
    equal(mixed.played().length,3,"multi-select history count incorrect");
  });
  await test("Top 2000 home counts share history, include all songs in Alles and deduplicate combined genres",async()=>{
    const marker="\n  function renderGenres()";
    const code=files["app.js"].slice(0,files["app.js"].indexOf(marker))+"\n  return {availableCount,poolForGenres};\n})();";
    const shared={...makeTrack("shared","rock"),genres:["rock","top2000"]};
    const onlyTop=makeTrack("onlytop","top2000"),onlyRock=makeTrack("onlyrock","rock");
    const window={TRACKS:[shared,onlyTop,onlyRock,christmas],SpotifyApp:{connectionIssue:()=>""}};
    const history=store({[historyKey]:JSON.stringify([])});
    const api=new Function("window","localStorage","return "+code)(window,history);
    equal(api.availableCount(["top2000"]),2,"wrong Top 2000 starting count");
    equal(api.availableCount(["alles"]),3,"Top 2000 missing from Alles or Christmas included");
    equal(api.availableCount(["rock","top2000"]),3,"combined count contains duplicates");
    history.setItem(historyKey,JSON.stringify([trackHistoryKey(shared)]));
    equal(api.availableCount(["top2000"]),1,"shared recording still fresh in Top 2000");
    equal(api.availableCount(["rock"]),1,"shared recording still fresh in Rock");
    equal(api.availableCount(["alles"]),2,"shared recording counted twice in Alles");
  });
  await test("Top 2000 rank is revealed only for a Top 2000-only session",async()=>{
    const first={...makeTrack("numberOne","rock"),genres:["rock","top2000"],top2000Rank:1};
    const second={...makeTrack("numberTwo","top2000"),top2000Rank:1504};
    for (const [t,char] of [[first,"A"],[second,"B"]]) {
      t.spotifyUri="spotify:track:"+char.repeat(22);
      t.top2000Playback={uri:t.spotifyUri,title:t.title,artists:[t.artist],durationMs:180000};
    }
    const rankCatalog=[first,second];
    const expected=new Map([[first.spotifyUri,"Genres: Rock · Top 2000 (2026: plek 1)"],[second.spotifyUri,"Genre: Top 2000 (2026: plek 1504)"]]);
    const h=session({selected:["top2000"],catalog:rankCatalog});await flush();
    const label=h.$("#trackGenres");
    ok(label.hidden,"rank visible before playback");
    await h.$("#startPlayback").fire();await flush();
    ok(label.hidden,"rank visible before reveal");
    await h.$("#revealButton").fire();await flush();
    ok(!label.hidden,"rank still hidden after reveal");
    equal(label.textContent,expected.get(h.calls[0]),"incorrect rank for first track");
    await h.$("#nextButton").fire();await flush();
    ok(label.hidden,"old rank visible on next track");
    await h.$("#revealButton").fire();await flush();
    equal(label.textContent,expected.get(h.calls[1]),"rank did not update for next track");
    for(const selected of [["rock"],["alles"],["top2000","rock"]]){
      const otherSession=session({selected,catalog:[first]});await flush();
      await otherSession.$("#startPlayback").fire();await flush();
      await otherSession.$("#revealButton").fire();await flush();
      equal(otherSession.$("#trackGenres").textContent,"Genres: Rock · Top 2000","rank shown outside solo Top 2000");
    }
    for(const invalidRank of [undefined,0,2001,"1"]){
      const missing=session({selected:["top2000"],catalog:[{...second,top2000Rank:invalidRank}]});await flush();
      await missing.$("#startPlayback").fire();await flush();
      await missing.$("#revealButton").fire();await flush();
      equal(missing.$("#trackGenres").textContent,"Genre: Top 2000","invalid rank displayed");
    }
    const fallback=session({selected:["top2000"],catalog:[first,normal]});await flush();
    await fallback.$("#startPlayback").fire();await flush();
    await fallback.$("#revealButton").fire();await flush();
    equal(fallback.$("#trackGenres").textContent,expected.get(first.spotifyUri),"rank missing in original genre");
    await fallback.$("#nextButton").fire();await flush();
    ok(fallback.$("#trackGenres").hidden,"rank visible before fallback reveal");
    await fallback.$("#revealButton").fire();await flush();
    equal(fallback.$("#trackGenres").textContent,"Genre: Rock","rank leaked to unranked fallback");
  });
  await test("All 100 Top 2000 recordings reveal the exact official title and artist, original year and rank",async()=>{
    const vm=require("node:vm"),context={window:{}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","library/v2-top2000.js"),"utf8"),context);
    for(const t of context.window.LIB_V2_TOP2000){
      const h=session({selected:["top2000"],catalog:[t]});await flush();
      await h.$("#startPlayback").fire();await flush();
      equal(h.calls[0],t.top2000Playback.uri,"wrong recording: "+t.title);
      await h.$("#revealButton").fire();await flush();
      equal(h.$("#trackTitle").textContent,t.top2000Title,"wrong official title");
      equal(h.$("#trackArtist").textContent,t.top2000Artist,"wrong official artist");
      equal(h.$("#trackYear").textContent,String(t.year),"wrong original year");
      equal(h.$("#trackGenres").textContent,"Genre: Top 2000 (2026: plek "+t.top2000Rank+")","wrong rank");
      equal(h.played()[0],trackHistoryKey(t),"changed history identity");
      ok(!h.apiCalls.some(x=>x.startsWith("/search")),"used free search");
    }
  });
  await test("Top 2000 rejects incorrect and unavailable recordings without playing or recording history",async()=>{
    const uri="spotify:track:"+"C".repeat(22), t={...makeTrack("checked","rock"),genres:["rock","top2000"],top2000Rank:454,top2000Title:"Official Title",top2000Artist:"Artist ft. Singer",year:2013,spotifyUri:uri,top2000Playback:{uri,title:"Checked Title",artists:["Artist"],durationMs:180000}};
    for(const patch of [{name:"Wrong Song"},{artists:[{name:"Different Artist"}]},{duration_ms:120000},{uri:"spotify:track:"+"D".repeat(22)},{is_playable:false}]){
      const h=session({selected:["top2000"],catalog:[t],trackResponse:(_,r)=>({...r,...patch})});await flush();
      await h.$("#startPlayback").fire();await flush();
      equal(h.calls.length,0,"incorrect song played");
      equal(h.played().length,0,"incorrect song counted");
      ok(!h.apiCalls.some(x=>x.startsWith("/search")),"used unsafe fallback search");
    }
    for(const selected of [["rock"],["alles"],["top2000","rock"]]){
      const h=session({selected,catalog:[t]});await flush();
      await h.$("#startPlayback").fire();await flush();
      await h.$("#revealButton").fire();await flush();
      equal(h.$("#trackTitle").textContent,t.top2000Title,"official answer changed by genre");
      equal(h.$("#trackArtist").textContent,t.top2000Artist,"official artist changed by genre");
      equal(h.$("#trackYear").textContent,String(t.year),"release year changed by genre");
      equal(h.$("#trackGenres").textContent,"Genres: Rock · Top 2000","unexpected rank outside solo genre");
    }
    const relinked="spotify:track:"+"E".repeat(22);
    const h=session({selected:["top2000"],catalog:[t],trackResponse:(_,r)=>({...r,uri:relinked,linked_from:{uri}})});await flush();
    await h.$("#startPlayback").fire();await flush();
    equal(h.calls[0],relinked,"verified Spotify relink rejected");
  });
  const verifiedCatalog = ["A","B","C","D"].map((char,i)=>{
    const t={...makeTrack("Verified "+char,"top2000"),top2000Rank:10+i,top2000Title:"Official "+char,top2000Artist:"Artist",year:1980+i,spotifyUri:"spotify:track:"+char.repeat(22)};
    t.top2000Playback={uri:t.spotifyUri,title:t.title,artists:[t.artist],durationMs:180000};
    return t;
  });
  const albumResponse = t => ({uri:t.spotifyUri,name:t.title,artists:[{name:t.artist}],album:{id:t.title,images:[]},duration_ms:180000,external_ids:{isrc:"ISRC_"+t.title}});
  const aliasUri = uri => "spotify:track:"+uri.slice(14,15).toLowerCase().repeat(22);
  await test("Verified Top 2000 recordings in Alles resume after a failed transfer without changing title or history",async()=>{
    const h=session({selected:["alles"],catalog:verifiedCatalog,
      playRequest:({attempt})=>{if(attempt===2)throw missingDevice();},
      deviceResponse:({device,activeDevice,instances})=>({devices:[{id:device,is_active:instances===1?false:activeDevice===device}]}),
      transferResponse:(_,attempt)=>{if(attempt===1)throw missingDevice();}
    });
    await flush();await h.$("#startPlayback").fire();await flush();
    await h.$("#nextButton").fire();await flush();
    equal(h.instances.length,2,"failed transfer did not recreate browser");
    equal(h.calls[1],h.calls[2],"verified recording changed");
    equal(h.transferCalls.join(","),"device-1,device-2","transfer targeted wrong device");
    equal(h.played().length,2,"verified history wrong after recovery");
    const t=verifiedCatalog.find(t=>t.spotifyUri===h.calls.at(-1));
    await h.$("#revealButton").fire();await flush();
    equal(h.$("#trackTitle").textContent,t.top2000Title,"wrong verified title after recovery");
    equal(h.$("#trackGenres").textContent,"Genre: Top 2000","unexpected rank in Alles");
  });
  await test("Top 2000 next accepts proven Spotify aliases, reveals the right answer and continues without duplicates",async()=>{
    const h=session({selected:["top2000"],catalog:verifiedCatalog,
      trackResponse:(uri,r)=>{
        const t=verifiedCatalog.find(t=>t.spotifyUri===uri||aliasUri(t.spotifyUri)===uri);
        if(!t)return r;
        const metadata=albumResponse(t);
        return uri===t.spotifyUri?metadata:{...metadata,uri, ...(t.top2000Rank%2===0?{linked_from:{uri:t.spotifyUri}}:{})};
      },
      playbackResponse:(uri,state,index)=>index===1?state:{...state,track_window:{current_track:{uri:aliasUri(uri)}}}
    });await flush();
    for(let i=0;i<4;i++){
      await h.$(i?"#nextButton":"#startPlayback").fire();await flush();
      const t=verifiedCatalog.find(t=>t.spotifyUri===h.calls.at(-1));
      equal(h.played().length,i+1,"confirmed alias missing from history");
      ok(h.$("#errorMessage").hidden,"alias generated a playback error");
      ok(!h.$("#revealButton").hidden&&!h.$("#revealButton").disabled,"cannot reveal alias");
      await h.$("#revealButton").fire();await flush();
      equal(h.$("#trackTitle").textContent,t.top2000Title,"wrong revealed alias title");
      equal(h.$("#trackYear").textContent,String(t.year),"wrong revealed alias year");
      equal(h.$("#trackGenres").textContent,"Genre: Top 2000 (2026: plek "+t.top2000Rank+")","wrong revealed alias rank");
      await h.$("#pauseButton").fire();await flush();
      equal(h.$("#statusText").textContent,"Gepauzeerd","alias cannot pause");
      await h.$("#pauseButton").fire();await flush();
      equal(h.$("#statusText").textContent,"Sessie actief","alias cannot resume");
    }
    equal(new Set(h.calls).size,4,"next restarted an existing track");
    equal(h.recent().length,4,"incorrect recent history");
    ok(h.apiCalls.filter(p=>p.startsWith("/tracks/")).length<=7,"alias verification repeatedly calls metadata");
  });
  await test("Top 2000 accepts SDK original URI when the resolved URI is officially relinked",async()=>{
    const t=verifiedCatalog[0];
    const h=session({selected:["top2000"],catalog:[t],trackResponse:(_,r)=>({...r,uri:aliasUri(t.spotifyUri),linked_from:{id:t.spotifyUri.slice(14)}}),
      playbackResponse:(_,state)=>({...state,track_window:{current_track:{uri:t.spotifyUri}}})});await flush();
    await h.$("#startPlayback").fire();await flush();
    equal(h.calls[0],aliasUri(t.spotifyUri),"wrong requested relink");
    equal(h.played().length,1,"original SDK URI not confirmed");
    ok(!h.$("#revealButton").hidden,"relinked original not revealable");
    ok(!h.apiCalls.includes("/me/player"),"unneeded Web API fallback");
  });
  await test("Top 2000 confirms playback through the current browser device when SDK is stale",async()=>{
    const h=session({selected:["top2000"],catalog:verifiedCatalog,
      playbackResponse:(_,state,index,previous)=>index===1?state:previous,
      playbackApiResponse:(uri,_,device)=>({device:{id:"device-"+device},is_playing:true,progress_ms:1800,item:albumResponse(verifiedCatalog.find(t=>t.spotifyUri===uri))})
    });await flush();
    await h.$("#startPlayback").fire();await flush();
    for(let i=2;i<=4;i++){
      await h.$("#nextButton").fire();await flush();
      equal(h.played().length,i,"stale SDK blocked verified active browser playback");
      ok(!h.$("#revealButton").hidden&&!h.$("#revealButton").disabled,"reveal blocked");
      await h.$("#revealButton").fire();await flush();
      equal(h.$("#trackTitle").textContent,verifiedCatalog.find(t=>t.spotifyUri===h.calls.at(-1)).top2000Title,"stale title");
    }
    equal(new Set(h.calls).size,4,"SDK delay caused repeated track");
    equal(h.apiCalls.filter(p=>p==="/me/player").length,3,"Web API fallback should be limited");
  });
  await test("Top 2000 skips an unverified recording instead of looping or revealing the previous answer",async()=>{
    for(const mode of ["wrong-recording","wrong-device","paused","first-track"]){
      const h=session({selected:["top2000"],catalog:verifiedCatalog,
        trackResponse:(uri,r)=>verifiedCatalog.some(t=>t.spotifyUri===uri)?albumResponse(verifiedCatalog.find(t=>t.spotifyUri===uri)):{...r,uri,name:"Wrong recording",artists:[{name:"Other artist"}],external_ids:{isrc:"wrong"}},
        playbackResponse:(uri,state,index)=>index===(mode==="first-track"?1:2)?{...state,track_window:{current_track:{uri:aliasUri(uri)}}}:state,
        playbackApiResponse:(uri)=>({device:{id:mode==="wrong-device"?"other-device":"device-1"},is_playing:mode!=="paused",item:mode==="wrong-device"||mode==="paused"?albumResponse(verifiedCatalog.find(t=>t.spotifyUri===uri)):{uri:aliasUri(uri),name:"Wrong recording",artists:[{name:"Other artist"}],duration_ms:180000}})
      });await flush();
      if(mode!=="first-track"){await h.$("#startPlayback").fire();await flush();await h.$("#revealButton").fire();await flush();}
      const action=mode==="first-track"?"#startPlayback":"#nextButton";
      await h.$(action).fire();await flush();
      const skipped=h.calls.at(-1);
      equal(h.$("#statusText").textContent,"Nummer overgeslagen","unconfirmed track did not skip");
      ok(h.$("#revealButton").hidden&&h.$("#revealButton").disabled,"unconfirmed answer revealable");
      ok(h.$("#pauseButton").disabled,"unconfirmed recording can resume");
      ok(!h.$(action).disabled,"player cannot continue");
      equal(h.played().length,mode==="first-track"?0:1,"unconfirmed track recorded in history");
      await h.$(action).fire();await flush();
      ok(h.calls.at(-1)!==skipped,"next repeated unconfirmed track");
      equal(h.played().length,mode==="first-track"?1:2,"next verified track not recorded");
      ok(!h.$("#revealButton").hidden,"reveal not restored");
    }
  });
  await test("A continuous session plays and reveals all 100 Top 2000 recordings with alternate verified playback IDs",async()=>{
    const vm=require("node:vm"),context={window:{}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","library/v2-top2000.js"),"utf8"),context);
    const catalog=context.window.LIB_V2_TOP2000;
    const aliases=new Map(catalog.map((t,i)=>["spotify:track:"+("Z"+String(i).padStart(21,"0")),t]));
    const targets=new Map(catalog.map(t=>[t.top2000Playback.uri,t]));
    const aliasFor=new Map([...aliases].map(([uri,t])=>[t.top2000Playback.uri,uri]));
    const h=session({selected:["top2000"],catalog,
      trackResponse:(uri,r)=>{
        const t=aliases.get(uri)||targets.get(uri);if(!t)return r;
        const expected=t.top2000Playback;
        return {uri,name:expected.title,artists:expected.artists.map(name=>({name})),duration_ms:expected.durationMs,album:{id:t.title,images:[]},external_ids:{isrc:"TEST_"+expected.uri}};
      },
      playbackResponse:(uri,state,index)=>index%2?state:{...state,track_window:{current_track:{uri:aliasFor.get(uri)}}}
    });await flush();
    for(let i=0;i<catalog.length;i++){
      await h.$(i?"#nextButton":"#startPlayback").fire();await flush();
      const t=targets.get(h.calls.at(-1));
      ok(t,"played unknown recording");
      equal(h.played().length,i+1,"not counted after song "+(i+1));
      ok(!h.$("#revealButton").hidden&&!h.$("#revealButton").disabled,"reveal failed after song "+(i+1));
      await h.$("#revealButton").fire();await flush();
      equal(h.$("#trackTitle").textContent,t.top2000Title,"wrong title");
      equal(h.$("#trackArtist").textContent,t.top2000Artist,"wrong artist");
      equal(h.$("#trackYear").textContent,String(t.year),"wrong year");
      equal(h.$("#trackGenres").textContent,"Genre: Top 2000 (2026: plek "+t.top2000Rank+")","wrong rank");
    }
    equal(new Set(h.calls).size,100,"duplicate playback in full Top 2000 session");
    equal(h.recent().length,100,"last 100 history incorrect");
  });
  const requestedTrackIds = h => h.apiCalls.filter(p=>p.startsWith("/tracks/")).map(p=>p.split("/").pop());
  const preloadCatalog = ["first","second","third"].map(title=>makeTrack(title,"rock"));
  await test("The next recording is resolved during playback and reused, without playback or history advance",async()=>{
    const h=session({catalog:preloadCatalog});await flush();
    equal(requestedTrackIds(h).length,1,"first track not prepared");
    await h.$("#startPlayback").fire();await flush();
    const ids=requestedTrackIds(h);
    equal(ids.length,2,"next metadata not preloaded");
    const reserved=ids[1];
    ok(ids[0]!==reserved,"preloaded current track");
    equal(h.calls.length,1,"lookahead started audio");
    equal(h.played().length,1,"lookahead marked played");
    equal(h.recent().length,1,"lookahead changed recent history");
    await h.$("#nextButton").fire();await flush();
    equal(h.calls[1],"spotify:track:"+reserved,"foreground did not reuse prepared recording");
    equal(requestedTrackIds(h).filter(id=>id===reserved).length,1,"duplicate metadata lookup");
    equal(h.played().length,2,"second song not counted exactly once");
    await h.$("#nextButton").fire();await flush();
    equal(new Set(h.calls).size,3,"duplicate session recording");
    equal(h.recent().length,3,"recent history not exactly three plays");
  });
  await test("Clicking Next during a slow preload joins the same request",async()=>{
    let release,lookups=0;
    const h=session({catalog:preloadCatalog,trackResponse:(uri,r)=>{
      if(++lookups===2)return new Promise(resolve=>{release=()=>resolve(r);});
      return r;
    }});await flush();
    await h.$("#startPlayback").fire();await flush();
    ok(release,"second recording was not requested in background");
    const reserved=requestedTrackIds(h)[1];
    const next=h.$("#nextButton").fire();await flush();
    equal(h.calls.length,1,"played before metadata resolved");
    equal(requestedTrackIds(h).filter(id=>id===reserved).length,1,"started a second request for the same recording");
    release();await next;await flush();
    equal(h.calls[1],"spotify:track:"+reserved,"preload result not reused");
    equal(h.played().length,2,"slow preload counted incorrectly");
  });
  await test("A temporary lookahead failure stays silent and normal next still works",async()=>{
    let lookups=0;
    const h=session({catalog:preloadCatalog,trackResponse:(uri,r)=>{
      if(++lookups===2)throw Object.assign(Error("Temporary failure"),{code:"SPOTIFY_TEMPORARY"});
      return r;
    }});await flush();
    await h.$("#startPlayback").fire();await flush();
    ok(h.$("#errorMessage").hidden,"background error interrupted current song");
    equal(h.played().length,1,"failed preload marked history");
    await h.$("#nextButton").fire();await flush();
    equal(h.played().length,2,"failed preload blocked next");
    ok(h.calls[0]!==h.calls[1],"failed preload replayed current song");
  });
  await test("The genre choice is not opened until Next is clicked, after which selection respects the choice",async()=>{
    const fresh=makeTrack("fresh","rock"),old=makeTrack("old","rock"),other=makeTrack("other","pop");
    const h=session({catalog:[fresh,old,other],history:[trackHistoryKey(old)]});await flush();
    await h.$("#startPlayback").fire();await flush();
    equal(h.calls[0],fresh.spotifyUri,"wrong fresh track");
    ok(!h.$("#genreChoiceDialog").open,"preload opened genre dialog");
    equal(h.apiCalls.filter(p=>p.startsWith("/tracks/")).length,1,"lookahead chose before user decision");
    const next=h.$("#nextButton").fire();await flush();
    ok(h.$("#genreChoiceDialog").open,"expected genre decision missing");
    await h.$("#stayInGenres").fire();await next;await flush();
    equal(h.calls[1],old.spotifyUri,"stay choice overridden");
    equal(h.played().length,2,"historical track should not inflate unique history");
    await h.$("#nextButton").fire();await flush();
    equal(h.calls[2],other.spotifyUri,"fallback did not use remaining global fresh recording");
  });
  await test("Preloaded and initial pending recordings are revalidated against history from another tab",async()=>{
    for(const beforeFirstClick of [true,false]){
      const h=session({catalog:preloadCatalog});await flush();
      if(!beforeFirstClick){await h.$("#startPlayback").fire();await flush();}
      const reserved=requestedTrackIds(h).at(-1);
      const playedElsewhere=preloadCatalog.find(t=>t.spotifyUri==="spotify:track:"+reserved);
      h.localStorage.setItem(historyKey,JSON.stringify([...h.played(),trackHistoryKey(playedElsewhere)]));
      h.localStorage.setItem(recentKey,JSON.stringify([...h.recent(),trackHistoryKey(playedElsewhere)]));
      await h.$(beforeFirstClick?"#startPlayback":"#nextButton").fire();await flush();
      ok(h.calls.at(-1)!==playedElsewhere.spotifyUri,"stale prepared track already played elsewhere was repeated");
    }
  });

  // Exercise the real compiled catalogue, including the official Top 2000
  // title variant, not only synthetic two-genre fixtures.
  const realWindow={};
  for(const [,file] of files["index.html"].matchAll(/<script src="(library\/v2-[^"?]+\.js)/g)) {
    new Function("window",fs.readFileSync(path.join(__dirname,"..",file),"utf8"))(realWindow);
  }
  const realCatalog=realWindow.TRACKS;
  const canonicalize=realWindow.canonicalHistoryKey;
  function homeAPI(catalog,history){
    const marker="\n  function renderGenres()";
    const code=files["app.js"].slice(0,files["app.js"].indexOf(marker))+"\n  return {availableCount,poolForGenres,currentPlayedHistory};\n})();";
    return new Function("window","localStorage","return "+code)(
      {TRACKS:catalog,canonicalHistoryKey:canonicalize,SpotifyApp:{connectionIssue:()=>""}},
      store({[historyKey]:JSON.stringify(history)})
    );
  }
  await test("All real shared catalogue entries use one global history across every genre and Alles",async()=>{
    const shared=realCatalog.filter(t=>t.genres.length>1);
    equal(shared.length,50,"unexpected shared-recording count");
    equal(shared.reduce((count,t)=>count+t.genres.length-1,0),51,"unexpected overlap count");
    const ids=realCatalog.filter(t=>t.spotifyUri).map(t=>t.spotifyUri);
    equal(new Set(ids).size,ids.length,"same Spotify ID listed separately");
    const before=homeAPI(realCatalog,[]);
    for (const t of shared) {
      // The mock has fixed URI lookups but does not contact Spotify.
      const track=t.spotifyUri?t:{...t,spotifyUri:"spotify:track:shared"};
      for (const playedVia of t.genres) {
        const first=session({selected:[playedVia],catalog:[track],canonicalize});await flush();
        await first.$("#startPlayback").fire();await flush();
        equal(first.played().length,1,"shared track not recorded");
        const after=homeAPI(realCatalog,first.played());
        for(const g of t.genres)equal(after.availableCount([g]),before.availableCount([g])-1,"shared count remained available in "+g);
        equal(after.availableCount(t.genres),before.availableCount(t.genres)-1,"multiselect counted shared track twice");
        if(t.includeInAll)equal(after.availableCount(["alles"]),before.availableCount(["alles"])-1,"Alles not updated");
        for (const nextGenre of t.genres.filter(g=>g!==playedVia)) {
          const fresh=makeTrack("fresh-test",nextGenre);
          const next=session({selected:[nextGenre],catalog:[track,fresh],history:first.played(),recent:first.recent(),canonicalize});await flush();
          await next.$("#startPlayback").fire();await flush();
          equal(next.calls[0],fresh.spotifyUri,"shared recording reappeared in "+nextGenre);
        }
      }
    }
  });
  await test("The Animals title aliases merge all three genres and respect existing history, including Alles",async()=>{
    const animals=realCatalog.find(t=>t.top2000Rank===161);
    equal(realCatalog.filter(t=>t.artist==="The Animals"&&/house of the rising sun/i.test(t.title)).length,1,"Animals duplicate survived");
    equal([...animals.genres].sort().join(","),"bluesjazzswing,rock,top2000","Animals lost a genre");
    const oldKeys=["house of the rising sun\u0000the animals","the house of the rising sun\u0000the animals"];
    const before=homeAPI(realCatalog,[]);
    for(const history of [[oldKeys[0]],[oldKeys[1]],oldKeys]){
      const after=homeAPI(realCatalog,history);
      equal(after.currentPlayedHistory().length,1,"old aliases inflate unique history");
      for(const genre of ["rock","top2000","bluesjazzswing","alles"]){
        equal(after.availableCount([genre]),before.availableCount([genre])-1,"old alias remains available in "+genre);
        const fresh=makeTrack("fresh-animal-test",genre==="alles"?"rock":genre);
        const h=session({selected:[genre],catalog:[animals,fresh],history,recent:history,canonicalize});await flush();
        await h.$("#startPlayback").fire();await flush();
        equal(h.calls[0],fresh.spotifyUri,"historical animal song selected before fresh recording");
      }
    }
    const h=session({selected:["alles"],catalog:[animals,makeTrack("one","rock"),makeTrack("two","top2000")],canonicalize});await flush();
    for(let i=0;i<3;i++){await h.$(i?"#nextButton":"#startPlayback").fire();await flush();}
    equal(h.calls.filter(uri=>uri===animals.spotifyUri).length,1,"Animals played twice in Alles");
    equal(h.played().length,3,"incorrect Alles history");
    const ranked=session({selected:["top2000"],catalog:[animals],canonicalize});await flush();
    await ranked.$("#startPlayback").fire();await flush();await ranked.$("#revealButton").fire();await flush();
    equal(ranked.$("#trackTitle").textContent,"The House Of The Rising Sun","official title lost");
    ok(ranked.$("#trackGenres").textContent.includes("Top 2000 (2026: plek 161)"),"official rank lost");
  });
  await test("Player initialization timeout is recoverable",async()=>{
    const h=session({stall:true});await flush();ok(!h.$("#retryPlayer").hidden,"timeout missing retry");ok(h.$("#startPlayback").disabled,"unready play enabled");ok(h.instances[0].disconnected,"stalled player not disconnected");
    h.unblock();await h.$("#retryPlayer").fire();await flush();ok(!h.$("#startPlayback").disabled,"retry failed");equal(h.instances.length,2,"retry didn't create new player");
  });
  await test("All static JS and referenced HTML IDs are valid",async()=>{
    for(const [js,html] of [["app.js","index.html"],["session.js","session.html"]]){
      new Function(files[js]);const ids=[...files[html].matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);equal(ids.length,new Set(ids).size,"Duplicate IDs");for(const m of files[js].matchAll(/\$\(['"]#([^'"]+)['"]\)/g))ok(ids.includes(m[1]),"Missing HTML ID "+m[1]);
    }new Function(files["spotify.js"]);
  });
  return results;
}
suite(files).then(results=>{for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?'\n'+r.error:''));console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');if(results.some(r=>!r.pass))process.exitCode=1;}).catch(e=>{console.error(e);process.exitCode=1;});
