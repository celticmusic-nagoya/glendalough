from pathlib import Path
import os,shutil,hashlib,urllib.request,json,time
out=Path('font-experiment');out.mkdir(exist_ok=True)
# Compare actual deployed bytes, not only deployment status.
files=['index.html','en/index.html','style.min.css','images/web/hero2-mobile-q76.webp','images/web/hero2-mobile.webp']
for path in files:
    expected=hashlib.sha256(Path(path).read_bytes()).hexdigest()
    url='https://celticmusic-nagoya.github.io/glendalough/'+('' if path=='index.html' else 'en/' if path=='en/index.html' else path)
    for attempt in range(3):
        with urllib.request.urlopen(url,timeout=30) as res:
            actual=hashlib.sha256(res.read()).hexdigest()
            status=res.status
        if actual==expected: break
        time.sleep(3)
    print('RELEASE_DELIVERY '+json.dumps(dict(path=path,status=status,sha256=actual,expected=expected,match=actual==expected)),flush=True)
    assert status==200 and actual==expected,path
root=Path('/tmp/hero-experiment')
source=Path('index.html').read_bytes()
old=b"""<link href="https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@400..700&display=swap" rel="stylesheet" media="print" onload="this.media='all'">"""
assert source.count(old)==1
new=b"""<script>
(function(){
  var started=false,timer;
  function start(){
    if(started)return;
    started=true;clearTimeout(timer);
    var link=document.createElement('link');
    link.rel='stylesheet';link.media='print';
    link.onload=function(){link.media='all';};
    link.href='https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@400..700&display=swap';
    document.head.appendChild(link);
  }
  if(!matchMedia('(max-width: 600px)').matches){start();return;}
  timer=setTimeout(start,3000);
  function afterHero(){
    requestAnimationFrame(function(){requestAnimationFrame(start);});
  }
  document.addEventListener('DOMContentLoaded',function(){
    var hero=document.querySelector('.hero-background img');
    if(!hero||hero.complete){afterHero();return;}
    hero.addEventListener('load',afterHero,{once:true});
    hero.addEventListener('error',afterHero,{once:true});
  },{once:true});
  // Avoid delaying fonts during an active navigation or interaction.
  window.addEventListener('pointerdown',start,{once:true,passive:true});
  window.addEventListener('keydown',start,{once:true});
})();
</script>"""
for side in ['base','head']:
    site=root/side/'glendalough';site.mkdir(parents=True)
    (site/'index.html').write_bytes(source if side=='base' else source.replace(old,new))
    shutil.copy2('style.min.css',site/'style.min.css')
    shutil.copytree('images',site/'images',copy_function=os.link)
    shutil.copytree('en',site/'en',copy_function=os.link)
    shutil.copytree('events',site/'events',copy_function=os.link)
(out/'candidate-index.html').write_bytes(source.replace(old,new))
print('FONT_EXPERIMENT_SOURCE '+hashlib.sha256(source).hexdigest(),flush=True)
