import http from 'node:http'
import {readFile} from 'node:fs/promises'
const types={html:'text/html; charset=utf-8',wasm:'application/wasm',js:'text/javascript',css:'text/css',png:'image/png'}
http.createServer(async(req,res)=>{
 const name=req.url.split('?')[0].slice(1)||'index.html'
 if(!/^[\w.-]+$/.test(name)||name.startsWith('.'))return res.writeHead(404).end()
 try{
  const data=await readFile(new URL('../dist/'+name,import.meta.url))
  res.writeHead(200,{'Content-Type':types[name.split('.').pop()]||'application/octet-stream','Cache-Control':'no-cache'}).end(data)
 }catch{res.writeHead(404).end()}
}).listen(5207,'127.0.0.1',()=>console.log('http://127.0.0.1:5207/'))
