#!/usr/bin/env python3
"""Run the real updater in a filesystem namespace with a simulated Docker engine.

The database helper has separate tests on real read-only mounts. These cases
verify service ordering, configuration retention and rollback at each boundary.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

repo = Path(__file__).resolve().parent.parent
assert shutil.which('bwrap'), 'Bubblewrap is required for isolated updater tests'
engine = r'''#!/usr/bin/env python3
import json,os,pathlib,sys
a=sys.argv[1:];root=pathlib.Path(os.environ['OSP_TEST_ROOT'])
statefile=root/'state.json';s=json.loads(statefile.read_text())
with (root/'calls.jsonl').open('a') as f:f.write(json.dumps(a)+'\n')
def save():statefile.write_text(json.dumps(s))
def fail():sys.exit(1)
if a[0]=='info':print(root/'disk')
elif a[0]=='ps':
 service='sponsor' if any(x.endswith('service=sponsor') for x in a) else 'indexer'
 if s[service]['running']:print('aaaaaaaaaaaa' if service=='sponsor' else 'bbbbbbbbbbbb')
elif a[0]=='inspect':
 service='sponsor' if a[1]=='aaaaaaaaaaaa' else 'indexer';fmt=a[-1]
 if 'config_files' in fmt:print(root/'compose.yml')
 elif '.Mounts' in fmt:print('volume:osp-mainnet_mainnet-'+service)
 else:print('sha256:old-'+service)
elif a[:2]==['image','inspect'] or a[:2]==['image','tag']:pass
elif a[0]=='build':raise RuntimeError('The backup repair must reuse the validated image')
elif a[0]=='run':
 if 'scripts/verify-media-collections-build.mjs' in a:
  if s['mode']=='runtime_failure':fail()
 elif '/osp-sqlite-backup.mjs' in a:
  i=a.index('/osp-sqlite-backup.mjs');phase,service=a[i+1:i+3]
  if (s['mode']=='preflight_failure' and phase=='preflight') or (s['mode']=='snapshot_failure' and phase=='snapshot'):fail()
 elif any('schema_version' in x for x in a):print(s['schema'])
 else:raise RuntimeError('Unexpected container: '+repr(a))
elif a[0]=='compose':
 if 'config' in a:pass
 elif 'stop' in a:
  for service in ['sponsor','indexer']:s[service]['running']=False
  save()
 elif 'up' in a:
  override=[a[i+1] for i,x in enumerate(a) if x=='-f'][-1]
  version='old' if override.endswith('rollback.compose.yml') else 'new'
  for service in [x for x in a if x in ['sponsor','indexer']]:
   s[service]={'running':True,'version':version}
   if service=='indexer' and version=='new':s['schema']=11
  save()
 else:raise RuntimeError('Unexpected Compose action: '+repr(a))
else:raise RuntimeError('Unexpected Docker action: '+repr(a))
'''
curl = r'''#!/usr/bin/env python3
import json,os,pathlib,sys
s=json.loads((pathlib.Path(os.environ['OSP_TEST_ROOT'])/'state.json').read_text())
if s['mode']=='health_timeout':sys.exit(1)
print(json.dumps({'publicationJobs':1,'multipart':{'durable':1}} if any('8790' in x for x in sys.argv) else {'mediaCollectionVersion':1}))
'''

with tempfile.TemporaryDirectory(prefix='osp-updater-recovery-') as temporary:
    for mode in ['runtime_failure', 'preflight_failure', 'snapshot_failure', 'success', 'health_timeout']:
        root = Path(temporary) / mode; root.mkdir()
        for folder in ['etc/osp', 'var/backups', 'run/lock', 'disk', 'bin', 'release/media-contract-artifacts']:
            (root / folder).mkdir(parents=True)
        for service in ['sponsor', 'indexer']:
            (root / 'etc/osp' / f'mainnet-{service}.env').write_text(f'KEEP_VALUE={service}\nOSP_DAILY_MANA_BUDGET=25\n')
        original = (root / 'etc/osp/mainnet-sponsor.env').read_bytes()
        for extension in ['wasm', 'abi']:
            (root / 'release/media-contract-artifacts' / f'publications.{extension}').write_text('fixture')
        (root / 'compose.yml').write_text('services: {}\n')
        (root / 'state.json').write_text(json.dumps({'mode': mode, 'schema': 10, 'sponsor': {'running': True, 'version': 'old'}, 'indexer': {'running': True, 'version': 'old'}}))
        for name, content in [('docker', engine), ('curl', curl), ('df', '#!/bin/sh\nprintf "Avail\\n20000000000\\n"\n'), ('sleep', '#!/bin/sh\nexit 0\n')]:
            command = root / 'bin' / name; command.write_text(content); command.chmod(0o755)
        command = ['bwrap', '--unshare-user', '--uid', '0', '--gid', '0', '--ro-bind', '/', '/',
                   '--dev', '/dev',
                   '--bind', str(root), str(root), '--bind', str(root / 'etc'), '/etc',
                   '--bind', str(root / 'var'), '/var', '--bind', str(root / 'run'), '/run',
                   '--', '/bin/bash', str(repo / 'ops/mainnet/update-media-collections.sh'),
                   '--release-dir', str(root / 'release'), '--reuse-image']
        result = subprocess.run(command, env={**os.environ, 'OSP_TEST_ROOT': str(root), 'PATH': str(root / 'bin') + os.pathsep + os.environ['PATH']}, text=True, capture_output=True)
        state = json.loads((root / 'state.json').read_text())
        assert (root / 'calls.jsonl').exists(), result.stdout + result.stderr
        calls = [json.loads(line) for line in (root / 'calls.jsonl').read_text().splitlines()]
        assert all(call[0] != 'build' for call in calls), 'The repair unexpectedly rebuilt an image'
        assert state['sponsor']['running'] and state['indexer']['running'], result.stdout + result.stderr
        if mode == 'success':
            assert result.returncode == 0, result.stdout + result.stderr
            assert state['sponsor']['version'] == state['indexer']['version'] == 'new'
            config = (root / 'etc/osp/mainnet-sponsor.env').read_text()
            assert 'KEEP_VALUE=sponsor' in config and 'OSP_DAILY_MANA_BUDGET=25' in config
            assert 'OSP_MEDIA_MAX_UPLOAD_BYTES=4000007652' in config
        else:
            assert result.returncode != 0, mode
            assert state['sponsor']['version'] == 'old', result.stdout + result.stderr
            assert state['indexer']['version'] == ('new' if mode == 'health_timeout' else 'old'), result.stdout + result.stderr
            assert (root / 'etc/osp/mainnet-sponsor.env').read_bytes() == original
        if mode in ['runtime_failure', 'preflight_failure']:
            assert not any('stop' in call or 'up' in call for call in calls), 'A failed preflight interrupted a running service'
        if mode == 'snapshot_failure':
            assert 'Sponsor restored' in result.stdout, result.stdout + result.stderr
        if mode == 'health_timeout':
            assert state['schema'] == 11 and 'Sponsor restored' in result.stdout
        print(f'PASS: {mode}, service state and configuration preserved, no image rebuild')
