#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { realpathSync, lstatSync, readlinkSync, existsSync } from "node:fs";
const base="/opt/twig-server-mcp";
function links(){return {current:realpathSync(base+"/current"), previous:existsSync(base+"/previous")?realpathSync(base+"/previous"):null};}
function valid(path){return !!path && /^\/opt\/twig-server-mcp\/releases\/[a-f0-9]{7,40}$/.test(path) && existsSync(path+"/server.mjs");}
function switchTo(path){execFileSync("ln",["-s",path,base+"/current.next"]);execFileSync("mv",["-Tf",base+"/current.next",base+"/current"]);execFileSync("systemctl",["restart","twig-server-mcp.service"]);}
const [command]=process.argv.slice(2);
if(process.getuid()!==0) throw Error("root required");
const state=links();
if(command==="status") console.log(JSON.stringify(state));
else if(command==="rollback" && valid(state.previous) && state.previous!==state.current){
  execFileSync("ln",["-sfn",state.current,base+"/previous.next"]);execFileSync("mv",["-Tf",base+"/previous.next",base+"/previous"]);switchTo(state.previous);
} else throw Error("Use status or rollback with a distinct previous release");
