const fs=require('node:fs/promises');
const path=require('node:path');
const {root,local,config,compose}=require('./staging.cjs');
(async()=>{
 await config();
 const output=await compose(['run','--rm','--no-deps','--volume',path.join(root,'scripts/staging-finance-bootstrap.cjs')+':/finance-demo.cjs:ro','api','node','/finance-demo.cjs'],{capture:true});
 const report=JSON.parse(output.trim());
 await fs.writeFile(path.join(local,'finance-demo-report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
