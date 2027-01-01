import sys,json,re
T=[0]*6
for f in sys.argv[1:]:
    for l in open(f,errors='replace'):
        if not l.startswith('RES'): continue
        try: d=json.loads(l[4:])
        except ValueError: continue
        b,y,m=(sum(d[k]) if d[k]!='no' else 0 for k in('before','plain -y','mend')); flag='' if m>=max(b,y) and not d['nquiet'] and d['left dirty'] in (0,'') else ' <<<'
        print(d['n'],d['kind'][:46].ljust(46),d['files'],'| 1.7.5',b,'| fsck -y',y,'| now',d['mend'],d['state'],'| quiet',d['nquiet'],'dirty',d['left dirty'],'found',d['found'],d['secs'],'s cut',d['cut'],flag)
