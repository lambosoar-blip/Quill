"""Damaged pictures of a locked part, and what was in them. gen.py <out> <seed from> <count>"""
import hashlib, json, os, pathlib, random, subprocess, sys
out=pathlib.Path(sys.argv[1]); a=int(sys.argv[2]); n=int(sys.argv[3]); M=int(os.environ.get('MB','160'))
def sh(*c,**k): return subprocess.run([str(x) for x in c],check=True,capture_output=True,text=True,**k).stdout
def dbg(img,*cmds,w=True):
    r=subprocess.run(['debugfs',*(['-w'] if w else []),'-f','-',str(img)],input='\n'.join(cmds)+'\n',capture_output=True,text=True); return r.stdout
def fill(top,R):
    words='the sofa piano trio letter garden window one two morning water paper'.split()
    def put(p,d):
        p.parent.mkdir(parents=True,exist_ok=True); p.write_bytes(d)
    for d in ('Documents','Documents/Novel','Documents/Novel/Chapters','Downloads','Pictures','Media','Maya','Bin','.config/maya','.config/maya/mail','.mozilla/firefox/abc.default','.cache/mozilla','.networks','.bluetooth'): (top/d).mkdir(parents=True,exist_ok=True)
    for i in range(140): put(top/'Documents/Novel/Chapters'/f'Chapter {i} {R.choice(words)}.docx', b'PK\3\4'+R.randbytes(R.randrange(3000,60000)))
    for i in range(90): put(top/'Documents'/f'{R.choice(words)} {i}.txt', (' '.join(R.choices(words,k=R.randrange(20,3000)))).encode())
    for i in range(30): put(top/'Pictures'/f'photo {i}.jpg', b'\xff\xd8\xff'+R.randbytes(R.randrange(20000,600000)))
    for i in range(5): put(top/'Media'/f'song {i}.mp3', b'ID3'+R.randbytes(R.randrange(1000000,3000000)))
    for i in range(400): put(top/'.mozilla/firefox/abc.default'/f'f{i}.bin', R.randbytes(R.randrange(100,20000)))
    for i in range(200): put(top/'.cache/mozilla'/f'c{i}', R.randbytes(R.randrange(100,20000)))
    put(top/'Maya/settings.json',b'{"key":"x"}'); put(top/'Maya/conversation.json',json.dumps({'messages':[' '.join(R.choices(words,k=30)) for _ in range(600)]}).encode())
    for n_ in ('usage.json','tasks.json','notebook.md','diary.md','easel-a.json'): put(top/'Maya'/n_,R.randbytes(5000).hex().encode())
    put(top/'.config/maya/drive.json',b'{}'); put(top/'.networks/Home.nmconnection',b'[wifi]\npsk=1')
