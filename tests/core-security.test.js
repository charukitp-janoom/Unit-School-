'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const {createGas}=require('./mock-gas');
function fixture(){const g=createGas();g.register();g.seed();return g;}
function submit(g,a,n){const answers={};a.questions.forEach((q,i)=>answers[q.questionId]=i<n?'A':'B');return g.call({action:'submit_exam',attemptId:a.attemptId,answers});}
test('gateway verifies missing, invalid, foreign tokens and rejects impersonation',()=>{const g=createGas();for(const idToken of [undefined,'invalid-token-'.repeat(4),'foreign-token-'.repeat(4)])assert.throws(()=>g.call({action:'get_member',idToken}),/AUTH_REQUIRED/);assert.throws(()=>g.call({action:'get_member',userId:'U'+'2'.repeat(32)}),/FORBIDDEN/);assert.ok(g.remoteCalls>=2);});
test('admin sessions required, authenticated settings validate atomically, expire',()=>{const g=createGas();assert.throws(()=>g.call({action:'save_settings',_admin:true}),/ADMIN_AUTH/);const adminToken=g.login();assert.equal(g.call({action:'save_settings',adminToken,settings:{examQuestionCount:2}}).status,'ok');for(const settings of [{examQuestionCount:-1},{registrationOpen:'false'},{menuFlags:{exam:'false'}},{logoUrl:'javascript:bad'}])assert.throws(()=>g.call({action:'save_settings',adminToken,settings}));assert.equal(g.context.getSystemSettings().examQuestionCount,2);g.advance(3600001);assert.throws(()=>g.call({action:'save_settings',adminToken}),/ADMIN_AUTH/);});
test('registration preserves separate profile fields',()=>{const g=createGas(),r=g.register().member;assert.equal(r.fullName,'Real Name');assert.equal(r.nickname,'Nick');assert.equal(r.position,'Job');assert.equal(r.unit,'Unit');assert.equal(r.displayName,'LINE name');});
test('snapshots hide keys; highest score and incremental coins 2 -> 3 -> 1; retry pays nothing',()=>{const g=fixture();for(const [n,earned] of [[2,20],[3,10],[1,0]]){const a=g.call({action:'start_exam'});assert.equal(a.questions.length,3);for(const q of a.questions){assert.equal(q.correctAnswer,undefined);assert.equal(q.answer,undefined);}const r=submit(g,a,n);assert.equal(r.totalScore,n);assert.equal(r.earnedPoints,earned);assert.equal(submit(g,a,3).earnedPoints,0);}assert.equal(g.context.getUserBalance(g.uid),30);assert.equal(g.sheets.get('Scores').rows[1][5],3);});
test('snapshot grades deleted source and original count after settings change',()=>{const g=fixture(),a=g.call({action:'start_exam'});g.sheets.get('Questions').rows.splice(1);g.context.clearCache('Questions');g.call({action:'save_settings',adminToken:g.login(),settings:{examQuestionCount:1}});const r=submit(g,a,3);assert.equal(r.maxScore,3);assert.equal(r.totalScore,3);});
test('expired attempt rejected without payout',()=>{const g=fixture(),a=g.call({action:'start_exam'});g.advance(1816000);assert.throws(()=>submit(g,a,3));assert.equal(g.context.getUserBalance(g.uid),0);});
test('ledger idempotency, NaN and invalid amounts',()=>{const g=fixture();assert.equal(g.context.addTransaction(g.uid,'EARN',10,'test','id'),true);assert.equal(g.context.addTransaction(g.uid,'EARN',10,'test','id'),false);for(const n of [NaN,Infinity,-1,0,1.5])assert.throws(()=>g.context.addTransaction(g.uid,'EARN',n,'bad'));assert.equal(g.context.getUserBalance(g.uid),10);});
test('disabled modes rejected through authenticated gateway',()=>{const g=fixture();g.call({action:'save_settings',adminToken:g.login(),settings:{menuFlags:{exam:false,game:false,survival:false,codebreaker:false,flashcard:false,duel:false}}});assert.throws(()=>g.call({action:'start_exam'}),/FEATURE_DISABLED/);for(const mode of ['game','survival','codebreaker','flashcard','duel'])assert.throws(()=>g.call({action:'begin_game',mode}),/FEATURE_DISABLED/);});
test('live host protection, room binding, server timed bounded score and duplicate rejection',()=>{const g=fixture();assert.throws(()=>g.call({action:'live_host_action',command:'START'}),/ADMIN_AUTH/);assert.throws(()=>g.call({action:'live_get_state',isHost:true}),/ADMIN_AUTH/);const adminToken=g.login(),host=d=>g.call({action:'live_host_action',adminToken,...d});const state=host({command:'START'}).state;assert.throws(()=>g.call({action:'live_join_room',roomId:'wrong'}));g.call({action:'live_join_room',roomId:state.roomId});host({command:'UPDATE',status:'QUESTION',qIndex:0});const payload={action:'live_submit_answer',roomId:state.roomId,qIndex:0,answer:'A',timeTaken:-999999,score:999999};assert.throws(()=>g.call({...payload,roomId:'wrong'}));g.advance(1000);const r=g.call(payload);assert.ok(r.score>=0&&r.score<=1000);assert.equal(r.score,975);assert.throws(()=>g.call(payload));assert.equal(g.context.getUserBalance(g.uid),5);host({command:'UPDATE',status:'QUESTION',qIndex:1});g.advance(20001);assert.throws(()=>g.call({...payload,qIndex:1}));});
test('simultaneous queued retries serialize locks without nested acquisition',async()=>{const g=fixture(),a=g.call({action:'start_exam'});g.events.length=0;const results=await Promise.all(Array.from({length:3},()=>Promise.resolve().then(()=>submit(g,a,3))));assert.equal(results.filter(r=>!r.replayed).length,1);assert.equal(g.context.getUserBalance(g.uid),30);let depth=0;for(const e of g.events){if(e==='acquire')assert.equal(++depth,1);if(e==='release')assert.equal(--depth,0);}assert.equal(depth,0);assert.equal(g.events.filter(e=>e==='acquire').length,3);});
test('daily quest reward can only be claimed once',()=>{const g=fixture();g.context.logQuestAction(g.uid,'exam');const before=g.context.getUserBalance(g.uid);assert.equal(g.call({action:'claim_quest',questId:'exam'}).status,'ok');assert.throws(()=>g.call({action:'claim_quest',questId:'exam'}),/รับรางวัลไปแล้ว/);assert.equal(g.context.getUserBalance(g.uid)-before,50);});
test('closed subject cannot start a new exam',()=>{const g=fixture();for(const row of g.sheets.get('Questions').rows.slice(1))row[8]='NO';g.context.clearCache('Questions');assert.throws(()=>g.call({action:'start_exam'}));});
test('closed attempt cannot be graded or paid',()=>{const g=fixture(),a=g.call({action:'start_exam'});g.sheets.get('ExamAttempts').rows[1][6]='CANCELLED';assert.throws(()=>submit(g,a,3));assert.equal(g.context.getUserBalance(g.uid),0);});


