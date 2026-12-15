const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../liff-admin.html'),'utf8');
const source=[...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n').replace(/\binit\(\);\s*$/,'');
function harness(){
 const nodes=new Map();
 class Element {
 constructor(){this.children=[];this.value='';this.checked=false;this.classList={add(){},remove(){}};this.style={setProperty(){}};}
 set value(v){this._value=String(v);}get value(){return this._value;}
 set id(v){this._id=v;nodes.set(v,this);}get id(){return this._id;}
 append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}
 }
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);},createElement(){return new Element();},createTextNode(v){return v;},querySelector(id){return this.getElementById(id);},querySelectorAll(){return [];},documentElement:new Element()};
 const calls=[],alerts=[];let response={status:'ok'};
 const context=vm.createContext({document,URL,console,Option:function(text,value){return {text,value};},window:{UnitSchool:{request:async(...args)=>{calls.push(args);return response;}}}});
 vm.runInContext(source,context);

 return {context,document,calls,alerts,run(code){return vm.runInContext(code,context);},response(v){response=v;},setup(){context.testAlerts=alerts;vm.runInContext("customAlert=msg=>testAlerts.push(msg); adminSecret='session-token'; appData={settings:{appName:'Army',colorPrimary:'#123456',colorSecondary:'#abcdef',examQuestionCount:0,examTimeMinutes:20,examPassPercent:0,examPointsPerCorrect:1,customField:'retain',menuFlags:{exam:false}}};renderSettings(appData.settings);",context);}};
}
test('inline JavaScript parses',()=>assert.doesNotThrow(()=>new vm.Script(source)));
test('zero question count and pass percent save full direct settings with adminToken',async()=>{
 const h=harness();h.setup();await h.run('saveSettings()');assert.equal(h.calls.length,1);const [url,method,payload,timeout]=h.calls[0];assert.equal(method,'POST');assert.equal(timeout,30000);assert.match(url,/script.google.com/);assert.equal(payload.examQuestionCount,0);assert.equal(payload.examPassPercent,0);assert.equal(payload.customField,'retain');assert.equal(payload.adminToken,'session-token');assert.equal(payload.secret,undefined);assert.equal(payload.menuFlags.exam,false);assert.equal(h.alerts.at(-1),'บันทึกการตั้งค่าแล้ว');
});
test('error objects and missing ok never report success or mutate settings',async()=>{
 for(const response of [{status:'error',message:'Denied'},{message:'Invalid'},null]){const h=harness();h.setup();h.response(response);h.document.getElementById('setting-appName').value='Changed';await h.run('saveSettings()');assert.equal(h.run('appData.settings.appName'),'Army');assert.notEqual(h.alerts.at(-1),'บันทึกการตั้งค่าแล้ว');assert.equal(h.calls.length,1);}
});
test('numeric boundaries reject negative, blank, nonfinite and percent over 100',async()=>{
 for(const [key,value] of [['examQuestionCount','-1'],['examPassPercent','-1'],['examPassPercent','101'],['examTimeMinutes','0'],['examPointsPerCorrect','-1'],['examQuestionCount',''],['examPassPercent','Infinity']]){const h=harness();h.setup();h.document.getElementById('setting-'+key).value=value;await h.run('saveSettings()');assert.equal(h.calls.length,0,key+' '+value);}
});
test('actual Thai officer, NCO and private defaults; explicit arrays and false preserved',()=>{
 const h=harness();h.setup();const ranks=h.document.getElementById('setting-rankOptions').value.split('\n');for(const rank of ['ร้อยตรี','พันเอก','สิบตรี','จ่าสิบเอก','พลทหาร'])assert.ok(ranks.includes(rank));assert.ok(!ranks.includes('นายทหารประทวน'));assert.equal(h.document.getElementById('setting-examRetake').checked,true);h.run('renderSettings({rankOptions:[],examRetake:false,examQuestionCount:0,examPassPercent:0})');assert.equal(h.document.getElementById('setting-rankOptions').value,'');assert.equal(h.document.getElementById('setting-examRetake').checked,false);
});
