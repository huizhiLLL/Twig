import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { appFor } from "./server.mjs";
import { validate, atomic, safeRead, settings } from "./policy.mjs";
import { summarize, snapshot } from "./collect.mjs";
import { sign, verify, execute } from "./approval.mjs";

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

test("write credential sees prepare tool but cannot bypass scope, shape or approval",async()=>{
 const w="b".repeat(64);
 const s=await listen();try{
  const readList=await rpc(s.port,"a".repeat(64),"tools/list",{});assert.ok(!readList.body.result.tools.some(x=>x.name==="request_change"));
  const writeList=await rpc(s.port,w,"tools/list",{});assert.equal(writeList.body.result.tools.find(x=>x.name==="request_change").annotations.readOnlyHint,false);
  for(const args of [{kind:"service",target:"nginx",action:"restart"},{kind:"container",target:"api-1; id",action:"stop"},{kind:"service",target:"ssh",action:"status"},{kind:"settings",target:"logLevel",action:"info",extra:true}]){
   const r=await rpc(s.port,w,"tools/call",{name:"request_change",arguments:args});assert.equal(r.body.result.isError,true);
  }
  const ok=await rpc(s.port,w,"tools/call",{name:"request_change",arguments:{kind:"service",target:"ssh",action:"restart"}});
  assert.equal(ok.body.result.structuredContent.status,"awaiting_local_approval");
  const plan=verify(ok.body.result.structuredContent.ticket,w,p);assert.deepEqual(plan.op,{kind:"service",target:"ssh",action:"restart"});
  const no=await rpc(s.port,"a".repeat(64),"tools/call",{name:"request_change",arguments:plan.op});assert.ok(no.body.error || no.body.result?.isError);assert.equal(no.body.result?.structuredContent?.ticket,undefined);
 }finally{await s.close();}
});

test("signed tickets reject tampering, wrong key and expiry",()=>{
 const key="b".repeat(64);const {ticket}=sign(p,{kind:"service",target:"ssh",action:"restart"},key);const plan=verify(ticket,key,p);
 assert.equal(plan.op.target,"ssh");assert.throws(()=>verify(ticket,"c".repeat(64),p));
 const [data,mac]=ticket.split(".");assert.throws(()=>verify(data+"."+(mac[0]==="a"?"b":"a")+mac.slice(1),key,p));
 assert.throws(()=>verify(ticket,key,{...p,manageServices:[]}));
 const original=Date.now;try{Date.now=()=>original()+120001;assert.throws(()=>verify(ticket,key,p));}finally{Date.now=original;}
 for(const op of [{kind:"service",target:"docker",action:"restart"},{kind:"service",target:"ssh",action:"reload"},{kind:"release",target:"../../etc",action:"deploy"},{kind:"settings",target:"logLevel",action:"debug"},null]) assert.throws(()=>validate(p,op));
});

test("execution uses fixed argv, audits result, and cannot replay",()=>{
 const dir=mkdtempSync(join(tmpdir(),"twig-sm-"));mkdirSync(join(dir,"audit"));
 const key="b".repeat(64);const plan=verify(sign(p,{kind:"container",target:"api-1",action:"restart"},key).ticket,key,p);
 const calls=[];
 const exec=(file,args)=>{calls.push([file,args]);if(args[0]==="container"&&args[1]==="inspect")return "/api-1 "+"d".repeat(64);if(args[0]==="container"&&args[1]==="restart")return "";throw Error("unexpected");};
 execute(plan,p,dir,exec);assert.deepEqual(calls,[["docker",["container","inspect","--format","{{.Name}} {{.Id}}","api-1"]],["docker",["container","restart","d".repeat(64)]]]);
 const audit=readFileSync(join(dir,"audit",plan.id),"utf8").trim().split("\n").map(JSON.parse);assert.deepEqual(audit.map(x=>x.status),["approved","completed"]);
 assert.throws(()=>execute(plan,p,dir,exec),/EEXIST/);assert.equal(calls.length,2);
});
test("settings change requires typed authorization, makes backup and validates content",()=>{
 const dir=mkdtempSync(join(tmpdir(),"twig-sm-"));mkdirSync(join(dir,"audit"));writeFileSync(join(dir,"settings.json"),JSON.stringify({logLevel:"info"}));
 const key="b".repeat(64);const plan=verify(sign(p,{kind:"settings",target:"logLevel",action:"warn"},key).ticket,key,p);
 execute(plan,p,dir);assert.deepEqual(settings(dir),{logLevel:"warn"});assert.deepEqual(JSON.parse(readFileSync(join(dir,"audit",plan.id+".backup"),"utf8")),{logLevel:"info"});
 atomic(join(dir,"x"),"test",0o600);assert.equal(safeRead(join(dir,"x"),8).toString(),"test\n");assert.throws(()=>safeRead(join(dir,"x"),2));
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
