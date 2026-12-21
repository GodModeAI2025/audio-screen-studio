"""Verify isolated speaker audio, real video files, timestamps and pixels."""
import json, sys, subprocess, zipfile, runpy
from pathlib import Path
functions=runpy.run_path(str(Path(__file__).with_name("check-podcast.py")))
wav=functions["wav"]
tones=functions["tones"]
offline=float(sys.argv[2])
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    assert b"Nur mein Skript" not in b"".join(z.read(n) for n in z.namelist() if n.endswith(("md","json")))
    mix=wav(z.read("Gesamtmix.wav"))
    stems=sorted(n for n in z.namelist() if n[0].isdigit() and n.endswith(".wav"))
    assert len(stems)==2 and len(mix)/48000>=offline+2
    for i,name in enumerate(stems):
        x=wav(z.read(name))
        assert len(x)==len(mix)
        levels=[tones(x,[381,611],at) for at in range(12000,len(x)-24000,24000)]
        assert levels and all(a[i]>.11 and a[1-i]<.008 for a in levels),(name,levels)
        assert not any(max(map(abs,x[at:at+960]))==0 for at in range(9600,len(x)-9600,960))
        print(name,len(x),"Samples,",len(levels),"geprüfte Zeitfenster")
    meta=json.loads(z.read("Videospuren.json"))
    assert len(meta["tracks"])==3
    for row in meta["tracks"]:
        src=row["source"]
        media=z.read(row["file"])
        assert len(media)==row["bytes"] and row["complete"]
        assert row["offsetMs"]>=0 and row["durationMs"]>1000*offline
        args=["ffprobe","-v","error","-select_streams","v:0","-show_entries","frame=best_effort_timestamp_time,width,height","-of","json","pipe:0"]
        decoded=json.loads(subprocess.check_output(args,input=media))["frames"]
        times=[float(f["best_effort_timestamp_time"]) for f in decoded]
        assert len(times)>12 and all(f["width"]==480 and f["height"]==270 for f in decoded)
        assert times[-1]-times[0]>=offline
        gap=max(b-a for a,b in zip(times,times[1:]))
        raw=subprocess.check_output(["ffmpeg","-v","error","-i","pipe:0","-map","0:v","-frames:v","1","-vf","scale=2:2","-pix_fmt","rgb24","-f","rawvideo","pipe:1"],input=media)
        index=1 if src=="screen" else 0 if row["person"]=="Stimme A" else 2
        assert raw[index]>115 and raw[(index+1)%3]<114,(src,raw)
        print(row["file"],len(media),"Bytes,",len(times),"Bilder, letzte Zeit",times[-1],"längster Abstand",gap)