test('store debit and rejection refund restore stock once, terminal changes rejected',()=>{
 const g=fixture(),adminToken=g.login();g.context.addTransaction(g.uid,'EARN',100,'seed','seed');
 const rewardId=g.call({action:'save_reward',adminToken,name:'Reward',price:25,stock:2}).id;
 const redeem={action:'redeem_reward',rewardId,requestId:'purchase-1'};
 assert.equal(g.call(redeem).status,'ok');assert.equal(g.call(redeem).replayed,true);
 assert.equal(g.context.getUserBalance(g.uid),75);assert.equal(g.sheets.get('Rewards').rows[1][4],1);
 const id=g.sheets.get('Redemptions').rows[1][0],reject={action:'update_redemption',adminToken,id,status:'REJECTED'};
 assert.throws(()=>g.call({...reject,adminToken:undefined}),/ADMIN_AUTH/);
 assert.equal(g.call(reject).status,'ok');assert.equal(g.call(reject).replayed,true);
 assert.equal(g.context.getUserBalance(g.uid),100);assert.equal(g.sheets.get('Rewards').rows[1][4],2);
 assert.throws(()=>g.call({...reject,status:'APPROVED'}));assert.equal(g.sheets.get('Transactions').rows.length,4);
});
test('invalid reward values and poisoned sheet price cannot mutate ledger or stock',()=>{
 const g=fixture(),adminToken=g.login();
 for(const field of ['price','stock'])for(const value of [NaN,Infinity,-1,1.5,'invalid'])assert.throws(()=>g.call({action:'save_reward',adminToken,name:'Invalid',price:1,stock:1,[field]:value}));
 const id=g.call({action:'save_reward',adminToken,name:'Valid',price:1,stock:1}).id;
 g.sheets.get('Rewards').rows[1][3]='NaN';assert.throws(()=>g.call({action:'redeem_reward',rewardId:id,requestId:'bad'}));
 assert.equal(g.context.getUserBalance(g.uid),0);assert.equal(g.sheets.get('Rewards').rows[1][4],1);
});
test('disabled flags gate store, claims, live and library while configuration stays public',()=>{
 const g=fixture();g.call({action:'save_settings',adminToken:g.login(),settings:{menuFlags:{store:false,quests:false,live:false,library:false,rank:false}}});
 for(const action of ['get_store_data','redeem_reward','get_quests','claim_quest','live_join_room','live_submit_answer','live_get_state','get_library_data','get_leaderboard'])assert.throws(()=>g.call({action}),/FEATURE_DISABLED/);
 const config=g.call({action:'get_config',idToken:undefined});assert.equal(config.status,'ok');assert.equal(config.config.menuFlags.store,false);assert.ok(!JSON.stringify(config).includes(g.properties.ADMIN_SECRET));
});
test('self rank privacy filters foreign exam and game results; public mode exposes rankings',()=>{
 const g=fixture(),other='U'+'2'.repeat(32);submit(g,g.call({action:'start_exam'}),2);
 const scores=g.sheets.get('Scores');scores.appendRow(['foreign',other,'Private Name','rank','position',3,3,100,new Date().toISOString(),'[]','ทั่วไป']);g.context.clearCache('Scores');
 const game=g.context.getSheet('SurvivalScores',g.eval('HEADERS.SurvivalScores'));game.appendRow([other,'Private Name','rank','position',10,new Date().toISOString()]);game.appendRow([g.uid,'Real Name','rank','position',1,new Date().toISOString()]);
 for(const action of ['get_leaderboard','get_survival_leaderboard']){const r=g.call({action});assert.ok(r.leaderboard.length>0);assert.ok(r.leaderboard.every(x=>x.userId===g.uid));assert.ok(!JSON.stringify(r).includes('Private Name'));}
 g.call({action:'save_settings',adminToken:g.login(),settings:{rankDisplayMode:'public'}});assert.ok(g.call({action:'get_leaderboard'}).leaderboard.some(x=>x.userId===other));
});
test('HTTP gateway serializes thrown authentication errors',()=>{const g=createGas();const r=g.context.secureDoPost({postData:{contents:JSON.stringify({action:'admin_data'})}});const body=JSON.parse(r.getContent());assert.equal(body.status,'error');assert.match(body.message,/ADMIN_AUTH/);});
test('relay GAS rejects missing secret and deduplicates verified webhook events',()=>{const g=createGas();assert.throws(()=>g.context.relayWebhook({events:[]}));g.properties.WEBHOOK_RELAY_TOKEN='relay-secret';g.eval('_config=null');const data={webhookRelayToken:'relay-secret',events:[{webhookEventId:'event-1',type:'unsupported',source:{userId:g.uid}}]};assert.equal(g.context.relayWebhook(data).status,'ok');assert.equal(g.context.relayWebhook(data).status,'ok');assert.equal(g.remoteCalls,0);});
test('relay worker verifies HMAC before forwarding; isolated fetch never reaches network',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');let calls=0,forwarded;
 const sandbox=vm.createContext({crypto:crypto.webcrypto,TextEncoder,Uint8Array,atob,Response,fetch:async(url,options)=>{calls++;forwarded={url,body:JSON.parse(options.body)};return Response.json({status:'ok'});}});
 const source=fs.readFileSync(path.join(__dirname,'../relay/line-webhook-worker.mjs'),'utf8');vm.runInContext(source.replace('export default','globalThis.worker ='),sandbox,{filename:'line-webhook-worker.mjs'});
 const env={LINE_CHANNEL_SECRET:'line-secret',WEBHOOK_RELAY_TOKEN:'relay-secret',GAS_URL:'https://script.google.com/macros/s/test/exec'},body=JSON.stringify({events:[],webhookRelayToken:'attacker'});
 const request=(signature,method='POST')=>new Request('https://relay.test/',{method,...(method==='POST'?{body}:{}),headers:signature?{'x-line-signature':signature}:{}});
 assert.equal((await sandbox.worker.fetch(request(null,'GET'),env)).status,405);assert.equal((await sandbox.worker.fetch(request(),env)).status,401);
 assert.equal((await sandbox.worker.fetch(request('invalid'),env)).status,401);assert.equal(calls,0);
 const sig=crypto.createHmac('sha256',env.LINE_CHANNEL_SECRET).update(body).digest('base64');assert.equal((await sandbox.worker.fetch(request(sig),env)).status,200);assert.equal(calls,1);assert.equal(forwarded.url,env.GAS_URL);assert.equal(forwarded.body.webhookRelayToken,env.WEBHOOK_RELAY_TOKEN);assert.deepEqual(forwarded.body.events,[]);
});

