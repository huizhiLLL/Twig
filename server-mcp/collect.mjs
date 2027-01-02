import { atomic, policy, run } from "./policy.mjs";

// Discard free text, including journal fields controlled by applications.
export function summarize(raw) {
  if (Buffer.byteLength(raw) > 262144) throw Error("log");
  return raw.split("\n").filter(Boolean).slice(-20).map(line => {
    const row = JSON.parse(line);
    if (!Object.hasOwn(row,"__REALTIME_TIMESTAMP") || !/^[0-9]{16}$/.test(row.__REALTIME_TIMESTAMP) || !Object.hasOwn(row,"PRIORITY") || !/^[0-7]$/.test(row.PRIORITY)) throw Error("journal");
    const event = ["failed","started","stopped","starting","stopping","timeout","error","warning"]
      .find(word => String(row.MESSAGE).toLowerCase().startsWith(word)) || "other";
    return {time: new Date(Number(row.__REALTIME_TIMESTAMP)/1000).toISOString(), priority: Number(row.PRIORITY), event};
  });
}

export function snapshot(p, exec = run) {
  const services = {}, containers = {}, logs = {};
  for (const id of p.services) {
    const unit = id + ".service";
    services[id] = "unknown";
    try {
      const state = exec("systemctl", ["show","-p","ActiveState","--value",unit]);
      if (["active","inactive","failed","activating","deactivating","reloading","maintenance"].includes(state)) services[id] = state;
    } catch {}
    try {
      logs[id] = summarize(exec("journalctl", ["-q","--no-pager","-u",unit,"-n","20","-o","json","--output-fields=PRIORITY,MESSAGE"]));
    } catch { logs[id] = null; }
  }
  for (const id of p.containers) {
    containers[id] = "unknown";
    try {
      const result = exec("docker", ["container","inspect","--format","{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}",id]);
      const [name,state,health] = result.split(" ");
      if (name === "/" + id && ["created","restarting","running","removing","paused","exited","dead"].includes(state))
        containers[id] = {state, health: ["healthy","unhealthy","starting"].includes(health) ? health : null};
    } catch {}
  }
  return {at:Date.now(),services,containers,logs};
}

if (import.meta.main) atomic("/var/lib/twig-server-mcp/snapshot/status.json",snapshot(policy()));
