"""Inside the pretend computer: opens each picture with mend.mount and compares every file. in.py <mode>"""
import hashlib, json, os, pathlib, random, shutil, subprocess, sys, time, struct
sys.path.insert(0,'/t'); import mend
T=pathlib.Path('/t'); H=pathlib.Path('/tmp/home'); H.mkdir(exist_ok=True); W=pathlib.Path('/tmp/w'); W.mkdir(exist_ok=True)
pathlib.Path('/var/lib/maya').mkdir(exist_ok=True); mode=sys.argv[1]; KEY=lambda: b'k'*64
def sh(*c): return subprocess.run([str(x) for x in c],capture_output=True,text=True)
def look(top):
    by={}; at={}; bad=0
    for b,d,f in os.walk(top,onerror=lambda e:None):
        for x in f:
            p=os.path.join(b,x)
            try: h=hashlib.sha256(open(p,'rb').read()).hexdigest()
            except OSError: bad+=1; continue
            by.setdefault(h,p); at[os.path.relpath(p,top)]=h
    return at,by,bad
def score(top,sums):
    at,by,bad=look(top); keep={k:v for k,v in sums.items() if not k.startswith('.cache')}
    place=[k for k in keep if at.get(k)==keep[k]]; else_=[k for k in keep if at.get(k)!=keep[k] and keep[k] in by]; lost=[k for k in keep if at.get(k)!=keep[k] and keep[k] not in by]
    return len(place),len(else_),lost
def merge_part(t,R):
    """The stick takes only some of the changes, in any order, and then the power goes."""
    raw=open(t.cow,'rb'); raw.seek(0); head=struct.unpack('<IIII',raw.read(16)); cs=head[3]*512; per=cs//16; maps=[]; area=0
    while True:
        raw.seek((1+area*(per+1))*cs); d=raw.read(cs); ex=[struct.unpack_from('<QQ',d,i*16) for i in range(per)]; l=[e for e in ex if e[1]]; maps+=l
        if len(l)<per: break
        area+=1
    some=R.sample(maps,R.randrange(len(maps)+1)); 
    t.drop(t.NAME) if t.NAME in t.up else None; t.drop(t.OLD) if t.OLD in t.up else None
    with open(t.dev,'r+b') as f:
        for o,n in some: raw.seek(n*cs); f.seek(o*cs); f.write(raw.read(cs))
        f.flush(); os.fsync(f.fileno())
    sh('blockdev','--flushbufs',t.dev); return len(some),len(maps)