function examTransactions(g){return (g.sheets.get('Transactions')?.rows.slice(1)||[]).filter(r=>String(r[0]).startsWith('EXAM_'));}
test('exam resumes GRADED after partial payout, preserving original answers and paying each threshold once',()=>{
 const g=fixture(),a=g.call({action:'start_exam'});
 g.failWrite(op=>op.sheet==='Transactions'&&op.method==='appendRow',2);
 assert.throws(()=>submit(g,a,3),/INJECTED_WRITE_FAILURE/);assert.equal(g.faultPending,false);
 assert.equal(g.sheets.get('ExamAttempts').rows[1][6],'GRADED');assert.equal(examTransactions(g).length,1);assert.equal(g.context.getUserBalance(g.uid),10);
 // A retry cannot replace the persisted grade with different answers, even after deadline.
 g.advance(1816000);const result=submit(g,a,0);assert.equal(result.totalScore,3);
 assert.equal(g.sheets.get('ExamAttempts').rows[1][6],'COMPLETED');assert.equal(g.context.getUserBalance(g.uid),30);
 assert.equal(examTransactions(g).length,3);assert.equal(new Set(examTransactions(g).map(r=>r[0])).size,3);
 assert.equal(submit(g,a,3).earnedPoints,0);assert.equal(g.context.getUserBalance(g.uid),30);
});
for(const globalReset of [false,true])test(`Scores reset (${globalReset?'all':'user'}) retains credits and only pays later improvement`,()=>{
 const g=fixture();submit(g,g.call({action:'start_exam'}),2);const credit=JSON.stringify(g.sheets.get('ExamCredits').rows);
 const request={action:'reset_exam',adminToken:g.login()};if(!globalReset)request.userId=g.uid;
 assert.equal(g.call(request).status,'ok');assert.equal(g.sheets.get('Scores').rows.length,1);assert.equal(JSON.stringify(g.sheets.get('ExamCredits').rows),credit);
 assert.equal(submit(g,g.call({action:'start_exam'}),2).earnedPoints,0);assert.equal(g.context.getUserBalance(g.uid),20);
 assert.equal(submit(g,g.call({action:'start_exam'}),3).earnedPoints,10);assert.equal(g.context.getUserBalance(g.uid),30);assert.equal(examTransactions(g).length,3);
});
test('distinct second attempt cannot repay thresholds already credited',()=>{
 const g=fixture(),a=g.call({action:'start_exam'});submit(g,a,3);const ids=examTransactions(g).map(r=>r[0]);const b=g.call({action:'start_exam'});assert.notEqual(a.attemptId,b.attemptId);
 assert.equal(submit(g,b,3).earnedPoints,0);assert.deepEqual(examTransactions(g).map(r=>r[0]),ids);assert.equal(g.context.getUserBalance(g.uid),30);
});
test('unknown and foreign-owned attempts reject without grade, credit or payout writes',()=>{
 const g=fixture(),a=g.call({action:'start_exam'}),row=g.sheets.get('ExamAttempts').rows[1];
 assert.throws(()=>submit(g,{...a,attemptId:'unknown'},3),/ไม่พบรอบสอบ/);
 row[1]='U'+'2'.repeat(32);const before=JSON.stringify(row);
 assert.throws(()=>submit(g,a,3),/ไม่พบรอบสอบ/);assert.equal(JSON.stringify(row),before);assert.equal(examTransactions(g).length,0);assert.equal(g.context.getUserBalance(g.uid),0);
});
for(const column of [5,4])test(`partial refund before ${column===5?'stock restore':'journal settlement'} blocks purchases until same rejection retry`,()=>{
 const g=fixture(),adminToken=g.login();g.context.addTransaction(g.uid,'EARN',100,'seed','seed');
 const rewardId=g.call({action:'save_reward',adminToken,name:'Fault reward',price:25,stock:2}).id;
 g.call({action:'redeem_reward',rewardId,requestId:'original'});const id=g.sheets.get('Redemptions').rows[1][0],reject={action:'update_redemption',adminToken,id,status:'REJECTED'};
 g.failWrite(op=>op.method==='setValues'&&op.sheet===(column===5?'Rewards':'StockReturns')&&op.column===column);
 assert.throws(()=>g.call(reject),/INJECTED_WRITE_FAILURE/);assert.equal(g.faultPending,false);
 assert.equal(g.sheets.get('StockReturns').rows[1][3],'PENDING');assert.equal(g.sheets.get('Redemptions').rows[1][6],'PENDING');assert.equal(g.context.getUserBalance(g.uid),100);
 const snapshot=JSON.stringify([g.sheets.get('Transactions').rows,g.sheets.get('Rewards').rows,g.sheets.get('Redemptions').rows]);
 assert.throws(()=>g.call({action:'redeem_reward',rewardId,requestId:'new-purchase'}),/คืนสต็อกค้าง/);
 assert.equal(JSON.stringify([g.sheets.get('Transactions').rows,g.sheets.get('Rewards').rows,g.sheets.get('Redemptions').rows]),snapshot);
 assert.equal(g.call(reject).status,'ok');assert.equal(g.sheets.get('StockReturns').rows[1][3],'YES');assert.equal(g.sheets.get('Rewards').rows[1][4],2);assert.equal(g.context.getUserBalance(g.uid),100);
 assert.equal(g.call(reject).replayed,true);assert.equal(g.sheets.get('Transactions').rows.filter(r=>r[0]===id+':refund').length,1);
 assert.equal(g.call({action:'redeem_reward',rewardId,requestId:'new-purchase'}).status,'ok');assert.equal(g.sheets.get('Rewards').rows[1][4],1);assert.equal(g.context.getUserBalance(g.uid),75);
});
