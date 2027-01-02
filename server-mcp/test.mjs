import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appFor } from "./server.mjs";
import { atomic, safeRead, settings } from "./policy.mjs";
import { summarize, snapshot } from "./collect.mjs";

const p={services:["docker","ssh"],containers:["api-1"],manageServices:["ssh"],manageContainers:["api-1"],releases:[],settings:true};
const now=()=>Date.now();
const snap=()=>({at:now(),services:{docker:"active",ssh:"inactive"},containers:{"api-1":{state:"running",health:"healthy"}},logs:{docker:[{time:new Date().toISOString(),priority:6,event:"started"}],ssh:[]}});
async function listen(options={}){
  const app=appFor({read:"a".repeat(64),write:"b".repeat(64),p,snapshot:snap,getSettings:()=>settings(options.dir),...options});
  const server=http.createServer(app);
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  return {server,port:server.address().port,close:()=>{const done=new Promise(r=>server.close(r));server.closeAllConnections();return done;}};
}
function request(port,method,body,headers={}){
  return new Promise((resolve,reject)=>{
    const text=body===undefined?"":JSON.stringify(body);
    const req=http.request({host:"127.0.0.1",port,path:"/mcp",method,headers:{Host:"127.0.0.1:8796","Content-Type":"application/json",Accept:"application/json, text/event-stream","Content-Length":Buffer.byteLength(text),...headers}},res=>{
      let chunks="";res.on("data",x=>chunks+=x);res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body:chunks?(chunks[0]==="{"?JSON.parse(chunks):chunks):null}));
    });req.on("error",reject);if(text)req.write(text);req.end();
  });
}
const rpc=(port,token,method,params,extra={})=>request(port,"POST",{jsonrpc:"2.0",id:1,method,params},{Authorization:"Bearer "+token,...extra});
const init={protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"test",version:"1"}};

test("HTTP boundary rejects missing, malformed and wrong credentials before MCP",async()=>{
 const s=await listen();try{
  for(const headers of [{},{Authorization:"Bearer nope"},{Authorization:"Bearer "+"c".repeat(64)}]){
   const r=await rpc(s.port,headers.Authorization?.slice(7), "initialize",init,headers);
   assert.equal(r.status,401);assert.match(r.headers["www-authenticate"],/^Bearer/);assert.equal(r.body,"Unauthorized");
  }
  const wrongHost=await rpc(s.port,"a".repeat(64),"initialize",init,{Host:"evil.example"});
  assert.equal(wrongHost.status,403);
  const wrongOrigin=await rpc(s.port,"a".repeat(64),"initialize",init,{Origin:"https://evil.example"});
  assert.equal(wrongOrigin.status,403);
  assert.equal((await request(s.port,"GET",undefined,{Authorization:"Bearer "+"a".repeat(64)})).status,405);
 }finally{await s.close();}
});

test("authorized initialize and read-only tool flow; production default hides writes",async()=>{
 const s=await listen({write:undefined});try{
  const r=await rpc(s.port,"a".repeat(64),"initialize",init);
  assert.equal(r.status,200);assert.equal(r.body.result.serverInfo.name,"twig-server");
  const list=await rpc(s.port,"a".repeat(64),"tools/list",{});
  const names=list.body.result.tools.map(x=>x.name);assert.deepEqual(names,["host_resources","workload_status","service_logs","read_settings"]);
  assert.ok(list.body.result.tools.every(x=>x.annotations.readOnlyHint));
  const host=await rpc(s.port,"a".repeat(64),"tools/call",{name:"host_resources",arguments:{}});
  assert.ok(host.body.result.structuredContent.cpuCount>0);
  const state=await rpc(s.port,"a".repeat(64),"tools/call",{name:"workload_status",arguments:{}});
  assert.equal(state.body.result.structuredContent.services.docker,"active");assert.equal(state.body.result.structuredContent.services.nginx,undefined);
  const denied=await rpc(s.port,"a".repeat(64),"tools/call",{name:"request_change",arguments:{kind:"service",target:"ssh",action:"restart"}});
  assert.ok(denied.body.error || denied.body.result?.isError);assert.equal(denied.body.result?.structuredContent?.ticket,undefined);
 }finally{await s.close();}
});

test("legacy write credentials never authorize operations",async()=>{
 const s=await listen();try{
   const result=await rpc(s.port,"b".repeat(64),"tools/list",{});
   assert.equal(result.status,401);
 }finally{await s.close();}
});

test("settings are restricted to a single log level",t=>{
 const dir=mkdtempSync(join(tmpdir(),"twig-sm-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 atomic(join(dir,"settings.json"),{logLevel:"info"});
 assert.deepEqual(settings(dir),{logLevel:"info"});
 atomic(join(dir,"settings.json"),{logLevel:"info",extra:true});
 assert.throws(()=>settings(dir));
 assert.throws(()=>safeRead(join(dir,"settings.json"),2));
});

test("collector drops application text, bounds logs and reports only allowlisted workloads",()=>{
 const secret="TOPSECRET-private-token";
 const rows=[JSON.stringify({__REALTIME_TIMESTAMP:"1767225600000000",PRIORITY:"3",MESSAGE:"failed "+secret}),JSON.stringify({__REALTIME_TIMESTAMP:"1767225601000000",PRIORITY:"6",MESSAGE:"started "+secret})].join("\n");
 const clean=JSON.stringify(summarize(rows));assert.ok(!clean.includes(secret));assert.deepEqual(summarize(rows).map(x=>x.event),["failed","started"]);
 assert.throws(()=>summarize(JSON.stringify({__REALTIME_TIMESTAMP:"foo",PRIORITY:"3",MESSAGE:secret})));
 const exec=(file,args)=>{if(file==="systemctl")return "active";if(file==="journalctl")return rows;if(file==="docker")return "/api-1 running healthy";throw Error("unexpected");};
 const s=snapshot({services:["docker"],containers:["api-1"]},exec);assert.equal(s.containers["api-1"].health,"healthy");assert.equal(s.logs.docker.length,2);assert.ok(!JSON.stringify(s).includes(secret));
});

test("missing or stale snapshot fails closed",async()=>{
 const s=await listen({snapshot:()=>({at:1,services:{},containers:{},logs:{}})});try{
  const r=await rpc(s.port,"a".repeat(64),"tools/call",{name:"workload_status",arguments:{}});assert.equal(r.body.result.isError,true);
 }finally{await s.close();}
});
