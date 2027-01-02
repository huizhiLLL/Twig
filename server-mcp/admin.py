import threading
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import selectors
import socket
import stat
import struct
import subprocess
import sys
import tempfile
import time
import uuid

AUDIT = Path("/var/log/twig-server-mcp/audit")
BACKUPS = Path("/var/lib/twig-server-mcp/backups")
SOCKET = "/run/twig-server-admin/control"
LIMIT = 1024 * 1024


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


def trusted_parent(path):
    for parent in path.parents:
        info = parent.stat()
        if info.st_uid != 0 or info.st_mode & 0o022:
            return False
    return True


def file_action(job, backups=BACKUPS):
    args = job["args"]
    path = Path(args["path"])
    require(path.is_absolute() and path.resolve(strict=True) == path)
    require(not any(path.is_relative_to(Path(d)) for d in
                    ("/proc", "/sys", "/dev", "/run", "/root/.ssh", "/etc/twig-server-mcp",
                     "/var/lib/twig-server-mcp", "/opt/twig-server-mcp", "/var/log/twig-server-mcp")))
    require(not re.search(r"(?i)(^|/)(shadow|gshadow|\.env|\.ssh|credentials)|\.(pem|key|p12)$", str(path)))
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        st = os.fstat(f.fileno())
        require(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and st.st_size <= LIMIT)
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        old = f.read(LIMIT+1)
        require(len(old) <= LIMIT)
        if job["kind"] == "file" and args["action"] == "read":
            print(old[:4096].decode("utf8", "replace"))
            print("SHA256", sha(old))
            return
        if job["kind"] != "file":
            require(sha(old) == args["sha256"])
            require(not st.st_mode & 0o7000 and not os.listxattr(f.fileno()))
        backup = backups/job["id"]
        backup.mkdir(mode=0o700)
        (backup/"path").write_text(str(path))
        with (backup/"data").open("xb") as b:
            b.write(old)
            b.flush()
            os.fsync(b)
        print("Backup", job["id"])
        if job["kind"] == "file":
            return
        if job["kind"] == "restore":
            require(valid_id(args["backup"]))
            original = backups/args["backup"]
            require((original/"path").read_text() == str(path))
            content = (original/"data").read_bytes()
        else:
            content = args["content"].encode()
        require(len(content) <= LIMIT)
        # Restrict replacement to trusted parent directories.
        require(trusted_parent(path))
        fd, temp = tempfile.mkstemp(dir=path.parent)
        try:
            with os.fdopen(fd, "wb") as out:
                out.write(content)
                out.flush()
                os.fchown(out.fileno(), st.st_uid, st.st_gid)
                os.fchmod(out.fileno(), stat.S_IMODE(st.st_mode))
                os.fsync(out.fileno())
            current = path.lstat()
            require((current.st_dev, current.st_ino, current.st_ctime_ns) ==
                    (st.st_dev, st.st_ino, st.st_ctime_ns))
            os.replace(temp, path)
        finally:
            Path(temp).unlink(missing_ok=True)
        print("SHA256", sha(content))


def worker(job):
    kind, args = job["kind"], job["args"]
    require(valid_id(job["id"]))
    if kind in ("file", "edit", "restore"):
        return file_action(job)
    env = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C.UTF-8", "HOME": "/root"}
    if kind == "command":
        result = subprocess.run(["/bin/bash", "--noprofile", "--norc", "-s"],
                                input=args["command"].encode(), env=env, cwd="/")
        sys.exit(result.returncode)
    action, name = args.get("action"), args.get("name")
    if kind == "diagnostic":
        argv = {"disk":["df","-h","/"], "memory":["free","-m"], "uptime":["uptime"],
                "failed_units":["systemctl","--failed","--no-pager","--plain"],
                "containers":["docker","ps","-a","--format","{{.Names}} {{.Status}}"]}[action]
    else:
        require(re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,95}", name))
        if kind == "service":
            require(action in ("start","stop","restart","reload","enable","disable","status"))
            argv = ["systemctl",action,name+".service","--no-pager","-n","0"]
        elif kind == "logs":
            require(1 <= args["lines"] <= 50)
            argv = ["journalctl","-q","--no-pager","-u",name+".service","-n",str(args["lines"])]
        elif kind == "release":
            require(action in ("deploy","rollback"))
            argv = ["systemctl","start","twig-"+name+"-"+action+".service"]
        else:
            require(kind == "container" and action in ("start","stop","restart","pause","unpause","status","logs"))
            info = subprocess.check_output(["/usr/bin/docker","container","inspect","--format",
                                            "{{.Name}} {{.Id}} {{.State.Status}}", name], env=env).decode().split()
            require(info[0] == "/"+name and re.fullmatch("[0-9a-f]{64}", info[1]))
            if action == "status":
                print(info[2])
                return
            argv = ["docker","container",action]+(["--tail","40"] if action == "logs" else [])+[info[1]]
    argv[0] = "/usr/bin/"+argv[0]
    os.execve(argv[0], argv, env)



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
        require(kind in ("service","container","file","edit","restore","release",
                         "logs","diagnostic","command"))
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
            self.raw = None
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
                if self.kind in ("file","edit","restore") and code==0:
                    match = re.search(rb"SHA256 ([a-f0-9]{64})\n\Z", data)
                    if match:
                        result["sha256"] = match[1].decode()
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
