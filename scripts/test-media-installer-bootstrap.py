#!/usr/bin/env python3
"""Exercise fresh installation, rerun and dirty-checkout preservation without Docker."""
import ast, hashlib, os, pathlib, shutil, subprocess, sys, tempfile
repo=pathlib.Path(__file__).resolve().parent.parent
package=pathlib.Path(sys.argv[1]).resolve()
base=subprocess.check_output(['git','rev-parse','88a58f8'],cwd=repo,text=True).strip()
module=ast.parse((repo/'scripts/package-media-collections.py').read_text())
assignment=next(node for node in module.body if isinstance(node,ast.Assign) and any(isinstance(target,ast.Name) and target.id=='installer' for target in node.targets))
installer=ast.literal_eval(assignment.value.func.value).replace('BASE_COMMIT',base)
bootstrap=installer.split('bash "$osp_source/ops/mainnet/update-media-collections.sh"')[0]
bootstrap='\n'.join(line for line in bootstrap.splitlines() if not line.startswith('(( EUID == 0 ))'))+'\n'
real_git=shutil.which('git')
with tempfile.TemporaryDirectory(prefix='osp-installer-bootstrap-') as tmp:
 folder=pathlib.Path(tmp)/'release';shutil.copytree(package,folder)
 script=folder/'bootstrap-only.sh';script.write_text(bootstrap)
 binaries=pathlib.Path(tmp)/'bin';binaries.mkdir()
 wrapper=binaries/'git'
 wrapper.write_text('#!/usr/bin/env python3\nimport os,sys\na=sys.argv[1:]\nif a and a[-1]=="https://github.com/therexdev/Open-Social-Protocol.git":a[-1]='+repr(str(repo))+'\nos.execv('+repr(real_git)+',['+repr(real_git)+',*a])\n')
 wrapper.chmod(0o755);env={**os.environ,'PATH':str(binaries)+os.pathsep+os.environ['PATH']}
 first=subprocess.run(['bash',str(script)],env=env,text=True,capture_output=True)
 assert first.returncode==0,first.stdout+first.stderr
 expected=subprocess.check_output([real_git,'rev-parse','HEAD^{tree}'],cwd=repo)
 installed=subprocess.check_output([real_git,'rev-parse','HEAD^{tree}'],cwd=folder/'source')
 assert installed==expected,'Installed source differs from the release commit'
 second=subprocess.run(['bash',str(script)],env=env,text=True,capture_output=True)
 assert second.returncode==0,second.stdout+second.stderr
 readme=folder/'source/README.md';readme.write_text(readme.read_text()+'\nLocal change to preserve.\n')
 third=subprocess.run(['bash',str(script)],env=env,text=True,capture_output=True)
 assert third.returncode!=0,'A modified checkout must not be silently replaced'
 assert readme.read_text().endswith('Local change to preserve.\n')
 print('PASS: fresh install, repeat install, exact source tree and preservation of local changes')
