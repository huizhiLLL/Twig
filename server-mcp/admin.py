import threading
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import selectors
import socket
import struct
import subprocess
import sys
import tempfile
import time
import uuid

AUDIT = Path("/var/log/twig-server-mcp/audit")
SOCKET = "/run/twig-server-admin/control"


def require(condition):
    if not condition:
        raise ValueError("rejected")


def now():
    return int(time.time() * 1000)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def valid_id(value):
    return str(uuid.UUID(value)) == value


def redact(data):
    # Free-form secrets cannot be identified reliably. Do not send secrets in commands.
    lines = []
    if b"PRIVATE KEY" in data:
        return "[redacted]"
    for line in data.decode("utf8", "replace").splitlines():
        if re.search(r"(?i)password|passwd|credential|secret|authorization|token|cookie|private.key|bearer|api.?key|://[^/ ]+@|[A-Za-z0-9_+/=-]{28,}", line):
            lines.append("[redacted]")
        else:
            lines.append(re.sub(r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]", "?", line))
    return "\n".join(lines)[:2048]


def worker(job):
    require(isinstance(job, dict) and valid_id(job.get("id")) and job.get("kind") == "command")
    args = job.get("args")
    require(isinstance(args, dict) and set(args) == {"command"})
    command = args["command"]
    require(isinstance(command, str) and command.strip() and len(command) <= 8192 and "\0" not in command)
    env = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C.UTF-8", "HOME": "/root"}
    result = subprocess.run(["/bin/bash", "--noprofile", "--norc", "-s"],
                            input=command.encode(), env=env, cwd="/")
    sys.exit(result.returncode)


# Only an SSH administrator starts this transient unit. The web service has no
# unit-control permissions. The broker authenticates each local request again.


def event(status, **fields):
    with (AUDIT/"sessions.jsonl").open("a") as log:
        log.write(json.dumps(dict(time=now(), event=status, **fields))+"\n")
        log.flush()
        os.fsync(log.fileno())


def seconds():
    return time.clock_gettime(time.CLOCK_BOOTTIME)


class Session:
    def __init__(self, pid):
        self.pid = pid
        self.owner = str(uuid.uuid4())
        self.start = seconds()
        self.attempts = 5
        self.login = self.ticket = self.token = self.client = None
        self.jobs = {}
        event("start", owner=self.owner)

    def handle(self, request, uid, pid):
        action = request["action"]
        age = seconds()-self.start
        require(0 <= age < 900)
        if action == "login":
            require(uid == 0 and self.login is None and age < 20)
            key = secrets.token_urlsafe(32)
            self.login = sha(key.encode())
            return dict(key=key)
        require(uid == pwd.getpwnam("twig-mcp").pw_uid and pid == self.pid)
        client = request["client"]
        require(valid_id(client))
        if action == "consent":
            require(self.login and self.attempts > 0 and age < 120 and self.client is None)
            self.attempts -= 1
            if not secrets.compare_digest(self.login, sha(request["key"].encode())):
                event("denied", owner=self.owner)
                raise ValueError()
            self.client = client
            self.login = None
            ticket = secrets.token_urlsafe(32)
            self.ticket = sha(ticket.encode())
            self.ticket_until = seconds()+90
            event("consent", owner=self.owner, client=client)
            return dict(ticket=ticket)
        require(self.client == client)
        if action == "exchange":
            require(self.ticket and seconds() < self.ticket_until and
                    secrets.compare_digest(self.ticket, sha(request["ticket"].encode())))
            self.ticket = None
            token = secrets.token_urlsafe(32)
            self.token = sha(token.encode())
            event("authorized", owner=self.owner, client=client)
            return dict(token=token, remaining=int(900-age))
        require(self.token and secrets.compare_digest(self.token, sha(request["token"].encode())))
        if action == "check":
            return {}
        if action == "list":
            return dict(remaining=int(900-age), jobs=[dict(id=k, kind=v.kind, status=v.status)
                                                       for k,v in self.jobs.items()])
        ident = request["id"]
        require(valid_id(ident))
        if action == "run":
            require(len(self.jobs)<64 and ident not in self.jobs)
            require(sum(j.status=="running" for j in self.jobs.values()) < 3)
            job = Job(self, ident, request["kind"], request["args"])
            self.jobs[ident] = job
            job.start()
            job.join(.45)
        else:
            job = self.jobs[ident]
            if action == "cancel" and job.status=="running":
                event("cancel_requested", owner=self.owner, id=ident)
                job.cancel.set()
            else:
                require(action in ("status", "cancel"))
        return dict(id=ident, status=job.status, **job.result)


class Job(threading.Thread):
    def __init__(self, session, ident, kind, args):
        super().__init__(daemon=True)
        require(kind == "command" and isinstance(args, dict) and set(args) == {"command"})
        require(isinstance(args["command"], str) and args["command"].strip() and
                0 < len(args["command"]) <= 8192 and "\0" not in args["command"])
        self.command = args["command"]
        self.identifier = ident
        self.kind = kind
        self.status = "running"
        self.result = {}
        self.cancel = threading.Event()
        self.deadline = min(session.start+900, seconds()+60)
        self.raw = json.dumps(dict(id=ident,kind=kind,args=args), ensure_ascii=False).encode()
        require(len(self.raw)<=14000)
        self.audit = AUDIT/ident
        # Global no-replace receipt prevents replay even after an executor restart.
        with self.audit.open("x") as log:
            log.write(json.dumps(dict(id=ident,owner=session.owner,client=session.client,
                                      kind=kind,time=now(),digest=sha(self.raw)))+"\n")
            log.flush()
            os.fsync(log.fileno())

    def run(self):
        status = "failed"
        result = {}
        try:
            status, result = self.execute()
        except Exception:
            status = "unknown"
        finally:
            self.raw = self.command = None
            with self.audit.open("a") as log:
                log.write(json.dumps(dict(time=now(),status=status))+"\n")
            self.result = result
            self.status = status

    def execute(self):
        unit = "twig-job-"+self.identifier+".service"
        command = ["/usr/bin/systemd-run","--unit="+unit,"--quiet","--collect","--wait",
                   "--pipe","--service-type=exec","-p","RuntimeMaxSec=60",
                   "-p","TimeoutStopSec=2","-p","KillMode=control-group",
                   "-p","BindsTo=twig-server-admin.service","-p","After=twig-server-admin.service",
                   "-p","LimitCORE=0","-p","UMask=0077","-p","TasksMax=128",
                   "-p","MemoryMax=256M","/usr/bin/python3","-I",
                   str(Path(__file__).resolve()),"worker"]
        # Pass the payload on stdin, not in process arguments, unit metadata or logs.
        data = bytearray()
        with tempfile.TemporaryFile() as stream:
            stream.write(self.raw)
            stream.seek(0)
            require(not self.cancel.is_set() and seconds() < self.deadline)
            process = subprocess.Popen(command,stdin=stream,stdout=subprocess.PIPE,
                                       stderr=subprocess.STDOUT)
            try:
                with selectors.DefaultSelector() as sel:
                    sel.register(process.stdout,selectors.EVENT_READ)
                    while True:
                        if seconds() >= self.deadline:
                            return "timeout", {}
                        if self.cancel.is_set():
                            return "cancelled", {}
                        if sel.select(.15):
                            part = os.read(process.stdout.fileno(),4096)
                            if not part:
                                break
                            data.extend(part)
                            if len(data)>16384:
                                return "output_limit", {}
                code = process.wait(timeout=3)
                result = dict(exitCode=code, output=redact(bytes(data)))
                return ("success" if code==0 else "failed"), result
            finally:
                if process.poll() is None:
                    subprocess.run(["/usr/bin/systemctl","stop",unit],
                                   stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=6)
                    process.kill()
                    process.wait()


def serve(pid):
    session = Session(pid)
    with socket.socket(socket.AF_UNIX) as server:
        server.bind(SOCKET)
        os.chmod(SOCKET,0o660)
        server.listen(8)
        server.settimeout(1)
        while seconds()-session.start < 900:
            if session.client is None and seconds()-session.start >= 120:
                break
            try:
                connection,_ = server.accept()
            except TimeoutError:
                continue
            with connection:
                connection.settimeout(2)
                try:
                    pid,uid,_ = struct.unpack("3i",connection.getsockopt(
                        socket.SOL_SOCKET,socket.SO_PEERCRED,12))
                    with connection.makefile("rb") as stream:
                        payload = json.loads(stream.readline(65536))
                    response = dict(ok=True, **session.handle(payload,uid,pid))
                except Exception:
                    response = dict(ok=False)
                try:
                    connection.sendall(json.dumps(response).encode()+b"\n")
                except OSError:
                    pass
    event("expired", owner=session.owner)


def login():
    require(sys.stdout.isatty() and sys.stdin.isatty())
    for _ in range(50):
        with socket.socket(socket.AF_UNIX) as sock:
            sock.settimeout(3)
            try:
                sock.connect(SOCKET)
            except (FileNotFoundError, ConnectionRefusedError):
                time.sleep(.1)
                continue
            require(struct.unpack("3i",sock.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]==0)
            sock.sendall(b'{"action":"login"}\n')
            reply=json.loads(sock.makefile("rb").readline(512))
            print("管理员登录口令，2 分钟内使用。授权后可直接运行 root 命令。请勿发送到聊天。")
            print(reply["key"])
            return
    raise TimeoutError()


if __name__ == "__main__":
    os.umask(0o077)
    try:
        require(os.geteuid()==0)
        if sys.argv[1:]==["worker"]:
            worker(json.load(sys.stdin))
        elif sys.argv[1:]==["login"]:
            login()
        elif sys.argv[1]=="serve":
            serve(int(sys.argv[2]))
        else:
            raise ValueError()
    except Exception:
        sys.exit("Rejected or incomplete. Check the local audit before retrying.")
