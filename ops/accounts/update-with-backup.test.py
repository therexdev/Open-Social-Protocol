#!/usr/bin/env python3
"""Mocked deployment checks: no Docker, real nginx, wallet data, or network."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("update-with-backup.sh")
CONTAINER = "a" * 12
FAKE = r'''#!/usr/bin/env python3
import json, os, pathlib, sys
name=pathlib.Path(sys.argv[0]).name; args=sys.argv[1:]
scenario=os.environ['OSP_TEST_SCENARIO']
state=pathlib.Path(os.environ['OSP_TEST_STATE'])
with open(os.environ['OSP_TEST_LOG'],'a') as f: f.write(json.dumps([name,*args])+'\n')
def finish(code=0,value=''):
    if value: print(value)
    sys.exit(code)
if name=='sleep': finish()
if name=='curl':
    if scenario in ('health_failure','invalid_config_health') and not state.exists():
        finish(22 if scenario=='health_failure' else 0,'{}')
    finish(0,json.dumps({'enabled':True,'xEnabled':True} if args[-1].endswith('/config') else {'ok':True,'service':'osp-accounts'}))
if name!='docker': finish(99)
if args[0]=='ps':
    finish(0,'' if scenario=='missing_container' else 'a'*12+'\n'+'b'*12 if scenario=='duplicate_container' else 'a'*12)
if args[0]=='inspect':
    fmt=args[-1]
    if fmt=='{{.Name}}': finish(0,'/wrong' if scenario=='name_mismatch' else '/osp-accounts-accounts-1')
    if '.Mounts' in fmt: finish(0,'bind:' if scenario=='mount_mismatch' else 'volume:osp-accounts_accounts-data')
    if fmt=='{{.Image}}': finish(0,'sha256:actual-running-image')
    finish(98)
if args[:2]==['image','inspect']: finish(1 if scenario=='missing_image' else 0)
if args[:2]==['image','tag']: finish()
if args[0]=='run': finish(30 if scenario=='smoke_failure' else 0)
if args[0]=='stop': finish(31 if scenario=='stop_failure' else 0)
if args[0]=='cp':
    if scenario=='copy_failure': finish(32)
    dest=pathlib.Path(args[-1]); dest.mkdir(); (dest/'keys').mkdir()
    for item in ('accounts.sqlite','accounts.sqlite-wal','accounts.sqlite-shm','master-check','revocations.jsonl','keys/vault.key'):
        (dest/item).write_text('private fixture')
    finish()
if args[0]=='compose':
    if 'config' in args:
        finish(0,json.dumps({'name':'osp-accounts','services':{'accounts':{'image':'osp-accounts:local','environment':{'TEST_SECRET':'NEVER_ECHO_SECRET'},'volumes':[{'type':'volume','source':'accounts-data','target':'/app/data'}],'ports':[{'published':'8791','target':8791,'host_ip':'127.0.0.1'}]}},'volumes':{'accounts-data':{'name':'wrong' if scenario=='config_mismatch' else 'osp-accounts_accounts-data'}}}))
    if 'build' in args: finish(33 if scenario=='build_failure' else 0)
    if 'logs' in args: finish(0,'private diagnostic log')
    if 'up' in args:
        rollback=any(a.endswith('rollback.compose.yml') for a in args)
        if rollback: state.touch()
        if scenario=='rollback_failure': finish(35 if rollback else 34)
        if scenario=='start_failure' and not rollback: finish(34)
        finish()
finish(97,'Unexpected fake command: '+repr(args))
'''


class AccountsUpdateTest(unittest.TestCase):
    def run_helper(self, scenario="normal"):
        temporary = tempfile.TemporaryDirectory(prefix="osp-accounts-test-")
        self.addCleanup(temporary.cleanup); root=Path(temporary.name)
        source=root/"source"; ops=source/"ops/accounts"; ops.mkdir(parents=True)
        (source/"apps/accounts/src").mkdir(parents=True)
        (source/"apps/accounts/src/server.mjs").write_text("// fixture")
        shutil.copyfile(SCRIPT.with_name("compose.yml"),ops/"compose.yml")
        etc=root/"etc/osp"; etc.mkdir(parents=True)
        (etc/"accounts.env").write_text("TEST_SECRET=NEVER_ECHO_SECRET\n")
        (root/"run/lock").mkdir(parents=True)
        script=ops/"update-with-backup.sh"
        content=SCRIPT.read_text().replace("if (( EUID != 0 )); then","if false; then",1)
        for path in ("/etc/osp","/var/backups/osp","/run/lock"):
            content=content.replace(path,str(root)+path)
        script.write_text(content)
        binaries=root/"bin"; binaries.mkdir()
        for name in ("docker","curl","sleep"):
            binary=binaries/name; binary.write_text(FAKE); binary.chmod(0o755)
        log=root/"calls.jsonl"; env=os.environ.copy()
        env.update(PATH=f"{binaries}:{env['PATH']}",OSP_TEST_LOG=str(log),OSP_TEST_SCENARIO=scenario,OSP_TEST_STATE=str(root/"rolled-back"))
        result=subprocess.run(["bash",str(script)],capture_output=True,text=True,env=env,timeout=20)
        calls=[json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
        self.assertNotIn("NEVER_ECHO_SECRET",result.stdout+result.stderr)
        self.assertEqual((etc/"accounts.env").read_text(),"TEST_SECRET=NEVER_ECHO_SECRET\n")
        self.assertFalse(any("osp-mainnet" in arg or "sponsor" in arg or "indexer" in arg for call in calls for arg in call))
        self.assertFalse(any(call[:2]==["docker","commit"] or call[:2]==["docker","start"] or "down" in call for call in calls))
        self.assertTrue(all(call[call.index("-p")+1]=="osp-accounts" for call in calls if call[:2]==["docker","compose"]))
        return result,calls,root

    def test_normal_update_preserves_image_before_build_then_copies_complete_stopped_data(self):
        result,calls,root=self.run_helper()
        self.assertEqual(result.returncode,0,result.stderr)
        at=lambda predicate: next(i for i,c in enumerate(calls) if predicate(c))
        tag=at(lambda c:c[:3]==["docker","image","tag"])
        build=at(lambda c:"build" in c)
        stop=at(lambda c:c[:2]==["docker","stop"])
        copy=at(lambda c:c[:2]==["docker","cp"])
        start=at(lambda c:"up" in c)
        self.assertLess(tag,build); self.assertLess(build,stop); self.assertLess(stop,copy); self.assertLess(copy,start)
        self.assertEqual(calls[tag][3],"sha256:actual-running-image")
        self.assertEqual(calls[copy][2],CONTAINER+":/app/data")
        backup,=list((root/"var/backups/osp").iterdir())
        self.assertEqual(backup.stat().st_mode&0o777,0o700)
        self.assertEqual((backup/"accounts.env").stat().st_mode&0o777,0o600)
        for item in ("accounts.sqlite-wal","master-check","revocations.jsonl","keys/vault.key"):
            self.assertTrue((backup/"data"/item).exists())
        rollback=(backup/"rollback.compose.yml").read_text()
        self.assertIn("external: true",rollback); self.assertIn("name: osp-accounts_accounts-data",rollback)
        self.assertIn("osp-accounts-recovery:",rollback)
        self.assertIn(str(root/"etc/osp/accounts.env"),rollback)
        self.assertNotIn(str(backup/"accounts.env"),rollback)
        self.assertNotIn(str(backup/"data"),rollback)
        subprocess.run(["bash","-n",str(backup/"rollback.sh")],check=True)
        self.assertIn("Accounts update completed",result.stdout)

    def test_preflight_failure_never_builds_stops_or_modifies_docker(self):
        for scenario in ("missing_container","duplicate_container","name_mismatch","mount_mismatch","missing_image","config_mismatch"):
            with self.subTest(scenario=scenario):
                result,calls,root=self.run_helper(scenario)
                self.assertNotEqual(result.returncode,0)
                self.assertFalse(any(c[:2] in (["docker","stop"],["docker","cp"],["docker","run"]) or "build" in c or "up" in c or c[:3]==["docker","image","tag"] for c in calls))
                self.assertFalse((root/"var/backups/osp").exists())

    def test_build_or_smoke_failure_leaves_current_container_running(self):
        for scenario in ("build_failure","smoke_failure"):
            with self.subTest(scenario=scenario):
                result,calls,_=self.run_helper(scenario)
                self.assertNotEqual(result.returncode,0)
                self.assertIn("not stopped or replaced",result.stderr)
                self.assertFalse(any(c[:2]==["docker","stop"] or "up" in c for c in calls))

    def test_failure_after_stop_rolls_back_only_code_on_latest_live_data(self):
        for scenario in ("stop_failure","copy_failure","start_failure","health_failure","invalid_config_health"):
            with self.subTest(scenario=scenario):
                result,calls,_=self.run_helper(scenario)
                self.assertNotEqual(result.returncode,0)
                rollbacks=[c for c in calls if "up" in c and any(a.endswith("rollback.compose.yml") for a in c)]
                self.assertEqual(len(rollbacks),1)
                self.assertIn("--no-build",rollbacks[0]); self.assertIn("--force-recreate",rollbacks[0])
                self.assertEqual(rollbacks[0][-1],"accounts")
                copies=[c for c in calls if c[:2]==["docker","cp"]]
                self.assertTrue(all(c[2].endswith(":/app/data") for c in copies))
                self.assertIn("previous accounts application is running and healthy",result.stderr)
                self.assertNotIn("Accounts update completed",result.stdout)

    def test_failed_rollback_reports_manual_recovery(self):
        result,_,_=self.run_helper("rollback_failure")
        self.assertNotEqual(result.returncode,0)
        self.assertIn("Automatic recovery did not pass health checks",result.stderr)
        self.assertIn("rollback.sh",result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