def hurt(img,kind,R,top_files):
    B=4096; f=open(img,'r+b')
    st=dbg(img,'stats',w=False); 
    groups=[l for l in st.splitlines() if l.strip().startswith('Group ')]
    def blocks(path): return [int(x) for x in dbg(img,f'blocks "{path}"',w=False).split('\n')[-2 if False else -1].split() or dbg(img,f'blocks "{path}"',w=False).split() if x.isdigit()]
    def wr(b,d,off=0): f.seek(b*B+off); f.write(d)
    dirs=['/','/Documents','/Documents/Novel','/Documents/Novel/Chapters','/Pictures','/Maya','/.mozilla/firefox/abc.default','/Media']
    said=kind
    if kind=='dir-bits':   # single bits in a folder: what a worn stick most likely has
        for _ in range(R.choice((1,1,2,3))):
            d=R.choice(dirs); b=R.choice(blocks(d)); o=R.randrange(B); f.seek(b*B+o); c=f.read(1)[0]; wr(b,bytes([c^(1<<R.randrange(8))]),o); said+=f' {d}'
    elif kind=='dir-junk':
        d=R.choice(dirs); b=R.choice(blocks(d)); wr(b,R.randbytes(B)); said+=f' {d}'
    elif kind=='dir-zero':
        d=R.choice(dirs); b=R.choice(blocks(d)); wr(b,bytes(B)); said+=f' {d}'
    elif kind=='inode-bits':
        for _ in range(R.choice((1,3,8))):
            p=R.choice(top_files+dirs); i=dbg(img,f'imap "{p}"',w=False); import re; m=re.search(r'located at block (\d+), offset 0x([0-9a-f]+)',i)
            if m: o=int(m[2],16)+R.randrange(128); b=int(m[1]); f.seek(b*B+o); c=f.read(1)[0]; wr(b,bytes([c^(1<<R.randrange(8))]),o); said+=f' {p}'
    elif kind=='itable-junk':
        p=R.choice(top_files+dirs); i=dbg(img,f'imap "{p}"',w=False); import re; m=re.search(r'located at block (\d+)',i); wr(int(m[1]),R.randbytes(B)); said+=f' {p}'
    elif kind=='bitmaps':
        g=re_bm(st)
        for b in R.sample(g,min(3,len(g))): wr(b,R.randbytes(B))
    elif kind=='super': wr(0,R.randbytes(1024),1024)
    elif kind=='gdt': wr(1,R.randbytes(B))
    elif kind=='journal':
        b=blocks('<8>'); [wr(x,R.randbytes(B)) for x in R.sample(b,min(20,len(b)))]; wr(b[0],R.randbytes(200))
    elif kind=='scatter':   # worn flash: whole 4 KB pieces anywhere among what is in use
        used=sorted({b for p in R.sample(top_files,40)+dirs for b in blocks(p)}|set(range(2,800)))
        for b in R.sample(used,R.choice((5,20,60))): wr(b,R.choice((bytes(B),R.randbytes(B),b'\xff'*B)))
    elif kind=='stale':    # blocks of folders swapped with one another
        ds=R.sample(dirs[1:],2); x,y=blocks(ds[0])[0],blocks(ds[1])[0]; f.seek(x*B); dx=f.read(B); f.seek(y*B); dy=f.read(B); wr(x,dy); wr(y,dx); said+=str(ds)
    elif kind=='many': 
        f.close(); 
        for k in R.sample(['dir-bits','dir-junk','inode-bits','bitmaps','itable-junk'],3):
            try: said+=' + '+hurt(img,k,R,top_files)
            except (IndexError,TypeError): said+=' + ('+k+')'   # earlier damage already hides where that would go
        return said
    f.close(); return said
def re_bm(st):
    import re; return [int(x) for x in re.findall(r'(?:block|inode) bitmap at (\d+)',st)]
KINDS=['dir-bits','dir-bits','dir-junk','dir-zero','inode-bits','itable-junk','bitmaps','super','gdt','journal','scatter','stale','many','healthy','unclean']
mnt=out/'m'; mnt.mkdir(parents=True,exist_ok=True)
for s in range(a,a+n):
    R=random.Random(s); kind=os.environ.get('KIND') or KINDS[s%len(KINDS)]; img=out/f'{s:03d}.img'
    with open(img,'wb') as f: f.truncate(M<<20)
    sh('mkfs.ext4','-q','-m','1','-L','maya-home',img); sh('mount','-o','loop,noatime',img,mnt); fill(mnt,R); sh('chown','-R','1000:1000',mnt); sh('chown','-R','0:0',mnt/'.networks',mnt/'.bluetooth',mnt/'lost+found'); os.chmod(mnt,0o700)
    sums={}
    for p in mnt.rglob('*'):
        if p.is_file(): sums[str(p.relative_to(mnt))]=hashlib.sha256(p.read_bytes()).hexdigest()
    if kind=='unclean':
        os.sync(); (mnt/'Documents/new after.txt').write_text('x'*50); [(mnt/'Documents'/f'n{i}.txt').write_text('y'*3000) for i in range(30)]
        fd=os.open(mnt,os.O_RDONLY); os.fsync(os.open(mnt/'Documents/n3.txt',os.O_RDONLY)); subprocess.run(['cp','--sparse=always',img,str(img)+'.u'],check=True); sh('umount',mnt) if False else None; os.close(fd)
        subprocess.run(['umount','-l',mnt]); os.replace(str(img)+'.u',img)
    else: sh('umount',mnt)
    said=kind if kind in('healthy','unclean') else hurt(img,kind,R,['/'+k for k in sums if not k.startswith('.cache')])
    if kind not in ('healthy','unclean') and R.random()<.5: dbg(img,'set_super_value state 2')   # Linux has noticed it in an earlier start
    json.dump({'kind':said,'sums':sums},open(out/f'{s:03d}.json','w'))
mnt.rmdir()
