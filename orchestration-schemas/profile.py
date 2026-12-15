"""Show or select an existing CBM policy. No provider calls."""
from pathlib import Path
import argparse, datetime, json, os, tempfile, sys
ROOT = Path(__file__).resolve().parent
def read(name):
    return json.loads((ROOT/name).read_text(encoding='utf8'))
def load(version):
    if type(version) is not int or version < 1:
        raise ValueError('Expected a positive integer version')
    policy = read(f'v{version}.json')
    if policy['version'] != version or not all(isinstance(policy[k], str) and policy[k].strip() for k in ('coordinator','routine','quota_fallback','architecture','ui','notes')):
        raise ValueError('Wrong version or incomplete policy')
    if not isinstance(policy['blocked'], list) or not all(isinstance(x,str) and x.strip() for x in policy['blocked']):
        raise ValueError('Invalid exclusions')
    return policy
def main():
    sys.stdout.reconfigure(encoding="utf-8")
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--brief',action='store_true',help='Include the release guide for a new coordinator')
    group = cli.add_mutually_exclusive_group()
    group.add_argument('--use',type=int,help='Persist an explicit owner choice')
    group.add_argument('--show',type=int,help='Preview without changing selection')
    group.add_argument('--list',action='store_true')
    args = cli.parse_args()
    active = read('active.json')
    if args.list:
        for p in sorted(ROOT.glob('v[0-9]*.json')):
            print(p.stem, 'active' if load(int(p.stem[1:]))['version']==active['version'] else '')
        return
    v = args.use if args.use is not None else args.show if args.show is not None else active['version']
    policy = load(v)
    if args.use is not None:
        active.update(version=v,selected_on=datetime.date.today().isoformat())
        with tempfile.NamedTemporaryFile('w',dir=ROOT,delete=False,encoding='utf8') as f:
            json.dump(active,f,indent=2)
            f.write('\n')
        os.replace(f.name, ROOT/'active.json')
    print('Preview' if args.show is not None else 'Active',f'v{v}')
    print(json.dumps(policy,indent=2,ensure_ascii=False))
    print((ROOT/'README.md').read_text(encoding='utf8'))
    if args.brief:
        print((ROOT/'RELEASE_GUIDE.md').read_text(encoding='utf8'))
if __name__=='__main__':
    main()
