// Make the locally captured PNGs comparable without serving any photos.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const folder = 'test-results/'
const read = (name) => JSON.parse(fs.readFileSync(folder + name + '/results.json')).results
const old = read('baseline'),
  current = read('candidate')
const names = ['草原细雨', '古寺流萤', '雪山落雪', '林间秋叶', '山谷晨雾']
const variants = { candidate: 'V5.9', off: '关闭增强', light: '仅光照', background: '光照与背景' }
const options = []
const png = (name, i) => fs.readFileSync(folder + name + '/' + (i + 1) + '-raw.png')
for (const [folderName, label] of Object.entries(variants)) {
  if (!fs.existsSync(folder + folderName + '/results.json')) continue
  const group = read(folderName)
  assert.equal(group.length, 5)
  group.forEach((row, i) => {
    assert(png(folderName, i).equals(png('baseline', i)), 'Source crop changed for ' + names[i])
    assert.deepEqual(row.dimensions, old[i].dimensions)
    assert.equal(row.quality, 2)
    assert.equal(row.adaptive, false)
    assert.equal(row.lighting.mode, ['rain', 'fire', 'snow', 'leaf', 'fog'][i])
    assert.equal(row.lighting.preset, current[i].lighting.preset)
    assert.deepEqual(
      row.lighting.cards.map((c) => c.rect),
      current[i].lighting.cards.map((c) => c.rect),
    )
    if (folderName === 'off') {
      for (const k of ['p05', 'p50', 'p95'])
        assert(Math.abs(row.scene.frame[k] - old[i].scene.frame[k]) <= 2)
    }
  })
  options.push(`<option value="${folderName}">${label}</option>`)
}
assert(!current[1].lighting.sun && !current[2].lighting.sun)
const label = ({ p05, p50, p95 }) => [p05, p50, p95].join(' / ')
const stats = names.map(
  (name, i) =>
    name +
    '　环境亮度 P05 / P50 / P95　' +
    label(old[i].scene.frame) +
    '　→　' +
    label(current[i].scene.frame),
)
fs.writeFileSync(
  folder + 'review.html',
  `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>折时 · V5.9 光照与色彩对照</title>
<style>
body{margin:2.5vh auto;width:min(1280px,94vw);font:15px/1.6 system-ui;color:#ebeef4;background:#141516}
header,nav{display:flex;align-items:center;flex-wrap:wrap;gap:10px}h1{font-size:21px;margin:0 auto 0 0}
select{background:#292c32;color:inherit;border:1px solid #50535a;font:inherit;padding:.45em;border-radius:6px}
main{position:relative;margin:1em 0;--x:50%;overflow:hidden;aspect-ratio:16/9}
img,input,main:after{position:absolute;inset:0;width:100%;height:100%;margin:0}
#after{clip-path:inset(0 0 0 var(--x))}
main:after{content:"";width:1px;left:var(--x);background:white;pointer-events:none}
input{opacity:0;cursor:ew-resize}main:focus-within{outline:2px solid #92c7ff}
span{position:absolute;top:10px;padding:3px 12px;background:#0c0e11bd;border-radius:6px}
#left{left:10px}#right{right:10px}output{margin-right:auto}a{color:#afd5ff}
</style>
<header><h1>折时　光照与色彩</h1>
<select aria-label="照片" id="scene">${names.map((name, i) => '<option value="' + i + '">' + name + '</option>').join('')}</select>
<select aria-label="显示层" id="layer"><option value="full">完整画面</option><option value="scene">隐藏时钟</option><option value="raw">原图</option></select>
<select aria-label="右侧版本" id="version">${options.join('')}</select></header>
<main><img id="before" alt="基线"><img id="after" alt="候选"><span id="left">V5.8</span><span id="right"></span>
<input type="range" id="split" aria-label="拖动比较" value="50"></main>
<nav><output></output><a href="baseline/results.json">基线数据</a><a href="candidate/results.json">V5.9 数据</a></nav>
<p>左右拖动画面比较，也可用方向键移动分界线。固定三卡居中，精细画质，1280 × 720。</p>
<script>
const get=id=>document.getElementById(id)
const stats=${JSON.stringify(stats)}
function update(){
 const index=+get('scene').value
 const file='/'+(index+1)+'-'+get('layer').value+'.png'
 const version=get('version')
 get('before').src='baseline'+file
 get('after').src=version.value+file
 get('right').textContent=version.selectedOptions[0].textContent
 document.querySelector('output').value=version.value==='candidate'?stats[index]:''
}
document.querySelectorAll('select').forEach(el=>el.onchange=update)
get('split').oninput=e=>document.querySelector('main').style.setProperty('--x',e.target.value+'%')
update()
</script></html>`,
)
console.log('Verified five source crops, settings and layouts. Open test-results/review.html')