class Cut(BaseException): pass
for img in sorted(T.glob('[0-9]*.img')):
    n=img.stem; truth=json.load(open(T/f'{n}.json')); w=W/'x.img'; res={}
    def fresh():
        sh('cp','--sparse=always',img,w); return sh('losetup','-f','--show',w).stdout.strip()
    def away(l):
        sh('umount',H); mend.Trial.__dict__; 
        for x in ('maya-trial','maya-old','maya-lay','maya-bad'): sh('dmsetup','remove','--retry',x)
        [sh('losetup','-d',x.split(':')[0]) for x in sh('losetup','-a').stdout.splitlines() if 'maya-mend' in x or 'changes' in x]
        sh('umount','-R','/run/maya-mend'); sh('losetup','-d',l)
    # as it was before: fsck -p, then open anyway
    l=fresh(); sh('fsck.ext4','-p',l); r=sh('mount','-o','noatime',l,H); res['before']=score(H,truth['sums'])[:2] if not r.returncode else 'no'; away(l)
    # the plain way: fsck -y on the stick itself
    l=fresh(); sh('fsck.ext4','-fy',l); r=sh('mount','-o','noatime',l,H); a=score(H,truth['sums']) if not r.returncode else None; res['plain -y']=a[:2] if a else 'no'; away(l)
    l=fresh(); t0=time.time(); cut=None
    if mode=='top':      # a healthy start, then the list of the top folder is lost
        mend.mount(l,H,key=KEY); sh('umount',H); b=[int(x) for x in sh('debugfs','-R','blocks "/"',l).stdout.split()]
        with open(l,'r+b') as f:
            for x in b: f.seek(x*4096); f.write(random.Random(int(n)).randbytes(4096)); 
            f.flush(); os.fsync(f.fileno())
        sh('blockdev','--flushbufs',l)
    if mode=='cut':
        R=random.Random(int(n)*7+int(sys.argv[2]) if len(sys.argv)>2 else int(n)); real=mend.Trial.lay
        def lay(t,say):
            global cut; cut=merge_part(t,R); raise Cut
        mend.Trial.lay=lay
        try: o=mend.mount(l,H,key=KEY)
        except Cut: pass
        mend.Trial.lay=real
        if cut:
            for x in ('maya-trial','maya-old','maya-lay'): sh('dmsetup','remove',x)
            [sh('losetup','-d',x.split(':')[0]) for x in sh('losetup','-a').stdout.splitlines() if 'changes' in x]; sh('umount','-R','/run/maya-mend'); o=mend.mount(l,H,key=KEY)
    elif mode=='bad':      # places that the stick can't read any more: in the lists of files, in folders, in the journal
        R=random.Random(int(n)+5); sec=int(sh('blockdev','--getsz',l).stdout); used=[int(x) for d in ('/','/Documents','/Documents/Novel/Chapters','/Maya','/Pictures','<8>') for x in sh('debugfs','-R',f'blocks "{d}"',l).stdout.split()[:6]]+[int(x) for x in __import__('re').findall(r'[Ii]node table at (\d+)',sh('dumpe2fs',l).stdout)[:3]]; used+=[used[-1]+1,used[-1]+2,used[-3]+1]; holes=sorted(set(R.sample(used,R.choice((1,2,4))))); tab=[]; at=0
        for b in holes:
            if b*8>at: tab.append(f'{at} {b*8-at} linear {l} {at}')
            tab.append(f'{b*8} 8 error'); at=b*8+8
        tab.append(f'{at} {sec-at} linear {l} {at}'); subprocess.run(['dmsetup','create','maya-bad'],input='\n'.join(tab)+'\n',text=True); sh('udevadm','settle'); sh('dmsetup','mknodes')
        was=hashlib.sha256(open(w,'rb').read()).hexdigest()
        try: o=mend.mount('/dev/mapper/maya-bad',H,key=KEY)
        except Exception as e: o={'state':'refused','words':repr(e)}
        cut=[len(holes),'untouched' if hashlib.sha256(open(w,'rb').read()).hexdigest()==was else 'changed']
        try: (H/'Documents/written now.txt').write_text('x'); cut.append('can write')
        except OSError as e: cut.append(str(e))
    else:
        try: o=mend.mount(l,H,say=lambda w:None,key=KEY)
        except Exception as e: o={'state':'refused','words':repr(e)}
    a=score(H,truth['sums']) if os.path.ismount(H) else (0,0,list(truth['sums'])); res['mend']=a[:2]; res['secs']=round(time.time()-t0); res['cut']=cut
    fs=sh('findmnt','-no','FSTYPE,OPTIONS',H).stdout.strip()[:60]
    names=[x for x in a[2]]; told=(o or {}).get('lost',[])+(o or {}).get('doubt',[]); quiet=[x for x in names if not x.startswith('.') and not any(x==y or y.endswith('/') and x.startswith(y) for y in told)]
    found=sh('find',H/'Found on the stick','-maxdepth','2').stdout.count('\n')
    dirty=''
    if (o or {}).get('state')!='closed': sh('umount',H); dirty=sh('e2fsck','-fn',l).returncode
    away(l); print('RES',json.dumps({'n':n,'kind':truth['kind'][:70],'files':len([k for k in truth['sums'] if not k.startswith('.cache')]),**res,'state':(o or {}).get('state'),'fs':fs,'left dirty':dirty,'found':found,'lost':len(names),'quiet':quiet[:6],'nquiet':len(quiet),'words':(o or {}).get('words')}),flush=True)
print('ALL DONE',flush=True)
