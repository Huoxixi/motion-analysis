"""Fixed historical squat examples. Playback is not a standard certification."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import zipfile
from .paths import ROOT
from .squat_ground import REFERENCE

CATALOG_PATH='configs/squat-analysis-demos.json'
DEMO_ROUTE=re.compile(r'/api/app/motion/demos/(stu2_70|stu2_71|stu3_67|mv_front_001|mv_side_002|coach_nicole_front|coach_nicole_side)/(video|overlay|skeleton|bottom.jpg)\Z')
IDS={'stu2_70','stu2_71','stu3_67','mv_front_001','mv_side_002','coach_nicole_front','coach_nicole_side'}

class DemoUnavailable(ValueError):pass

class SquatDemos:
    def __init__(self,root=None,document=None):
        self.root=Path(root or ROOT).resolve()
        if document is None:
            p=self.root/CATALOG_PATH
            if p.stat().st_size>65536:raise DemoUnavailable('demo_manifest_too_large')
            document=json.loads(p.read_text(encoding='utf8'))
        if document.get('schema')!='squat-analysis-demos-v1' or len(document.get('items',[]))>7:
            raise DemoUnavailable('invalid_demo_manifest')
        self.items={};self.verified={}
        for raw in document['items']:
            item=deepcopy(raw);cid=item.get('id')
            if cid not in IDS or cid in self.items:raise DemoUnavailable('invalid_demo_id')
            self._path(item['video'],'data/public')
            if 'skeleton_archive' in item:self._path(item['skeleton_archive'],'outputs')
            if 'overlay' in item:
                self._path(item['overlay'],'outputs');self._path(item['bottom_image'],'outputs')
                if not re.fullmatch(r'[0-9a-f]{64}',item.get('overlay_sha256','')):raise DemoUnavailable('invalid_overlay_digest')
                if item.get('view') not in ('front','side') or item.get('task')!='bodyweight_squat':raise DemoUnavailable('invalid_demo_view')
            if 'skeleton' in item:
                self._path(item['skeleton'],'outputs')
                if not re.fullmatch(r'[0-9a-f]{64}',item.get('skeleton_sha256','')):raise DemoUnavailable('invalid_skeleton_digest')
            if not re.fullmatch(r'[0-9a-f]{64}',item['sha256']):raise DemoUnavailable('invalid_demo_digest')
            if item.get('low_evidence'):
                self._path(item['low_evidence'],'configs')
                if not re.fullmatch(r'[0-9a-f]{64}',item.get('low_evidence_sha256','')):raise DemoUnavailable('invalid_low_evidence_digest')
            if not 0<=item['start']<=item['bottom']<item['end']<=60:raise DemoUnavailable('invalid_demo_time')
            if type(item['bottom_frame']) is not int or not 0<=item['bottom_frame']<1800:raise DemoUnavailable('invalid_demo_frame')
            self.items[cid]=item

    def _path(self,relative,base):
        parts=PurePosixPath(relative).parts
        if '\\' in relative or not relative.startswith(base+'/') or any(p in ('.','..') or ':' in p for p in parts):
            raise DemoUnavailable('invalid_demo_path')
        p=self.root.joinpath(*parts)
        if p.resolve()!=p or not p.resolve().is_relative_to(self.root):raise DemoUnavailable('invalid_demo_path')
        return p

    def _source(self,cid):
        item=self.items[cid];p=self._path(item['video'],'data/public')
        stat=p.stat();stamp=(stat.st_size,stat.st_mtime_ns)
        if self.verified.get(cid)!=stamp:
            h=hashlib.sha256()
            with p.open('rb') as f:
                for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
            if h.hexdigest()!=item['sha256']:raise DemoUnavailable('demo_source_changed')
            self.verified[cid]=stamp
        return p

    def public(self):
        items=[]
        for cid,item in self.items.items():
            try:
                self._source(cid)
                if item.get('overlay'):self.media(cid,'overlay')
                if item.get('skeleton'):self.media(cid,'skeleton')
                available=True
            except (OSError,DemoUnavailable):available=False
            items.append({k:deepcopy(item[k]) for k in ('id','label','start','end','bottom','family','qualification','source_note')}|{'task':item.get('task','bodyweight_squat'),'view':item.get('view','side'),'retired':item.get('retired',False),'coach':deepcopy(item.get('coach')),'source_url':item.get('source_url'),'skeleton_url':f'/api/app/motion/demos/{cid}/skeleton' if item.get('skeleton') else None,'overlay_url':f'/api/app/motion/demos/{cid}/overlay' if item.get('overlay') else None,'inference':item.get('inference'),'available':available,'video_url':f'/api/app/motion/demos/{cid}/'+('overlay' if item.get('overlay') else 'video'),'bottom_image_url':f'/api/app/motion/demos/{cid}/bottom.jpg','analysis':self.analysis(cid) if available else None})
        for item in items:
            if item['analysis'] and not item['coach']:
                item['qualification']='既有本机动作参考，未认证为标准。核对机位、阶段与地面后仅作条件性画面对照，不作合格评分。'
        return {'items':items,'certified_standard':False,'angle_difference_enabled':False,'conditional_image_comparison_available':True,'families':len({i['family'] for i in items}),'local_only':True}

    def analysis(self,cid):
        """Expose existing source-bound numerical evidence, never tutorial prose as a measurement."""
        try:
            item=self.items[cid]
            if item.get('low_evidence'):
                p=self._path(item['low_evidence'],'configs')
                if p.stat().st_size>65536:return None
                raw=p.read_bytes()
                if hashlib.sha256(raw).hexdigest()!=item['low_evidence_sha256']:return None
                doc=json.loads(raw)
                if doc.get('schema')!='squat-coach-low-evidence-v1':return None
                row=next(r for r in doc['clips'] if r['id']==cid and r['source_sha256']==item['sha256']
                         and r['view']==item['view'] and r['frame_id']==item['bottom_frame']
                         and abs(r['time']-item['bottom'])<.00001 and r['stage']=='low')
                return deepcopy(row)
            p=self._path(REFERENCE['measurement_file'],'outputs')
            if p.stat().st_size>262144:return None
            doc=json.loads(p.read_text(encoding='utf8'))
            item=self.items[cid]
            clip=next(c for c in doc['clips'] if c['id']==cid and c['source_sha256']==item['sha256'])
            row=next(r for r in clip['rows'] if r['frame_id']==item['bottom_frame'] and abs(r['source_seconds']-item['bottom'])<.00001)
            side='right';m=row['by_side'][side]
            return {'frame_id':row['frame_id'],'time':row['source_seconds'],'width':row['width'],'height':row['height'],
                    'side':side,'knee_internal_deg':m['raw_knee_internal_deg'],'points':m['points'],
                    'ground':m['ground'],'geometry':m['geometry'],
                    'comparison_reference':deepcopy(REFERENCE) if cid==REFERENCE['demo_id'] else None,
                    'source_sha256':clip['source_sha256'],'stage':'low','world_angle_calibrated':False}
        except (OSError,ValueError,KeyError,StopIteration,TypeError):return None

    def media(self,cid,kind='video'):
        if kind in ('overlay','skeleton'):
            item=self.items[cid];self._source(cid);p=self._path(item[kind],'outputs')
            stamp=(p.stat().st_size,p.stat().st_mtime_ns)
            if self.verified.get(cid+':'+kind)!=stamp:
                if hashlib.sha256(p.read_bytes()).hexdigest()!=item[kind+'_sha256']:raise DemoUnavailable('demo_'+kind+'_changed')
                self.verified[cid+':'+kind]=stamp
            return p,'video/mp4'
        return self._source(cid),'video/mp4'

    def bottom(self,cid):
        item=self.items[cid];self._source(cid)
        if 'bottom_image' in item:return self._path(item['bottom_image'],'outputs').read_bytes()
        with zipfile.ZipFile(self._path(item['skeleton_archive'],'outputs')) as z:
            info=z.getinfo(str(item['bottom_frame'])+'.jpg')
            if info.file_size>4*1024*1024:raise DemoUnavailable('demo_image_too_large')
            return z.read(info)

