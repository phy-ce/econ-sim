import test from 'node:test'
import assert from 'node:assert/strict'
import {readdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

// Catch direct conversions in new Godot captions, including common aliases.
// Full precision belongs in tooltips. Prices, dates and rates have separate units.
function rawCaption(line){
  if(!/\.text\s*\+?=|\.add_item\(|\.append_text\(|\.set_text\(/.test(line))return false
  const raw=line.replace(/^.*?\.text\s*\+?=/,"").replace(/\b\w+\.(?:number|quantity|full_number|amount|percent)\((?:[^()]|\([^()]*\))*\)/g,'')
  if(/레벨/.test(raw) && !/\.quantity\b/.test(raw))return false
  if(/ƒ%[+-]?\.0f/.test(raw))return true
  return /(?:%[+0-9.-]*[dfs]\b|str\(|String\.num\(|\.text\s*=\s*\w+\.)/.test(raw)
    && /\b(?:demand|supply|inventory|sold|quantity|qty|cost|cash|profit|revenue|sales|population|amount|debt|balance)\b/.test(raw.replace(/"[^"]*"/g,''))
}

test('caption lint rejects raw economic values but allows unit prices and rates',()=>{
  for(const example of ['label.text = "%.1f" % m.supply','b.text = "ƒ%.0f" % entry[4]','x.text = str(item.cost)'])
    assert.ok(rawCaption(example),example)
  for(const example of ['label.text = UI.quantity(m.supply)','price.text = "ƒ%.2f" % g.price','x.text = "%d%%" % rate'])
    assert.ok(!rawCaption(example),example)
})

test('Godot economic captions use compact units',async()=>{
  const game=fileURLToPath(new URL('../game/',import.meta.url))
  const errors=[]
  for(const path of await readdir(game,{recursive:true})){
    if(!path.endsWith('.gd')||path.startsWith('.godot'))continue
    const lines=(await readFile(join(game,path),'utf8')).split('\n')
    lines.forEach((line,i)=>{
      if(!line.trimStart().startsWith('#') && rawCaption(line))errors.push(path+':'+(i+1)+' '+line.trim())
    })
  }
  assert.deepEqual(errors,[],'Use UI.number or UI.quantity for compact values\n'+errors.join('\n'))
})
