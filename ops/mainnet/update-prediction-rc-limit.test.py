"""Test the operator helper with fake Docker/HTTP, never real services or credentials."""
import json, os, subprocess, tempfile, unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name('update-prediction-rc-limit.sh')
FAKE = r'''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
name=Path(sys.argv[0]).name; args=sys.argv[1:]; root=Path(os.environ['OSP_TEST_ROOT'])
mode=os.environ['OSP_TEST_MODE']
with (root/'calls').open('a') as f: f.write(json.dumps([name,*args])+'\n')
def done(text='', code=0):
 if text: print(text)
 sys.exit(code)
if name=='sleep': done()
if name=='curl':
 changed=(root/'changed').exists()
 if changed and mode=='health_fail': done(code=22)
 done(json.dumps({'ok':True,'network':'mainnet','policy':{'maxRcPerOp':'1000000000' if changed or mode=='already' else '200000000'}}))
if name!='docker': done(code=99)
if args[0]=='inspect':
 fmt=args[args.index('--format')+1]
 if '.Env' in fmt: done('Do not inspect secrets',98)
 if 'working_dir' in fmt: done(str(root))
 if 'config_files' in fmt: done(str(root/'base.yml')+','+str(root/'prior.yml'))
 if 'project"' in fmt: done('osp-mainnet')
 if fmt=='{{.Image}}': done('sha256:current')
 done(code=97)
if args[:2]==['image','inspect']: done(code=1 if mode=='image_missing' else 0)
if args[:2]==['image','tag']: done()
if args[0]=='compose':
 if 'config' in args: done()
 if 'up' in args:
  rollback=any(a.endswith('rollback.compose.yml') for a in args)
  if mode=='start_fail' and not rollback: done(code=38)
  if not rollback: (root/'changed').touch()
  done()
done('Unexpected call',96)
'''

class SponsorLimitTest(unittest.TestCase):
    def run_helper(self, mode='normal'):
        temporary=tempfile.TemporaryDirectory(); self.addCleanup(temporary.cleanup)
        root=Path(temporary.name); (root/'run/lock').mkdir(parents=True)
        for file in ['base.yml','prior.yml']: (root/file).write_text('services: {}\n')
        script=SCRIPT.read_text().replace('(( EUID == 0 ))', 'true', 1)
        for path in ['/run/lock','/var/backups/osp']: script=script.replace(path,str(root)+path)
        (root/'run.sh').write_text(script)
        binary=root/'bin'; binary.mkdir()
        for name in ['docker','curl','sleep']:
            file=binary/name; file.write_text(FAKE); file.chmod(0o755)
        env={**os.environ,'PATH':str(binary)+':'+os.environ['PATH'],'OSP_TEST_ROOT':str(root),'OSP_TEST_MODE':mode}
        result=subprocess.run(['bash',str(root/'run.sh')],env=env,text=True,capture_output=True,timeout=20)
        calls=[json.loads(line) for line in (root/'calls').read_text().splitlines()]
        return root,result,calls
    def test_preserves_overrides_and_only_recreates_sponsor(self):
        root,result,calls=self.run_helper()
        self.assertEqual(result.returncode,0,result.stderr)
        changes=[c for c in calls if c[:2]==['docker','compose'] and 'up' in c]
        self.assertEqual(len(changes),1)
        self.assertEqual(changes[0][-1],'sponsor')
        for part in ['--no-build','--no-deps','--force-recreate',str(root/'prior.yml')]: self.assertIn(part,changes[0])
        overrides=list((root/'var/backups/osp').glob('*/increased-limit.compose.yml'))
        self.assertEqual(len(overrides),1)
        self.assertIn("OSP_SPONSOR_MAX_RC_PER_OP: '1000000000'",overrides[0].read_text())
        self.assertNotIn('WIF',overrides[0].read_text())
    def test_rolls_back_start_or_health_failure(self):
        for mode in ['start_fail','health_fail']:
            with self.subTest(mode=mode):
                root,result,calls=self.run_helper(mode)
                self.assertNotEqual(result.returncode,0)
                changes=[c for c in calls if c[:2]==['docker','compose'] and 'up' in c]
                self.assertEqual(len(changes),2)
                self.assertTrue(any(a.endswith('rollback.compose.yml') for a in changes[-1]))
                self.assertIn("'200000000'",next((root/'var/backups/osp').glob('*/rollback.compose.yml')).read_text())
    def test_no_change_if_already_updated_or_image_unavailable(self):
        for mode in ['already','image_missing']:
            with self.subTest(mode=mode):
                _,result,calls=self.run_helper(mode)
                self.assertEqual(result.returncode==0,mode=='already')
                self.assertFalse(any(c[:2]==['docker','compose'] and 'up' in c for c in calls))

if __name__=='__main__': unittest.main()
