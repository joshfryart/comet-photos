"""Which pictures to judge by eye on January 10, 2027. Written on December 27, 2026, before those pictures existed.
python draw_sample.py log/frames.json
Rule: all pictures shown on the page from December 27 to January 9 (UTC), sorted by name, 150 drawn with seed 20270110.
Bad = missing squares or part of the picture, a half-written or doubled picture, a closed or wrong camera view, or so much snow that the background stars can't be followed.
Ordinary scattered camera hits are not bad. Judge each picture once, before looking at the total. Pass = fewer than 3 bad of 150 (under 1 in 50).
If fewer than 150 were shown, judge all of them. Pictures the script dropped are listed apart, to see how many good ones it threw away."""
import sys,json,random
F=json.load(open(sys.argv[1])); S=[];D=[]
for day,v in sorted(F.items()):
    if '20261227'<=day<='20270109':
        d={day+'_'+x[0] for x in v['dropped']}; S+=[n for n in v['seen'] if n not in d]; D+=sorted(d)
S.sort(); random.seed(20270110); q=sorted(random.sample(S,min(150,len(S)))); print(len(S),'shown,',len(q),'drawn'); print(*q,sep='\n'); print('dropped:',D)
