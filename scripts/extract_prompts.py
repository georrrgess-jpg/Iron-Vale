import json, sys, glob
calls = {}   # tool_use_id -> list of (index, params)
results = {} # tool_use_id -> list of (index, job_id)
for f in glob.glob('/root/.claude/projects/-home-user-Iron-Vale/*.jsonl'):
    for line in open(f):
        try: ev = json.loads(line)
        except Exception: continue
        msg = ev.get('message') or {}
        content = msg.get('content')
        if not isinstance(content, list): continue
        for c in content:
            if c.get('type') == 'tool_use' and ('generate_image' in c.get('name', '') or 'generate_audio' in c.get('name', '')):
                inp = c.get('input', {})
                reqs = inp.get('requests') or ([{'index': 0, 'params': inp}] if 'prompt' in inp else [])
                calls[c['id']] = [(r.get('index'), r.get('params', {})) for r in reqs if isinstance(r, dict)]
            if c.get('type') == 'tool_result':
                txt = c.get('content')
                if isinstance(txt, list): txt = ''.join(x.get('text', '') for x in txt if isinstance(x, dict))
                if not isinstance(txt, str): continue
                try: d = json.loads(txt)
                except Exception: continue
                if isinstance(d, dict) and 'jobs' in d:
                    results[c['tool_use_id']] = [(j.get('index'), j.get('job_id')) for j in d['jobs'] if j.get('job_id')]
out = {}
for tid, reqs in calls.items():
    res = dict(results.get(tid, []))
    for idx, p in reqs:
        jid = res.get(idx)
        if jid: out[jid] = {'prompt': p.get('prompt'), 'model': p.get('model'), 'aspect_ratio': p.get('aspect_ratio'), 'refs': [m.get('value') for m in p.get('medias', []) or []], 'background': p.get('background'), 'duration': p.get('duration') or p.get('duration_seconds')}
json.dump(out, open('art/prompts.json', 'w'), indent=1)
print(len(out))
