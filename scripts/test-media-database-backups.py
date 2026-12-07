#!/usr/bin/env python3
"""Exercise the real backup helper against read-only filesystem mounts (no Docker).

Usage: python3 scripts/test-media-database-backups.py [NODE_EXECUTABLE]
Requires bubblewrap, as used by the deployment verification environment.
"""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

repo = Path(__file__).resolve().parent.parent
node = str(Path(sys.argv[1]).resolve()) if len(sys.argv) > 1 else shutil.which('node')
assert node and shutil.which('bwrap'), 'Node and bubblewrap are required for the read-only mount regression'
helper = repo / 'ops/mainnet/snapshot-service-databases.mjs'


def javascript(code, *args):
    return subprocess.run([node, '--experimental-sqlite', '--input-type=module', '-e', code, *map(str, args)], text=True, capture_output=True)


def mount_command(source, backup, mode='snapshot', writable=True, service='sponsor'):
    command = ['bwrap', '--ro-bind', '/', '/']
    if writable:
        command += ['--bind', str(backup), str(backup)]
    return subprocess.run(command + ['--', node, '--experimental-sqlite', str(helper), mode, service, str(source), str(backup)], text=True, capture_output=True)


def state(folder):
    return {str(file.relative_to(folder)): (hashlib.sha256(file.read_bytes()).hexdigest(), file.stat().st_mtime_ns)
            for file in folder.rglob('*') if file.is_file()}


def fixture(file, mode='clean'):
    code = '''import {DatabaseSync} from "node:sqlite";
const db=new DatabaseSync(process.argv[1]);
db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=0; CREATE TABLE items(value TEXT); INSERT INTO items VALUES ('saved'); PRAGMA wal_checkpoint(TRUNCATE)");
'''
    if mode == 'wal':
        code += '''db.exec("INSERT INTO items VALUES ('committed-in-wal')"); process.kill(process.pid,"SIGKILL");'''
    elif mode == 'journal':
        code += '''db.exec("PRAGMA journal_mode=DELETE; PRAGMA cache_size=2; BEGIN IMMEDIATE");
const insert=db.prepare("INSERT INTO items VALUES (?)");for(let i=0;i<64;i++)insert.run("uncommitted"+"x".repeat(8192));
process.kill(process.pid,"SIGKILL");'''
    else:
        code += 'db.close();'
    result = javascript(code, file)
    assert result.returncode == (0 if mode == 'clean' else -9), result.stderr


def rows(file):
    result = javascript('import{DatabaseSync}from"node:sqlite";const d=new DatabaseSync(process.argv[1],{readOnly:true});console.log(JSON.stringify(d.prepare("SELECT value FROM items").all().map(r=>r.value)));d.close();', file)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


with tempfile.TemporaryDirectory(prefix='osp-sqlite-backup-regression-') as temporary:
    root = Path(temporary)
    for mode in ['clean', 'wal', 'journal']:
        source = root / mode / 'source'; source.mkdir(parents=True)
        backup = root / mode / 'backup'; backup.mkdir()
        database = source / 'sponsor-mainnet.sqlite'
        fixture(database, mode)
        if mode == 'wal':
            assert Path(str(database) + '-wal').stat().st_size > 0
        if mode == 'journal':
            assert Path(str(database) + '-journal').stat().st_size > 0
        original = state(source)
        result = mount_command(source, backup, mode='preflight')
        assert result.returncode == 0, result.stderr
        result = mount_command(source, backup)
        assert result.returncode == 0, result.stdout + result.stderr
        assert state(source) == original, 'A backup changed original database/journal bytes'
        snapshot = backup / 'sponsor-sponsor-mainnet.sqlite'
        expected = ['saved', 'committed-in-wal'] if mode == 'wal' else ['saved']
        assert rows(snapshot) == expected, 'Committed WAL data was lost or an unfinished transaction was kept'
        assert list(backup.iterdir()) == [snapshot], 'The backup is not standalone'
        assert snapshot.stat().st_mode & 0o077 == 0, 'The backup must remain private'
        print(f'PASS: read-only {mode} database, committed rows, standalone private backup, unchanged originals')

    source = root / 'multiple' / 'source'; source.mkdir(parents=True)
    backup = root / 'multiple' / 'backup'; backup.mkdir()
    for name in ['sponsor-mainnet.sqlite', 'sponsor-mainnet.sqlite.media', 'sponsor-mainnet.sqlite.mana']:
        fixture(source / name)
    (source / 'media-staging').mkdir()
    (source / 'media-staging' / 'video.part').write_bytes(b'not a database')
    original = state(source)
    result = mount_command(source, backup)
    assert result.returncode == 0, result.stderr
    assert len(list(backup.iterdir())) == 3
    assert state(source) == original
    saved = state(backup)
    result = mount_command(source, backup)
    assert result.returncode != 0 and 'Preserve the existing backup' in result.stderr
    assert state(backup) == saved, 'A retry overwrote existing snapshots'
    print('PASS: all sponsor databases copied, media bytes excluded, existing snapshots preserved')

    backup = root / 'unwritable'; backup.mkdir()
    result = mount_command(source, backup, mode='preflight', writable=False)
    assert result.returncode != 0, 'A read-only destination must fail before downtime'
    assert state(source) == original and not list(backup.iterdir())
    print('PASS: read-only destination fails the preflight without changing originals')

    source = root / 'corrupt' / 'source'; source.mkdir(parents=True)
    backup = root / 'corrupt' / 'backup'; backup.mkdir()
    (source / 'indexer-mainnet.sqlite').write_bytes(b'corrupt database fixture')
    original = state(source)
    result = mount_command(source, backup, service='indexer')
    assert result.returncode != 0
    assert state(source) == original and not list(backup.iterdir())
    print('PASS: corrupt database rejected without a misleading backup or source changes')
