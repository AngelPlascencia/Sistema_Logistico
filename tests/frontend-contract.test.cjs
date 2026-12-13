const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.join(__dirname,'../frontend');
const contract=require('./fixtures/frontend-contract.json');
const source=fs.readFileSync(path.join(root,'index.html'),'utf8');
test('existing IDs and the original SVG sprite remain compatible',()=>{
 const ids=[...source.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]);assert.equal(ids.length,new Set(ids).size);
 for(const id of contract.ids)assert.ok(ids.includes(id),id);
 const sprite=source.match(/<svg\b.*?<\/svg>/s)[0];assert.equal(crypto.createHash('sha256').update(sprite).digest('hex'),contract.spriteSha256);
});
test('HTML contains no inline events or predefined login identity',()=>{
 assert.doesNotMatch(source,/\son\w+\s*=/i);assert.doesNotMatch(source,/value="CHONTAL"|autocapitalize/i);
 assert.match(source,/<dialog id="loginDialog"/);assert.match(source,/<script type="module"/);
});
test('production entry loads generated modules and all referenced assets exist',()=>{
 const html=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');
 assert.doesNotMatch(html,/app\.js|app\.css|src\/js|onclick|onsubmit|oninput/);
 for(const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)){
  if(/^(https?:|data:)/.test(match[1]))continue;assert.ok(fs.existsSync(path.join(root,'dist',match[1])),match[1]);
 }
});
