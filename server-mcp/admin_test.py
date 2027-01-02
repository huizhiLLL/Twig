"""Linux-only tests. No real units, credentials, sockets or production directories."""
import importlib.util
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main, mock
from uuid import uuid4

spec = importlib.util.spec_from_file_location("executor", Path(__file__).with_name("admin.py"))
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)


class Tests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        a.AUDIT = self.base

    @mock.patch.object(a.pwd, "getpwnam", return_value=mock.Mock(pw_uid=987))
    def test_grant(self, _):
        s = a.Session(42)
        login = dict(action="login")
        with self.assertRaises(ValueError):
            s.handle(login, 987, 42)
        key = s.handle(login, 0, 1)["key"]
        client = str(uuid4())
        consent = dict(action="consent", key=key, client=client)
        with self.assertRaises(ValueError):
            s.handle(consent, 987, 43)
        ticket = s.handle(consent, 987, 42)["ticket"]
        with self.assertRaises(ValueError):
            s.handle(consent, 987, 42)
        exchange = dict(action="exchange", ticket=ticket, client=client)
        token = s.handle(exchange, 987, 42)["token"]
        with self.assertRaises(ValueError):
            s.handle(exchange, 987, 42)
        call = dict(action="list", token=token, client=client)
        for changes in [dict(client=str(uuid4())), dict(token=key),dict(token=ticket)]:
            with self.assertRaises(ValueError):
                s.handle(call | changes,987,42)
        self.assertEqual(s.handle(call,987,42)["jobs"], [])
        job=call|dict(action="run",kind="command",id=str(uuid4()),args=dict(command="id -u"))
        for old in ("service","container","file","edit","restore","release","logs","diagnostic"):
            with self.assertRaises(ValueError):
                s.handle(job|dict(id=str(uuid4()),kind=old,args={}),987,42)
        for args in ({}, {"command":""}, {"command":"x","extra":1}, {"command":"x\x00y"}):
            with self.assertRaises(ValueError):
                s.handle(job|dict(id=str(uuid4()),args=args),987,42)
        with mock.patch.object(a.Job,"execute",return_value=("success",{})) as execute:
            self.assertEqual(s.handle(job,987,42)["status"],"success")
            with self.assertRaises(ValueError):
                s.handle(job,987,42)
            s.jobs.clear()
            with self.assertRaises(FileExistsError):
                s.handle(job,987,42)
            self.assertEqual(execute.call_count,1)
        s.start-=901
        with self.assertRaises(ValueError):
            s.handle(call,987,42)
        audit="".join(p.read_text() for p in self.base.iterdir())
        for value in [key,ticket,token,"id -u"]:
            self.assertNotIn(value,audit)

    def test_worker_command_only(self):
        ident=str(uuid4())
        for job in ({"id":ident,"kind":"service","args":{"name":"ssh","action":"status"}},
                    {"id":ident,"kind":"command","args":{"command":""}},
                    {"id":ident,"kind":"command","args":{"command":"id -u","extra":1}}):
            with self.assertRaises(ValueError):
                a.worker(job)
        result=mock.Mock(returncode=0)
        with mock.patch.object(a.subprocess,"run",return_value=result) as run:
            with self.assertRaises(SystemExit) as stop:
                a.worker({"id":ident,"kind":"command","args":{"command":"id -u"}})
            self.assertEqual(stop.exception.code,0)
            self.assertEqual(run.call_args.args[0],["/bin/bash","--noprofile","--norc","-s"])
            self.assertEqual(run.call_args.kwargs["input"],b"id -u")

    def test_filter(self):
        data=a.redact(b"Authorization: Bearer private\npassword=secret\n"+b"x " * 5000)
        self.assertLessEqual(len(data),2048)
        self.assertNotIn("secret",data)
        self.assertNotIn("private",data)


if __name__=="__main__":
    main()
