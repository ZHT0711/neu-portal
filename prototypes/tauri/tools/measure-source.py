"""Measure tracked source size against an explicit Git baseline, without deleting files."""
import argparse
import hashlib
import json
import pathlib
import subprocess

root = pathlib.Path(__file__).resolve().parents[3]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--baseline', required=True, help='Immutable baseline commit')
parser.add_argument('--output', type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[1] / 'outputs/source-metrics.json')
args = parser.parse_args()


def git(*command):
    return subprocess.check_output(['git', '-C', str(root), *command])


extensions = {'.dart', '.rs', '.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs', '.kt', '.kts', '.java', '.swift', '.py', '.css', '.html', '.ps1', '.cpp', '.cc', '.cxx', '.hpp', '.h', '.c', '.m', '.mm', '.sh', '.gradle'}
baseline = git('rev-parse', args.baseline + '^{commit}').decode().strip()


def measure(ref):
    paths = (git('ls-files', '-z') if ref == 'working-tree' else git('ls-tree', '-r', '--name-only', '-z', ref)).decode().split('\0')
    rows = []
    for name in paths:
        if not name or pathlib.Path(name).suffix not in extensions:
            continue
        data = (root / name).read_bytes() if ref == 'working-tree' else git('show', f'{ref}:{name}')
        rows.append({'path': name, 'lines': len(data.splitlines()), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})

    def total(prefix):
        items = [r for r in rows if r['path'].startswith(prefix)]
        return {'files': len(items), 'rawLines': sum(r['lines'] for r in items), 'bytes': sum(r['bytes'] for r in items)}

    return {'ref': ref, 'repository': total(''), 'flutterLib': total('lib/'), 'tauriClientWithNativeAndTools': total('prototypes/tauri/'), 'files': rows}


report = {
    'method': 'tracked source; physical lines including blanks/comments/tests/generated native source; no unrelated untracked directories; stage intended new source before measuring',
    'extensions': sorted(extensions), 'baselineRef': baseline,
    'headAtMeasurement': git('rev-parse', 'HEAD').decode().strip(),
    'baseline': measure(baseline), 'current': measure('working-tree'),
}
a, b = report['baseline']['repository']['rawLines'], report['current']['repository']['rawLines']
report['repositoryReductionFraction'] = 1 - b / a
report['halfRepositoryAchieved'] = b <= a / 2
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
summary = {k: v for k, v in report.items() if k not in ('baseline', 'current')}
summary.update({label: {k: v for k, v in report[label].items() if k != 'files'} for label in ('baseline', 'current')})
print(json.dumps(summary, ensure_ascii=False))
