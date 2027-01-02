import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { atomic, policy, root, run, settings, validate } from "./policy.mjs";

export function sign(p, op, key) {
  validate(p,op);
  const plan = { id:randomUUID(), expires:Date.now()+120000, op };
  const ticket = Buffer.from(JSON.stringify(plan)).toString("base64url");
  const mac = createHmac("sha256",key).update(ticket).digest("hex");
  return { ...plan, ticket:ticket+"."+mac, status:"awaiting_local_approval" };
}

export function verify(ticket,key,p) {
  if (!/^[\w-]{1,512}\.[a-f0-9]{64}$/.test(ticket)) throw Error("ticket");
  const [data,mac] = ticket.split(".");
  if (!timingSafeEqual(createHmac("sha256",key).update(data).digest(),Buffer.from(mac,"hex"))) throw Error("signature");
  const plan = JSON.parse(Buffer.from(data,"base64url"));
  if (!/^[a-f0-9-]{36}$/.test(plan.id) || !Number.isSafeInteger(plan.expires) ||
      plan.expires <= Date.now() || plan.expires > Date.now()+120000) throw Error("expired");
  validate(p,plan.op);
  return plan;
}

export function execute(plan,p,dir=root,exec=run) {
  const {op, id} = plan;
  validate(p,op);
  if (Date.now() >= plan.expires) throw Error("expired");
  const file = dir+"/audit/"+id;
  writeFileSync(file,JSON.stringify({at:Date.now(),op,status:"approved"})+"\n",{flag:"wx",mode:0o600});
  const {kind,target,action} = op;
  let status = "failed_or_unknown";
  try {
    if (kind === "settings") {
      writeFileSync(file+".backup",JSON.stringify(settings(dir)),{flag:"wx",mode:0o600});
      atomic(dir+"/settings.json",{logLevel:action},0o640);
    } else if (kind === "container") {
      const identity = exec("docker",["container","inspect","--format","{{.Name}} {{.Id}}",target]);
      const [name,hash] = identity.split(" ");
      if (name !== "/"+target || !/^[0-9a-f]{64}$/.test(hash)) throw Error("identity");
      exec("docker",["container",action,hash],60000);
    } else if (kind === "service") {
      exec("systemctl",[action,target+".service"],60000);
    } else {
      exec("systemctl",["start","twig-"+target+"-"+action+".service"],120000);
    }
    status = "completed";
  } finally {
    appendFileSync(file,JSON.stringify({at:Date.now(),status})+"\n");
  }
}

if (import.meta.main) {
  const io = createInterface({input:process.stdin,output:process.stdout});
  try {
    if (!process.stdin.isTTY || process.getuid() !== 0) throw Error("tty");
    const ticket = await io.question("Ticket (never paste a bearer token): ");
    const check = () => {
      const key = readFileSync(root+"/write.key","utf8").trim();
      if (!/^[a-f0-9]{64}$/.test(key) || key === readFileSync(root+"/read.key","utf8").trim()) throw Error("key");
      return verify(ticket,key,policy());
    };
    const plan = check();
    console.log(JSON.stringify(plan.op));
    if (await io.question("Confirm by typing "+plan.id+": ") !== plan.id) throw Error("cancel");
    execute(check(),policy());
    console.log("Completed");
  } catch {
    console.error("Rejected or failed. Inspect the audit directory before retrying.");
    process.exitCode=1;
  } finally { io.close(); }
}
