// Lists names that are used but neither declared, imported nor known to the browser, and imports that nobody uses.
// Uses the parser inside Node, so no package is needed. Run: node --expose-internals tests/scope-check.cjs extension/
const acorn=require("internal/deps/acorn/acorn/dist/acorn"),fs=require("fs"),dir=process.argv[2];
const known=new Set([...Object.getOwnPropertyNames(globalThis),"document","window","chrome","indexedDB","confirm","Option","FormData","scrollTo","Image","createImageBitmap","OffscreenCanvas","File","IDBKeyRange","location","FileReader","arguments","undefined","HTMLElement","self","prompt","alert","innerWidth","addEventListener","DataTransfer","Event","CustomEvent"]);
let bad=0;
for(const f of fs.readdirSync(dir).filter(f=>/\.m?js$/.test(f))){
 const ast=acorn.parse(fs.readFileSync(dir+f,"utf8"),{ecmaVersion:"latest",sourceType:"module",locations:true}),decl=new Set(),refs=[],imported=new Map();
 const pat=p=>{if(!p)return;if(p.type==="Identifier")decl.add(p.name);else if(p.type==="ObjectPattern")p.properties.forEach(x=>pat(x.value||x.argument));else if(p.type==="ArrayPattern")p.elements.forEach(pat);else if(p.type==="AssignmentPattern")pat(p.left);else if(p.type==="RestElement")pat(p.argument)};
 const walk=(n,parent,key)=>{
  if(!n||typeof n!=="object")return;if(Array.isArray(n)){n.forEach(x=>walk(x,parent,key));return}if(!n.type)return;
  if(n.type==="VariableDeclarator")pat(n.id);
  if(/Function/.test(n.type)){if(n.id)decl.add(n.id.name);n.params.forEach(pat)}
  if(n.type==="ClassDeclaration")decl.add(n.id.name);if(n.type==="CatchClause")pat(n.param);
  if(/^Import.*Specifier$/.test(n.type)){decl.add(n.local.name);imported.set(n.local.name,0);return}
  if(n.type==="ExportSpecifier")return;
  if(n.type==="Identifier"){if(parent.type==="MemberExpression"&&key==="property"&&!parent.computed)return;if((parent.type==="Property"||/MethodDefinition|PropertyDefinition/.test(parent.type))&&key==="key"&&!parent.computed)return;if(/LabeledStatement|BreakStatement|ContinueStatement/.test(parent.type))return;refs.push(n);return}
  for(const k in n)if(k!=="type"&&k!=="loc")walk(n[k],n,k)};
 walk(ast,{type:""},"");
 for(const r of refs){if(imported.has(r.name))imported.set(r.name,1);if(!decl.has(r.name)&&!known.has(r.name)){console.log(f+":"+r.loc.start.line,"undefined",r.name);bad++}}
 for(const [n,u] of imported)if(!u){console.log(f,"unused import",n);bad++}
}
console.log(bad,"problems");
