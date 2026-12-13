const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ts=require('../frontend/node_modules/typescript'),exportsObject={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(require('node:path').join(__dirname,'../frontend/src/js/weighbridge/table.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObject});
const {detectTable}=exportsObject;
function grid(columns=20,rows=2,outer=true){const width=columns*25+1,height=rows*35+1,pixels=new Uint8ClampedArray(width*height*4).fill(255);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)if((x%25<2&&(outer||(x>2&&x<width-2)))||y%35<2){const i=(y*width+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=35;}
 return{pixels,width,height};}
test('detects 20/21 real grid columns and clipped outer rules',()=>{
 for(const [count,outer]of [[20,true],[21,true],[20,false]]){const {pixels,width,height}=grid(count,2,outer);const result=detectTable(pixels,width,height);assert.equal(result.columns.length,count);assert.equal(result.rows.length,2);assert.ok(result.columns[0].start>=1);}
});
test('does not guess missing columns or combine multiple vehicle rows',()=>{
 for(const [cols,rows]of [[19,2],[20,3],[20,1]]){const {pixels,width,height}=grid(cols,rows);assert.throws(()=>detectTable(pixels,width,height));}
});
