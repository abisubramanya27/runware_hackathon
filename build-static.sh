#!/bin/sh
# Static, read-only snapshot of the desk for hosting (Vercel). Generation runs on the local server.
set -e
D=deploy; rm -rf $D; mkdir -p $D/api $D/showcase
curl -sf http://127.0.0.1:8777/api/desk > $D/api/desk.json
sed 's#<script>#<script>window.STATIC=true;#' web/desk.html > $D/desk.html
cp web/landing.html $D/index.html
mkdir -p $D/assets && cp web/assets/* $D/assets/
cp web/dashboard.html $D/legacy.html
cp showcase/* $D/showcase/
cp data/mapping/jefit-issue-content.json $D/api/mapping.json
python3 - <<'PY'
import json,shutil,os,re
d=json.load(open('deploy/api/desk.json'))
for o in d['ops'].values():
    a=o.get('artifact') or {}
    v=(a.get('video') or '').split('?')[0]
    if v and os.path.exists(v.lstrip('/')):
        dst='deploy'+v; os.makedirs(os.path.dirname(dst),exist_ok=True); shutil.copy(v.lstrip('/'),dst)
    if a.get('status')=='generating': o['artifact']=None
json.dump(d,open('deploy/api/desk.json','w'))
PY
echo '{"cleanUrls":true}' > $D/vercel.json
du -sh $D
